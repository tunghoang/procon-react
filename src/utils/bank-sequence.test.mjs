import assert from "node:assert/strict";
import { bankStock, pickSequence } from "./bank-sequence.js";

const bank = [
	{ id: 1, difficulty: "easy", used_count: 1, createdAt: "2026-01-01" },
	{ id: 2, difficulty: "easy", used_count: 0, createdAt: "2026-01-03" },
	{ id: 3, difficulty: "easy", used_count: 0, createdAt: "2026-01-02" },
	{ id: 4, difficulty: "medium", used_count: 0, createdAt: "2026-01-01" },
	{ id: 5, difficulty: "hard", used_count: 2, createdAt: "2026-01-01" },
];
// Unused first, then oldest: easy -> 3, 2, then the used one 1.
assert.deepEqual(pickSequence(bank, ["easy", "easy", "medium", "hard"]), { ids: [3, 2, 4, 5], missing: [] });
assert.deepEqual(pickSequence(bank, ["easy", "easy", "easy", "easy"]), {
	ids: [3, 2, 1],
	missing: [{ index: 3, difficulty: "easy" }],
});
// "" = any difficulty, never a board twice.
assert.deepEqual(pickSequence(bank, ["medium", ""]).ids, [4, 3]);
assert.deepEqual(pickSequence(bank, []), { ids: [], missing: [] });
assert.deepEqual(bankStock(bank).easy, { total: 3, unused: 2 });
console.log("bank-sequence: ok");
