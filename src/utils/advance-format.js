/**
 * The organiser's fixed tournament format after the group stage: which team
 * goes into which pool of a later round, by its RANK in a pool of an earlier
 * round. No draw, no randomness -- "Xếp theo kết quả" in the draw dialog fills
 * the pools from the round standings and the admin saves them as the round's
 * draw (then Create matches as usual).
 *
 * Rounds are referred to by their POSITION in the tournament (1 = the first
 * round created, the group stage), pools by their draw label (A = 1, B = 2...,
 * so "bảng 1.3" of the organiser's sheet is round 1, pool C).
 *
 * PROCON26 national (organiser's sheet, 2026-12-09):
 *   round 1  group stage, pools A-F (1.1-1.6), 4 teams each (random draw)
 *   round 2  "Vòng vớt": v.1 = 3rd and 4th of 1.1, 1.3, 1.5; v.2 = of 1.2, 1.4, 1.6
 *   round 3  "Vòng 2": 2.1 = 1st and 2nd of 1.1, 1.3, 1.5 + 1st and 2nd of v.1;
 *            2.2 = the same for 1.2, 1.4, 1.6 and v.2
 *   round 4  "Chung kết": 1st to 4th of 2.1 and 2.2
 */

const slots = (round, pools, ranks) =>
	ranks.flatMap((rank) => pools.map((pool) => ({ round, pool, rank })));

const range = (from, to) => {
	const out = [];
	for (let r = from; r <= to; r += 1) out.push(r);
	return out;
};

/*
 * The editable form of a step ("dynamic form" in the draw dialog): per new pool,
 * a list of sources {round, pools, from, to} = "ranks from..to of these pools of
 * that round". Slots are rank-major within a source (all 3rds, then all 4ths).
 */

/** One source row -> its slots. */
export const ruleSlots = (rule) =>
	slots(Number(rule.round), rule.pools || [], range(Number(rule.from), Number(rule.to)));

/** [{pool, rules}] -> a step {label, pools: [{pool, slots}]}. */
export const stepFromRules = (label, poolRules) => ({
	label,
	pools: (poolRules || []).map((p) => ({ pool: p.pool, slots: (p.rules || []).flatMap(ruleSlots) })),
});

/** The organiser's sheet as editable rows, by round position. */
const NATIONAL_RULES = {
	2: {
		label: "Vòng vớt",
		pools: [
			{ pool: "A", rules: [{ round: 1, pools: ["A", "C", "E"], from: 3, to: 4 }] },
			{ pool: "B", rules: [{ round: 1, pools: ["B", "D", "F"], from: 3, to: 4 }] },
		],
	},
	3: {
		label: "Vòng 2",
		pools: [
			{ pool: "A", rules: [{ round: 1, pools: ["A", "C", "E"], from: 1, to: 2 }, { round: 2, pools: ["A"], from: 1, to: 2 }] },
			{ pool: "B", rules: [{ round: 1, pools: ["B", "D", "F"], from: 1, to: 2 }, { round: 2, pools: ["B"], from: 1, to: 2 }] },
		],
	},
	4: {
		label: "Chung kết",
		pools: [{ pool: "A", rules: [{ round: 3, pools: ["A", "B"], from: 1, to: 4 }] }],
	},
};

export const NATIONAL_FORMAT = Object.freeze({
	id: "procon26-national",
	steps: Object.fromEntries(
		Object.entries(NATIONAL_RULES).map(([pos, st]) => [pos, stepFromRules(st.label, st.pools)]),
	),
});

/**
 * The rows the form starts from for the round at `position`: the organiser's
 * sheet when it has that step, else one empty-ish pool reading the previous
 * round (ranks 1-2 of its pool A). null for the first round (it is drawn).
 */
export const defaultRules = (position) => {
	if (!(position > 1)) return null;
	const st = NATIONAL_RULES[position];
	if (st) return JSON.parse(JSON.stringify(st.pools));
	return [{ pool: "A", rules: [{ round: position - 1, pools: ["A"], from: 1, to: 2 }] }];
};

/** Is `poolRules` exactly the organiser's sheet for `position`? */
export const isDefaultRules = (position, poolRules) =>
	JSON.stringify(defaultRules(position)) === JSON.stringify(poolRules);

/** The next free pool letter (A, B, ... Z, then A2...). */
export const nextPoolLabel = (poolRules) => {
	const used = new Set((poolRules || []).map((p) => String(p.pool).toUpperCase()));
	for (let i = 0; i < 26; i += 1) {
		const l = String.fromCharCode(65 + i);
		if (!used.has(l)) return l;
	}
	return `P${used.size + 1}`;
};

/**
 * Form errors before anything is fetched: [{code, pool, row?}] with code
 * "noPools" (no pool at all), "empty" (a pool with no source), "round" (source
 * round not before this one), "pools" (no pool ticked), "ranks" (from/to not
 * 1 <= from <= to).
 */
