// node src/utils/school-pairs.test.mjs
import assert from "node:assert/strict";
import { completePairs, pairViolations } from "./school-pairs.js";

// Half-filled rows, self pairs, unknown rules and duplicates are dropped.
assert.deepEqual(
	completePairs([
		{ a: "10", b: "", rule: "together" },
		{ a: "10", b: "10", rule: "apart" },
		{ a: "10", b: "13", rule: "near" },
		{ a: 10, b: 13, rule: "together" },
		{ a: "13", b: "10", rule: "together" },
		{ a: "14", b: "10", rule: "apart" },
	]),
	[
		{ a: "10", b: "13", rule: "together" },
		{ a: "14", b: "10", rule: "apart" },
	],
);
assert.deepEqual(completePairs(undefined), []);

// Teams 1, 2 = IUH (10); 3, 4 = PTIT (13); 5 = UET (14); 6 = no school.
const school = new Map([[1, 10], [2, 10], [3, 13], [4, 13], [5, 14], [6, null]]);
const schoolOf = (id) => school.get(Number(id));
const pairs = [
	{ a: 10, b: 13, rule: "together" },
	{ a: 14, b: 10, rule: "apart" },
	{ a: 14, b: 13, rule: "apart" },
];

assert.deepEqual(
	pairViolations(
		[
			{ pool: "A", team_ids: [1, 3] },
			{ pool: "B", team_ids: ["2", "4", 6] },
			{ pool: "C", team_ids: [5, 6] },
		],
		schoolOf,
		pairs,
	),
	[],
);
assert.deepEqual(
	pairViolations(
		[
			{ pool: "A", team_ids: [1, 5] },
			{ pool: "B", team_ids: [2, 3, 4] },
		],
		schoolOf,
		pairs,
	),
	[
		{ pool: "A", rule: "together", a: "10", b: "13", missing: "13" },
		{ pool: "A", rule: "apart", a: "14", b: "10" },
	],
);
assert.deepEqual(pairViolations([{ pool: "A", team_ids: [1] }], schoolOf, []), []);

console.log("school-pairs.test.mjs: OK");
