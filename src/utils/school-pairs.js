/**
 * School pairs of the draw dialog ("IUH always with PTIT", "UET never with
 * IUH"). The server is the authority (procon-team-manager lib/draw.js draws
 * with them and refuses to save a layout that breaks them); this mirrors its
 * check so a hand edit is flagged before Save.
 *
 * A pair is {a, b, rule}: a, b = school (group) ids, rule "together" (every
 * pool holding a team of a also holds a team of b, and vice versa) or "apart"
 * (no pool holds both).
 */

const RULES = ["together", "apart"];

const key = (value) =>
	value === null || value === undefined || String(value).trim() === ""
		? null
		: String(value).trim();

/** The rows worth sending: both schools picked, distinct, a known rule; no duplicates. */
export const completePairs = (pairs) => {
	const out = [];
	const seen = new Set();
	for (const p of pairs || []) {
		const a = key(p?.a);
		const b = key(p?.b);
		if (a === null || b === null || a === b || !RULES.includes(p?.rule)) continue;
		const id = `${p.rule}:${[a, b].sort().join("|")}`;
		if (seen.has(id)) continue;
		seen.add(id);
		out.push({ a, b, rule: p.rule });
	}
	return out;
};

/**
 * Broken pairs in a layout.
 *
 * @param {Array<{pool, team_ids}>} pools
 * @param {(teamId) => string|null} schoolOf  a team's school id, null if none
 * @param {Array<{a, b, rule}>} pairs
 * @returns {Array<{pool, rule, a, b, missing?}>} ids as strings; "together"
 *   names the school the pool lacks in `missing`
 */
export const pairViolations = (pools, schoolOf, pairs) => {
	const list = completePairs(pairs);
	if (!list.length) return [];
	const out = [];
	for (const p of pools || []) {
		const has = new Set();
		for (const id of p.team_ids || []) {
			const school = key(schoolOf(id));
			if (school !== null) has.add(school);
		}
		for (const { a, b, rule } of list) {
			if (rule === "apart" && has.has(a) && has.has(b)) {
				out.push({ pool: p.pool, rule, a, b });
			} else if (rule === "together" && has.has(a) !== has.has(b)) {
				out.push({ pool: p.pool, rule, a, b, missing: has.has(a) ? b : a });
			}
		}
	}
	return out;
};
