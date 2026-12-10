/**
 * Run with:  node src/utils/group-standings.test.mjs
 * Pins the organiser's group scoring against a hand-computed example.
 */
import assert from "node:assert";
import {
	buildGroupStandings,
	classify,
	rowsWithinPool,
	coefFor,
	toCsv,
	DEFAULT_CONFIG,
} from "./group-standings.js";

const rows = (...pairs) =>
	pairs.map(([team_id, position, competed = true]) => ({ team_id, position, competed }));

const q = (question_id, question_name, match_id, match_name, r, extra = {}) => ({
	question_id,
	question_name,
	match_id,
	match_name,
	rows: r,
	...extra,
});

const data = {
	teams: [
		{ team_id: "1", team_name: "Alpha" },
		{ team_id: "2", team_name: "Beta" },
		{ team_id: "3", team_name: "Gamma" },
		{ team_id: "4", team_name: "Delta" },
		{ team_id: "5", team_name: "Eps" },
		{ team_id: "6", team_name: "Zeta" },
		{ team_id: "7", team_name: "Eta" },
	],
	matches: [
		// group A: 4 teams, two matches. Delta never submitted in match 1.
		q("qa1", "1.A.1", 10, "R1", rows(["1", 1], ["2", 2], ["3", 3], ["4", 4, false])),
		q("qa2", "1.a.2", 10, "R1", rows(["2", 1], ["1", 2], ["4", 3], ["3", 4])),
		// group B: 3 teams, one match
		q("qb1", "1.B.1", 10, "R1", rows(["5", 1], ["6", 2], ["7", 3])),
	],
};

// --- coefficients ------------------------------------------------------------
assert.strictEqual(coefFor([1, 1.25, 1.5, 1.75], 3), 1.5);
assert.strictEqual(coefFor([1, 1.25, 1.5, 1.75], 5), 2, "beyond the list keeps the +0.25 step");
assert.strictEqual(coefFor(["x"], 1), 1, "garbage -> 1");
assert.strictEqual(coefFor([1, ""], 2), 1.25, "cleared input -> default, not x0");
assert.strictEqual(coefFor([1, null], 2), 1.25, "null -> default");
assert.strictEqual(coefFor([1, 0], 2), 0, "explicit 0 is honoured");

// --- fixed scale, DNP = 0 (spreadsheet defaults) ---------------------------------
{
	const m = buildGroupStandings(data, DEFAULT_CONFIG);
	assert.deepStrictEqual(m.groups.map((g) => g.group), ["A", "B"]);
	assert.deepStrictEqual(m.matchNos, [1, 2]);
	const A = m.groups[0];
	assert.strictEqual(A.scaleTop, 4);
	assert.strictEqual(A.fromName, true);
	assert.deepStrictEqual(A.columns.map((c) => c.matchNo), [1, 2]);
	const by = Object.fromEntries(A.teams.map((t) => [t.team_name, t]));
	// Alpha: 1st x1 = 4, 2nd x1.25 = 3.75 -> 7.75 ; Beta: 3 + 5 = 8
	assert.strictEqual(by.Beta.total, 8);
	assert.strictEqual(by.Alpha.total, 7.75);
	assert.strictEqual(by.Gamma.total, 2 + 1.25);
	assert.strictEqual(by.Delta.total, 0 + 2.5, "DNP match scores 0");
	assert.strictEqual(by.Delta.cells.qa1.dnp, true);
	assert.strictEqual(by.Delta.missed, 1);
	assert.deepStrictEqual(
		A.teams.map((t) => `${t.rank}.${t.team_name}`),
		["1.Beta", "2.Alpha", "3.Gamma", "4.Delta"],
	);
	// group B uses the round-wide ladder of 4 under "fixed"
	const B = m.groups[1];
	assert.strictEqual(B.scaleTop, 4);
	assert.strictEqual(B.teams[0].total, 4);
	assert.strictEqual(B.teams[2].total, 2);
}

// --- per-group scale, DNP still ranked --------------------------------------------
{
	const m = buildGroupStandings(data, { ...DEFAULT_CONFIG, scale: "group", dnp: "rank" });
	const B = m.groups[1];
	assert.strictEqual(B.scaleTop, 3);
	assert.strictEqual(B.teams[0].total, 3);
	const A = m.groups[0];
	const delta = A.teams.find((t) => t.team_name === "Delta");
	assert.strictEqual(delta.cells.qa1.pts, 1, "last position still pays 1 under dnp=rank");
	assert.strictEqual(delta.total, 3.5);
}

