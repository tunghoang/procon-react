// node src/utils/pool-sheet.test.mjs
import assert from "node:assert/strict";
import { poolHeader, poolSheet, poolSheetRows } from "./pool-sheet.js";

const names = new Map([
	[1, "UET.TLE Speedrun"],
	[2, "PTIT.DeepThink"],
	[3, "HCMUE.Codex"],
	[4, "VKU.PhoenixPA"],
	[5, "A\tB<&>"],
]);
const nameOf = (id) => names.get(Number(id));
const pools = [
	{ pool: "A", team_ids: [1, 2] },
	{ pool: "B", team_ids: ["3", 4, 5] },
];

// Header templates: {pool} = letter, {n} = 1-based position.
assert.equal(poolHeader("Bảng {pool}", "A", 0), "Bảng A");
assert.equal(poolHeader("Bảng 1.{n}", "C", 2), "Bảng 1.3");
assert.equal(poolHeader("Group", "A", 0), "Group");

// One column per pool, shorter pools padded.
assert.deepEqual(poolSheetRows(pools, nameOf, "Bảng 1.{n}"), [
	["Bảng 1.1", "Bảng 1.2"],
	["UET.TLE Speedrun", "HCMUE.Codex"],
	["PTIT.DeepThink", "VKU.PhoenixPA"],
	["", "A\tB<&>"],
]);

const { tsv, html } = poolSheet(pools, nameOf, "Bảng {pool}");
// A tab inside a name must not create an extra cell.
assert.equal(
	tsv,
	"Bảng A\tBảng B\nUET.TLE Speedrun\tHCMUE.Codex\nPTIT.DeepThink\tVKU.PhoenixPA\n\tA B<&>",
);
assert.ok(html.startsWith("<table"));
assert.ok(html.includes(">Bảng A</th>"));
assert.ok(html.includes("A\tB&lt;&amp;&gt;"));
assert.equal((html.match(/<tr>/g) || []).length, 4);

// No pools -> just an empty header row.
assert.deepEqual(poolSheetRows([], nameOf), [[]]);

console.log("pool-sheet: all assertions passed");
