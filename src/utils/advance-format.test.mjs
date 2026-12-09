// node src/utils/advance-format.test.mjs
import assert from "node:assert/strict";
import { NATIONAL_FORMAT, describeStep, formatStep, resolveStep, sourceRounds } from "./advance-format.js";

// Round 1: pools A-F, 4 teams each; team id = pool index * 10 + rank, so the
// expected ids can be read straight off the organiser's sheet.
const POOLS = ["A", "B", "C", "D", "E", "F"];
const group = (label, base, played = 3) => ({
	group: label,
	teams: [1, 2, 3, 4].map((rank) => ({
		team_id: String(base + rank),
		team_name: `${label}${rank}`,
		rank,
		total: 100 - rank * 10,
		played,
	})),
});
const round1 = { name: "Vòng quốc gia", groups: POOLS.map((p, i) => group(p, (i + 1) * 10)) };

// Each step only reads rounds that come before it.
assert.deepEqual(sourceRounds(formatStep(NATIONAL_FORMAT, 2)), [1]);
assert.deepEqual(sourceRounds(formatStep(NATIONAL_FORMAT, 3)), [1, 2]);
assert.deepEqual(sourceRounds(formatStep(NATIONAL_FORMAT, 4)), [3]);
assert.equal(formatStep(NATIONAL_FORMAT, 1), null);
assert.equal(formatStep(NATIONAL_FORMAT, 5), null);

// Vòng vớt: v.1 = 3rd/4th of 1.1, 1.3, 1.5; v.2 = of 1.2, 1.4, 1.6.
const v = resolveStep(formatStep(NATIONAL_FORMAT, 2), new Map([[1, round1]]));
assert.deepEqual(v.problems, []);
assert.deepEqual(v.warnings, []);
assert.deepEqual(v.pools.map((p) => p.pool), ["A", "B"]);
assert.deepEqual(v.pools[0].team_ids, [13, 33, 53, 14, 34, 54]);
assert.deepEqual(v.pools[1].team_ids, [23, 43, 63, 24, 44, 64]);
assert.deepEqual(v.sources[33], { round: 1, round_name: "Vòng quốc gia", pool: "C", rank: 3 });

// Vòng 2: 1st/2nd of 1.1, 1.3, 1.5 + 1st/2nd of v.1 (here v.1's winners are 33, 14).
const repechage = {
	name: "Vòng vớt",
	groups: [
		{ group: "A", teams: [33, 14, 13, 53, 34, 54].map((id, i) => ({ team_id: String(id), team_name: `T${id}`, rank: i + 1, total: 60 - i, played: 2 })) },
		{ group: "B", teams: [64, 23, 43, 63, 24, 44].map((id, i) => ({ team_id: String(id), team_name: `T${id}`, rank: i + 1, total: 60 - i, played: 2 })) },
	],
};
const r2 = resolveStep(formatStep(NATIONAL_FORMAT, 3), new Map([[1, round1], [2, repechage]]));
assert.deepEqual(r2.problems, []);
assert.deepEqual(r2.pools[0].team_ids, [11, 31, 51, 12, 32, 52, 33, 14]);
assert.deepEqual(r2.pools[1].team_ids, [21, 41, 61, 22, 42, 62, 64, 23]);
assert.equal(r2.pools.flatMap((p) => p.team_ids).length, 16);

// Chung kết: 1st-4th of 2.1 and 2.2, alternating pools.
const round2 = {
	name: "Vòng 2",
	groups: ["A", "B"].map((g, gi) => ({
		group: g,
		teams: Array.from({ length: 8 }, (_, i) => ({ team_id: String(100 * (gi + 1) + i + 1), team_name: `${g}${i + 1}`, rank: i + 1, total: 80 - i, played: 4 })),
	})),
};
const ck = resolveStep(formatStep(NATIONAL_FORMAT, 4), new Map([[3, round2]]));
assert.deepEqual(ck.pools[0].team_ids, [101, 201, 102, 202, 103, 203, 104, 204]);