// --- fallback: names without the tag are grouped by match, numbered by order ------
{
	const fb = {
		teams: data.teams,
		matches: [
			q("x2", "Board two", 20, "UET internal", rows(["1", 2], ["2", 1]), { question_order: 2 }),
			q("x1", "Board one", 20, "UET internal", rows(["1", 1], ["2", 2]), { question_order: 1 }),
			q("y", "2.C.1", 21, "Org", rows(["5", 1])),
		],
	};
	const tagged = classify(fb.matches);
	assert.deepStrictEqual(
		tagged.map((t) => [t.group, t.matchNo, t.fromName]),
		[
			["UET internal", 2, false],
			["UET internal", 1, false],
			["C", 1, true],
		],
	);
	const m = buildGroupStandings(fb, { ...DEFAULT_CONFIG, scale: "group" });
	const uet = m.groups.find((g) => g.group === "UET internal");
	assert.strictEqual(uet.fromName, false);
	assert.deepStrictEqual(uet.columns.map((c) => c.question_id), ["x1", "x2"]);
	assert.strictEqual(uet.columns[1].coef, 1.25);
	// Alpha 1st in x1 (2) + 2nd in x2 (1 x 1.25) = 3.25 ; Beta 1 + 2.5 = 3.5
	assert.deepStrictEqual(
		uet.teams.map((t) => [t.team_name, t.total]),
		[
			["Beta", 3.5],
			["Alpha", 3.25],
		],
	);
}

// --- unknown team id keeps a placeholder name; empty input is fine ----------------
{
	const m = buildGroupStandings({
		teams: [],
		matches: [q("q", "1.A.1", 1, "M", rows(["99", 1]))],
	});
	assert.strictEqual(m.groups[0].teams[0].team_name, "#99");
	assert.deepStrictEqual(buildGroupStandings({}).groups, []);
	assert.deepStrictEqual(buildGroupStandings(null).groups, []);
}

// --- draw: pools straight after the draw, nothing played yet -----------------------
{
	const m = buildGroupStandings({
		teams: [],
		matches: [],
		pools: [
			{ pool: "B", team_ids: ["3", "4"], teams: [{ team_id: "3", team_name: "Gamma" }, { team_id: "4", team_name: "Delta" }] },
			{ pool: "A", team_ids: ["1", "2"], teams: [{ team_id: "1", team_name: "Alpha" }, { team_id: "2", team_name: "Beta" }] },
		],
	});
	assert.strictEqual(m.drawn, true);
	assert.deepStrictEqual(m.groups.map((g) => g.group), ["A", "B"]);
	assert.deepStrictEqual(m.groups[0].teams.map((t) => [t.team_name, t.total]), [["Alpha", 0], ["Beta", 0]]);
	assert.strictEqual(m.groups[0].fromDraw, true);
	assert.deepStrictEqual(m.groups[0].columns, []);
}

// --- draw: one match for everybody, questions named per pool ------------------------
// The engine ranks all six teams in each game; pool A must only see its own
// three, re-numbered 1..3 among them, with its DNP team last.
{
	const all = rows(["1", 1], ["5", 2], ["2", 3], ["6", 4], ["3", 5, false], ["4", 5, false]);
	const m = buildGroupStandings(
		{
			teams: data.teams,
			matches: [q("s1", "1.A.1", 30, "All", all), q("s2", "1.B.1", 30, "All", all)],
			pools: [
				{ pool: "A", team_ids: ["1", "2", "3"] },
				{ pool: "B", team_ids: ["4", "5", "6"] },
			],
		},
		{ ...DEFAULT_CONFIG, scale: "group" },
	);
	const A = m.groups.find((g) => g.group === "A");
	assert.deepStrictEqual(
		A.teams.map((t) => [t.team_name, t.cells.s1.position, t.cells.s1.dnp]),
		[
			["Alpha", 1, false],
			["Beta", 2, false],
			["Gamma", 3, true],
		],
	);
	assert.ok(!A.teams.some((t) => t.team_id === "5"), "a pool B team never shows in A");
	const B = m.groups.find((g) => g.group === "B");
	assert.deepStrictEqual(
		B.teams.map((t) => [t.team_name, t.cells.s2.position]),
		[
			["Eps", 1],
			["Zeta", 2],
			["Delta", 3],
		],
	);
}

// --- draw: a pool match groups under its pool whatever the question is called -------
{
	const tagged = classify([
		q("p1", "Board x", 40, "Bảng C", rows(["1", 1]), { match_pool: "c", question_order: 3 }),
		q("p2", "2.C.4", 40, "Bảng C", rows(["1", 1]), { match_pool: "C" }),
	]);
	assert.deepStrictEqual(
		tagged.map((t) => [t.group, t.matchNo, t.source]),
		[
			["C", 1, "pool"],
			["C", 4, "pool"],
		],
	);
}

// --- tied engine positions stay tied inside a pool -------------------------------------
{
	const within = rowsWithinPool(
		rows(["1", 2], ["2", 2], ["9", 1], ["3", 4]),
		new Set(["1", "2", "3"]),
	);
	assert.deepStrictEqual(within.map((r) => [r.team_id, r.position]), [["1", 1], ["2", 1], ["3", 3]]);
}

