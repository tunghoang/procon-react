/**
 * Turn a sequence of difficulty tags ("easy", "easy", "medium", "hard"; ""
 * = any) into concrete bank boards, one per tag, in that order. Same choice
 * rule as POST /question/from-bank: unused boards first, then the oldest, and
 * a board is never used twice in one sequence.
 *
 * @returns {{ids: number[], missing: Array<{index: number, difficulty: string}>}}
 *   `missing` lists the tags no board was left for (ids then omits them).
 */
export const bankOrder = (a, b) =>
	(a.used_count || 0) - (b.used_count || 0) ||
	String(a.createdAt).localeCompare(String(b.createdAt)) ||
	a.id - b.id;

export const pickSequence = (bank, tags) => {
	const sorted = [...(bank || [])].sort(bankOrder);
	const taken = new Set();
	const ids = [];
	const missing = [];
	(tags || []).forEach((difficulty, index) => {
		const row = sorted.find((r) => !taken.has(r.id) && (!difficulty || r.difficulty === difficulty));
		if (!row) {
			missing.push({ index, difficulty });
			return;
		}
		taken.add(row.id);
		ids.push(row.id);
	});
	return { ids, missing };
};

/** {difficulty: {total, unused}} for the availability hint. */
export const bankStock = (bank) => {
	const out = {};
	for (const row of bank || []) {
		const d = row.difficulty || "";
		out[d] = out[d] || { total: 0, unused: 0 };
		out[d].total += 1;
		if (!row.used_count) out[d].unused += 1;
	}
	return out;
};
