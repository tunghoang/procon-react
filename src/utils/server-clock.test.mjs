import assert from "node:assert/strict";
import {
	bestSample,
	ensureServerClock,
	parseServerMs,
	resetServerClock,
	sampleOffset,
	serverClockState,
	serverNow,
	serverOffsetMs,
	syncServerClock,
} from "./server-clock.js";

// NTP estimate: server read its clock half-way through the round trip.
assert.deepEqual(sampleOffset(1000, 6050, 1100), { offsetMs: 5000, rttMs: 100 });
assert.deepEqual(sampleOffset(1000, 950, 1100), { offsetMs: -100, rttMs: 100 });

// Shortest round trip wins; junk is skipped.
assert.deepEqual(
	bestSample([
		{ offsetMs: 900, rttMs: 300 },
		null,
		{ offsetMs: NaN, rttMs: 1 },
		{ offsetMs: 1000, rttMs: 20 },
		{ offsetMs: 1100, rttMs: 80 },
	]),
	{ offsetMs: 1000, rttMs: 20 },
);
assert.equal(bestSample([]), null);

// epoch_ms preferred, ISO time accepted.
assert.equal(parseServerMs({ epoch_ms: 123, time: "1970-01-01T00:00:01.000Z" }), 123);
assert.equal(parseServerMs({ time: "1970-01-01T00:00:01.500Z" }), 1500);
assert.ok(Number.isNaN(parseServerMs({})));

// A full sync against a fake server 10 s ahead with growing latency.
resetServerClock();
{
	let clock = 0;
	const latencies = [400, 40, 200];
	let i = 0;
	const fetchTime = async () => {
		const lat = latencies[i++];
		clock += lat / 2;
		const body = { epoch_ms: clock + 10000 };
		clock += lat / 2;
		return body;
	};
	const s = await syncServerClock(fetchTime, { samples: 3, now: () => clock });
	assert.equal(s.offsetMs, 10000);
	assert.equal(s.rttMs, 40);
	assert.equal(serverOffsetMs(), 10000);
	assert.ok(Math.abs(serverNow() - (Date.now() + 10000)) < 50);
}

// Failures keep the previous offset; ensure never rejects.
{
	const before = serverClockState();
	const failing = async () => {
		throw new Error("down");
	};
	await assert.rejects(syncServerClock(failing, { samples: 2 }));
	assert.equal(serverClockState(), before);
	resetServerClock();
	const s = await ensureServerClock(failing);
	assert.equal(s.syncedAt, null);
	assert.equal(serverOffsetMs(), 0);
}

// Concurrent callers share one measurement.
resetServerClock();
{
	let calls = 0;
	const fetchTime = async () => {
		calls += 1;
		return { epoch_ms: Date.now() };
	};
	await Promise.all([syncServerClock(fetchTime, { samples: 2 }), syncServerClock(fetchTime, { samples: 2 })]);
	assert.equal(calls, 2);
	// Fresh: ensure does not fetch again.
	await ensureServerClock(fetchTime);
	assert.equal(calls, 2);
}

console.log("server-clock: ok");

// Wording: under 2 s counts as matching; sign says which side is slow.
{
	const { offsetMessage } = await import("./server-clock.js");
	assert.deepEqual(offsetMessage(-1500), { id: "clock.inSync", values: { ms: 1500 } });
	assert.deepEqual(offsetMessage(3250), { id: "clock.behind", values: { s: "3.3" } });
	assert.deepEqual(offsetMessage(-60000), { id: "clock.ahead", values: { s: "60.0" } });
	console.log("server-clock wording: ok");
}