// --- pool labels sort A..Z then AA ----------------------------------------------------
{
	const m = buildGroupStandings({
		pools: ["AA", "B", "A"].map((pool) => ({ pool, team_ids: [] })),
	});
	assert.deepStrictEqual(m.groups.map((g) => g.group), ["A", "B", "AA"]);
	assert.strictEqual(buildGroupStandings(data).drawn, false);
}

// --- CSV --------------------------------------------------------------------------
{
	const m = buildGroupStandings(data);
	const csv = toCsv(m, {
		group: "Group",
		team: "Team",
		position: "pos",
		points: "pts",
		total: "Total",
		dnp: "DNP",
	});
	assert.ok(csv.startsWith("﻿Group,#,Team,1.A.1 pos,1.A.1 pts,1.a.2 pos,1.a.2 pts,Total\n"));
	assert.ok(csv.includes("A,4,Delta,DNP,0,3,2.5,2.5\n"), csv);
}

console.log("group-standings: all assertions passed");

// A draw + ONE shared match whose questions are not named <round>.<group>.<match>:
// each question counts for every pool, positions re-numbered inside the pool.
{
	const { buildGroupStandings: build } = await import("./group-standings.js");
	const row = (id, position) => ({ team_id: id, position, competed: true });
	const data = {
		teams: [1, 2, 3, 4, 5].map((id) => ({ team_id: id, team_name: `T${id}` })),
		pools: [
			{ pool: "A", team_ids: [1, 3] },
			{ pool: "B", team_ids: [2, 4] },
		],
		matches: [
			{ question_id: "q1", question_name: "1", question_order: 1, match_id: 9, match_name: "New Match",
				rows: [row(4, 1), row(1, 2), row(2, 3), row(3, 4), row(5, 5)] },
			{ question_id: "q2", question_name: "2", question_order: 2, match_id: 9, match_name: "New Match",
				rows: [row(3, 1), row(2, 2), row(5, 3), row(1, 4), row(4, 5)] },
		],
	};
	const res = build(data, { coefs: [1, 1.25], scale: "group", dnp: "zero" });
	const g = Object.fromEntries(res.groups.map((x) => [x.group, x]));
	assert.deepEqual(Object.keys(g).sort(), ["A", "B", "New Match"]);
	// Pool A: q1 T1 1st (2 pts), T3 2nd (1); q2 T3 1st (2*1.25), T1 2nd (1*1.25).
	assert.deepEqual(g.A.teams.map((t) => [t.team_name, t.total]), [["T1", 3.25], ["T3", 3.5]].sort((a, b) => b[1] - a[1]));
	assert.deepEqual(g.A.columns.map((c) => c.matchNo), [1, 2]);
	// Pool B: q1 T4 1st, T2 2nd; q2 T2 1st, T4 2nd.
	assert.deepEqual(g.B.teams.map((t) => t.team_name), ["T2", "T4"]);
	// The undrawn team keeps the match-named table, alone.
	assert.deepEqual(g["New Match"].teams.map((t) => t.team_name), ["T5"]);
	console.log("group-standings shared ungrouped match: ok");
}


// Hand edits after the draw: rosters win. Pool B's match has T5 (never drawn)
// added and T4 (drawn in B) removed; T6 was drawn in A but plays B's match.
{
	const { buildGroupStandings: build } = await import("./group-standings.js");
	const row = (id, position, competed = true) => ({ team_id: id, position, competed });
	const data = {
		teams: [1, 2, 3, 4, 5, 6].map((id) => ({ team_id: id, team_name: `T${id}` })),
		pools: [
			{ pool: "A", team_ids: [1, 3, 6] },
			{ pool: "B", team_ids: [2, 4] },
		],
		matches: [
			// Ungrouped questions, one match per pool (named after the pool).
			{ question_id: "a1", question_name: "1", question_order: 1, match_id: 1, match_name: "Bảng A",
				rows: [row(1, 1), row(3, 2)] },
			{ question_id: "b1", question_name: "1", question_order: 1, match_id: 2, match_name: "Bảng B",
				rows: [row(5, 1), row(2, 2), row(6, 3, false)] },
			// Pool-named question for B (source "pool").
			{ question_id: "b2", question_name: "2", question_order: 2, match_id: 2, match_name: "Bảng B", match_pool: "B",
				rows: [row(2, 1), row(5, 2), row(6, 3)] },
		],
	};
	const res = build(data, { coefs: [1, 1], scale: "group", dnp: "zero" });
	const g = Object.fromEntries(res.groups.map((x) => [x.group, x]));
	assert.deepEqual(Object.keys(g).sort(), ["A", "B"]); // no "Bảng B" table for T5
	assert.deepEqual(g.A.teams.map((t) => t.team_name).sort(), ["T1", "T3"]); // T6 moved out
	assert.deepEqual(g.B.teams.map((t) => t.team_name).sort(), ["T2", "T5", "T6"]); // T4 gone, T5/T6 in
	assert.equal(g.B.scaleTop, 3);
	const t5 = g.B.teams.find((t) => t.team_name === "T5");
	assert.equal(t5.cells.b1.position, 1);
	assert.equal(t5.cells.b2.position, 2);
	console.log("group-standings hand-edited rosters: ok");
}

