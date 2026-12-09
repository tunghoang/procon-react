/**
 * Server clock: how far this machine's clock is from the server's, so the UI
 * can show and use SERVER time even when a contestant's clock is wrong (the
 * contest LAN has no internet, so machines may never have synced).
 *
 * The estimate is the NTP one: ask the server for its time, note when the
 * request left (t0) and when the answer came back (t1), and assume the server
 * read its clock half-way: offset = server - (t0 + t1) / 2. Several samples are
 * taken and the one with the SHORTEST round trip wins, because its "half-way"
 * guess has the smallest error (at most rtt / 2).
 *
 * Pure apart from module state: the fetcher is passed in, so this file has no
 * dependency on the API client and can be tested under plain node.
 */

/** Resync after this long, so a machine whose clock drifts is caught again. */
export const SERVER_CLOCK_MAX_AGE_MS = 5 * 60 * 1000;

/** Under this the clocks count as matching (green). */
export const SERVER_CLOCK_OK_MS = 1000;
/** Up to this a skew is a warning (yellow); beyond it, an error (red). */
export const SERVER_CLOCK_WARN_MS = 2000;

/** "ok" (< 1 s), "warn" (1-2 s) or "bad" (> 2 s) for an offset in ms. */
export const skewLevel = (offsetMs) => {
	const abs = Math.abs(offsetMs);
	if (abs < SERVER_CLOCK_OK_MS) return "ok";
	return abs <= SERVER_CLOCK_WARN_MS ? "warn" : "bad";
};

let state = { offsetMs: 0, rttMs: null, syncedAt: null };
let inFlight = null;
const listeners = new Set();

/** Server time in epoch ms, per this machine's clock plus the last offset. */
export const serverNow = () => Date.now() + state.offsetMs;

/** Last measured offset (server - local), in ms. 0 until the first sync. */
export const serverOffsetMs = () => state.offsetMs;

/** {offsetMs, rttMs, syncedAt}; syncedAt is null before the first sync. */
export const serverClockState = () => state;

export const subscribeServerClock = (fn) => {
	listeners.add(fn);
	return () => listeners.delete(fn);
};

/** The server's epoch ms from a /question/time body, or NaN. */
export const parseServerMs = (body) => {
	const ms = Number(body?.epoch_ms);
	if (Number.isFinite(ms)) return ms;
	return Date.parse(body?.time ?? "");
};

export const sampleOffset = (t0, serverMs, t1) => ({
	offsetMs: Math.round(serverMs - (t0 + t1) / 2),
	rttMs: Math.max(0, Math.round(t1 - t0)),
});

/** The sample with the shortest round trip, or null when there is none. */
export const bestSample = (samples) =>
	(samples || [])
		.filter((s) => s && Number.isFinite(s.offsetMs) && Number.isFinite(s.rttMs))
		.reduce((best, s) => (best === null || s.rttMs < best.rttMs ? s : best), null);

const publish = (next) => {
	state = next;
	listeners.forEach((fn) => fn(state));
};

/**
 * Measure the offset with `samples` sequential requests. `fetchTime` resolves
 * to the /question/time body. Concurrent callers share one measurement.
 * Rejects only when no sample succeeded; the previous offset is then kept.
 */
export const syncServerClock = (fetchTime, { samples = 4, now = () => Date.now() } = {}) => {
	if (inFlight) return inFlight;
	inFlight = (async () => {
		const got = [];
		let lastError = null;
		for (let i = 0; i < samples; i += 1) {
			const t0 = now();
			try {
				const body = await fetchTime();
				const t1 = now();
				const serverMs = parseServerMs(body);
				if (Number.isFinite(serverMs)) got.push(sampleOffset(t0, serverMs, t1));
			} catch (error) {
				lastError = error;
			}
		}
		const best = bestSample(got);
		if (!best) throw lastError || new Error("server clock: no usable sample");
		publish({ ...best, syncedAt: now() });
		return state;
	})().finally(() => {
		inFlight = null;
	});
	return inFlight;
};

/** Sync unless a measurement younger than `maxAgeMs` exists. Never rejects. */
export const ensureServerClock = (fetchTime, maxAgeMs = SERVER_CLOCK_MAX_AGE_MS) => {
	const fresh = state.syncedAt !== null && Date.now() - state.syncedAt < maxAgeMs;
	if (fresh) return Promise.resolve(state);
	return syncServerClock(fetchTime).catch(() => state);
};

/**
 * i18n message for an offset (server - local): {id, values}. Under
 * SERVER_CLOCK_OK_MS the clocks count as matching.
 */
export const offsetMessage = (offsetMs) => {
	const abs = Math.abs(offsetMs);
	if (abs < SERVER_CLOCK_OK_MS) return { id: "clock.inSync", values: { ms: abs } };
	const s = (abs / 1000).toFixed(1);
	// Server ahead of this machine = this machine is slow.
	return offsetMs > 0
		? { id: "clock.behind", values: { s } }
		: { id: "clock.ahead", values: { s } };
};

/** Test hook: forget the measurement. */
export const resetServerClock = () => {
	inFlight = null;
	publish({ offsetMs: 0, rttMs: null, syncedAt: null });
};