// Problems: a missing round, a missing pool, a team picked twice.
assert.deepEqual(resolveStep(formatStep(NATIONAL_FORMAT, 3), new Map([[1, round1]])).problems, [{ code: "round", round: 2 }]);
const noF = { ...round1, groups: round1.groups.filter((g) => g.group !== "F") };
assert.ok(resolveStep(formatStep(NATIONAL_FORMAT, 2), new Map([[1, noF]])).problems.some((p) => p.code === "pool" && p.pool === "F"));
const short = { ...round1, groups: round1.groups.map((g) => ({ ...g, teams: g.teams.slice(0, 3) })) };
assert.ok(resolveStep(formatStep(NATIONAL_FORMAT, 2), new Map([[1, short]])).problems.some((p) => p.code === "rank" && p.rank === 4));

// Warnings: no results yet; a tie at a picked rank.
const unplayed = { ...round1, groups: round1.groups.map((g) => group(g.group, Number(g.teams[0].team_id) - 1, 0)) };
const uw = resolveStep(formatStep(NATIONAL_FORMAT, 2), new Map([[1, unplayed]])).warnings;
assert.equal(uw.filter((w) => w.code === "unplayed").length, 6, "one warning per source pool");
assert.equal(uw.filter((w) => w.code === "tie").length, 0, "no tie noise before any result");
const tiedA = JSON.parse(JSON.stringify(round1));
tiedA.groups[0].teams[3].total = tiedA.groups[0].teams[2].total;
const tw = resolveStep(formatStep(NATIONAL_FORMAT, 2), new Map([[1, tiedA]])).warnings;
assert.deepEqual(tw, [{ code: "tie", round: 1, pool: "A", rank: 3, teams: ["A3", "A4"] }], "a tie is reported once");

assert.deepEqual(describeStep(formatStep(NATIONAL_FORMAT, 2))[0], {
	pool: "A",
	slots: ["3A·V1", "3C·V1", "3E·V1", "4A·V1", "4C·V1", "4E·V1"],
});

console.log("advance-format.test.mjs: OK");

// Dynamic form: rows -> slots, no defaults, validation.
{
	const m = await import("./advance-format.js");
	assert.deepEqual(m.ruleSlots({ round: 1, pools: ["A", "C"], from: 3, to: 4 }), [
		{ round: 1, pool: "A", rank: 3 }, { round: 1, pool: "C", rank: 3 },
		{ round: 1, pool: "A", rank: 4 }, { round: 1, pool: "C", rank: 4 },
	]);
	// The sheet built from rows is unchanged.
	assert.equal(m.NATIONAL_FORMAT.steps[3].pools[0].slots.length, 8);
	assert.equal(m.defaultRules, undefined); // the form is never pre-filled
	const edited = [{ pool: "A", rules: [{ round: 3, pools: ["A", "B"], from: 1, to: 3 }] }];
	assert.equal(m.stepFromRules("CK", edited).pools[0].slots.length, 6);
	assert.equal(m.nextPoolLabel([{ pool: "A" }, { pool: "C" }]), "B");
	assert.deepEqual(m.validateRules([{ pool: "A", rules: [{ round: 1, pools: ["A", "C"], from: 1, to: 2 }] }], 3), []);
	assert.deepEqual(
		m.validateRules([
			{ pool: " ", rules: [{ round: 1, pools: ["A"], from: 1, to: 1 }] },
			{ pool: "X", rules: [{ round: 1, pools: ["A"], from: 1, to: 1 }] },
			{ pool: "x", rules: [{ round: 1, pools: ["B"], from: 1, to: 1 }] },
		], 2),
		[{ code: "label", index: 1 }, { code: "dupLabel", pool: "x" }],
	);
	assert.deepEqual(m.validateRules([], 3), [{ code: "noPools" }]);
	assert.deepEqual(
		m.validateRules([{ pool: "A", rules: [{ round: 3, pools: [], from: 2, to: 1 }] }, { pool: "B", rules: [] }], 3),
		[
			{ code: "round", pool: "A", row: 1 },
			{ code: "pools", pool: "A", row: 1 },
			{ code: "ranks", pool: "A", row: 1 },
			{ code: "empty", pool: "B" },
		],
	);
	console.log("advance-format dynamic form: ok");
}