// A round built by hand: no draw, two matches "Bảng A" / "Bảng B" with teams,
// only Bảng A has a question yet. Both pools are listed with all their teams.
{
	const { buildGroupStandings: build, poolLabelFromMatchName } = await import("./group-standings.js");
	assert.equal(poolLabelFromMatchName("Bảng A"), "A");
	assert.equal(poolLabelFromMatchName("Chung kết"), "Chung kết");
	const row = (id, position) => ({ team_id: id, position, competed: true });
	const data = {
		teams: [{ team_id: "1", team_name: "T1" }, { team_id: "2", team_name: "T2" }],
		pools: [],
		match_rosters: [
			{ match_id: 18, match_name: "Bảng A", teams: [{ id: 1, name: "T1" }, { id: 2, name: "T2" }] },
			{ match_id: 19, match_name: "Bảng B", teams: [{ id: 3, name: "T3" }, { id: 4, name: "T4" }, { id: 5, name: "T5" }] },
		],
		matches: [
			{ question_id: "a1", question_name: "1", question_order: 1, match_id: 18, match_name: "Bảng A",
				rows: [row(2, 1), row(1, 2)] },
		],
	};
	const res = build(data, { coefs: [1], scale: "group", dnp: "zero" });
	const g = Object.fromEntries(res.groups.map((x) => [x.group, x]));
	assert.deepEqual(Object.keys(g), ["A", "B"]);
	assert.equal(g.A.fromDraw, false);
	assert.equal(g.A.fromMatch, true);
	assert.deepEqual(g.A.teams.map((t) => [t.team_name, t.total]), [["T2", 2], ["T1", 1]]);
	assert.deepEqual(g.B.teams.map((t) => t.team_name), ["T3", "T4", "T5"]);
	assert.equal(g.B.columns.length, 0);
	// The same team in two hand-made matches: each question stays in its match.
	const shared = build({
		teams: [],
		pools: [],
		match_rosters: [
			{ match_id: 1, match_name: "Q01", teams: [{ id: 1, name: "T1" }, { id: 2, name: "T2" }] },
			{ match_id: 2, match_name: "Q02", teams: [{ id: 1, name: "T1" }, { id: 3, name: "T3" }] },
		],
		matches: [
			{ question_id: "x", question_name: "1", question_order: 1, match_id: 1, match_name: "Q01", rows: [row(1, 1), row(2, 2)] },
			{ question_id: "y", question_name: "1", question_order: 1, match_id: 2, match_name: "Q02", rows: [row(3, 1), row(1, 2)] },
		],
	}, { coefs: [1], scale: "group", dnp: "zero" });
	const sg = Object.fromEntries(shared.groups.map((x) => [x.group, x]));
	assert.deepEqual(sg.Q01.columns.map((c) => c.question_id), ["x"]);
	assert.deepEqual(sg.Q02.columns.map((c) => c.question_id), ["y"]);
	assert.deepEqual(sg.Q02.teams.map((t) => t.team_name), ["T3", "T1"]);
	// A match with no scored question still lists its teams, even if they also
	// play another match.
	const idle = build({
		teams: [], pools: [],
		match_rosters: [
			{ match_id: 1, match_name: "Practice", teams: [{ id: 1, name: "T1" }, { id: 2, name: "T2" }] },
			{ match_id: 2, match_name: "Loop", teams: [{ id: 1, name: "T1" }, { id: 2, name: "T2" }] },
		],
		matches: [{ question_id: "z", question_name: "1", question_order: 1, match_id: 2, match_name: "Loop", rows: [row(1, 1), row(2, 2)] }],
	}, { coefs: [1], scale: "group", dnp: "zero" });
	const ig = Object.fromEntries(idle.groups.map((x) => [x.group, x]));
	assert.equal(ig.PRACTICE.teams.length, 2);
	assert.equal(ig.LOOP.teams.length, 2);
	// With a real draw, match rosters are ignored.
	const drawn = build({ ...data, pools: [{ pool: "X", team_ids: ["1", "2"] }] }, { coefs: [1], scale: "group", dnp: "zero" });
	assert.deepEqual(drawn.groups.map((x) => x.group), ["X"]);
	console.log("group-standings hand-made round from match rosters: ok");
}