export const validateRules = (poolRules, position) => {
	const errors = [];
	if (!(poolRules || []).length) errors.push({ code: "noPools" });
	for (const p of poolRules || []) {
		if (!(p.rules || []).length) errors.push({ code: "empty", pool: p.pool });
		(p.rules || []).forEach((r, i) => {
			const round = Number(r.round);
			const from = Number(r.from);
			const to = Number(r.to);
			if (!(Number.isInteger(round) && round >= 1 && round < position)) errors.push({ code: "round", pool: p.pool, row: i + 1 });
			if (!(r.pools || []).length) errors.push({ code: "pools", pool: p.pool, row: i + 1 });
			if (!(Number.isInteger(from) && Number.isInteger(to) && from >= 1 && to >= from)) errors.push({ code: "ranks", pool: p.pool, row: i + 1 });
		});
	}
	return errors;
};

/** The step of `format` for the round at `position` (1-based), or null. */
export const formatStep = (format, position) => format?.steps?.[position] || null;

/** "Bảng A <- 3A, 3C, 3E, 4A..." -- a step's rule, one line per pool. */
export const describeStep = (step) =>
	(step?.pools || []).map((p) => ({
		pool: p.pool,
		slots: p.slots.map((s) => `${s.rank}${s.pool}·V${s.round}`),
	}));

/** Round positions a step reads from, ascending. */
export const sourceRounds = (step) =>
	[...new Set((step?.pools || []).flatMap((p) => p.slots.map((s) => s.round)))].sort(
		(a, b) => a - b,
	);

/**
 * Fill a step's pools from the source rounds' standings.
 *
 * @param step  a format step
 * @param {Map<number, {name: string, groups: Array}>} sources  round position ->
 *   that round's name and its `buildGroupStandings(...).groups`
 * @returns {{pools: Array<{pool, team_ids, seeded_ids}>,
 *            sources: {[teamId]: {round, round_name, pool, rank}},
 *            problems: Array<{code, round?, pool?, rank?, team?}>,
 *            warnings: Array<{code, round, pool, rank?, teams?}>}}
 *   `problems` make the result unusable -- code "round" (the round does not
 *   exist yet), "pool", "rank", "twice" (a team picked twice); `warnings` ask
 *   the admin to look -- "unplayed" (no results in that pool yet), "tie" (the
 *   picked rank is level with another team).
 */
export const resolveStep = (step, sources) => {
	const problems = [];
	const warnings = [];
	const picked = new Map(); // team id -> slot label
	const sourceOf = {};
	const warnedGroups = new Set();
	const warnedTies = new Set();
	const pools = (step?.pools || []).map((p) => {
		const team_ids = [];
		for (const s of p.slots) {
			const round = sources.get(s.round);
			if (!round) {
				if (!problems.some((x) => x.code === "round" && x.round === s.round)) {
					problems.push({ code: "round", round: s.round });
				}
				continue;
			}
			const group = (round.groups || []).find(
				(g) => String(g.group).toUpperCase() === String(s.pool).toUpperCase(),
			);
			if (!group) {
				problems.push({ code: "pool", round: s.round, pool: s.pool });
				continue;
			}
			const team = group.teams.find((t) => t.rank === s.rank);
			if (!team) {
				problems.push({ code: "rank", round: s.round, pool: s.pool, rank: s.rank });
				continue;
			}
			const key = `${s.round}:${group.group}`;
			const unplayed = group.teams.every((t) => !t.played);
			if (!warnedGroups.has(key) && unplayed) {
				warnedGroups.add(key);
				warnings.push({ code: "unplayed", round: s.round, pool: group.group });
			}
			// Before any result every team is level; "no results yet" says it.
			const tied = !unplayed && group.teams.find(
				(t) => t !== team && t.total === team.total && t.played === team.played,
			);
			const tieKey = `${key}:${[team.team_id, tied?.team_id].sort().join("|")}`;
			if (tied && !warnedTies.has(tieKey)) {
				warnedTies.add(tieKey);
				warnings.push({
					code: "tie",
					round: s.round,
					pool: group.group,
					rank: s.rank,
					teams: [team.team_name, tied.team_name],
				});
			}
			const id = Number(team.team_id);
			if (picked.has(id)) {
				problems.push({ code: "twice", round: s.round, pool: group.group, rank: s.rank, team: team.team_name });
				continue;
			}
			picked.set(id, true);
			sourceOf[id] = { round: s.round, round_name: round.name, pool: group.group, rank: s.rank };
			team_ids.push(id);
		}
		return { pool: p.pool, team_ids, seeded_ids: [] };
	});
	return { pools, sources: sourceOf, problems, warnings };
};
