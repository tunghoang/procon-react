/**
 * Group-stage scoring for the round standings page, as the organiser scores
 * the event (ported from production/scripts/standings.html):
 *
 *   match points = coefficient(match no) x rank point
 *   rank point   = scaleTop - position + 1   (1st takes scaleTop, then -1 per step)
 *   round total  = sum of match points, HIGHEST wins, standings split per group
 *
 * Where a question's group comes from, first match wins:
 *   1. its match was created for a DRAW POOL (`match_pool`, from
 *      POST /round/:id/draw/matches) -> that pool;
 *   2. the QUESTION NAME, `<round>.<group>.<match>` (`1.A.2` = round 1,
 *      group A, match 2);
 *   3. its MATCH: the match name is the group, so a group manager's own
 *      questions still get a board without any naming discipline.
 * The match number is the name's third part when it has one, otherwise the
 * question's order within its match.
 *
 * When the round has a DRAW (`data.pools`, "bốc thăm chia bảng"), a group named
 * after a pool lists exactly that pool's teams -- also before anything has been
 * played -- and a question shared by several pools (one match holding every
 * team, questions named 1.A.x / 1.B.x) only counts the pool's own teams, with
 * positions re-numbered among them. A question with NO group of its own (rule 3:
 * not created for a pool, name not `<round>.<group>.<match>`) whose teams were
 * drawn counts for EVERY pool it holds teams of, the same way -- one shared
 * match for the whole draw then still fills the pool tables; only teams outside
 * every pool stay under the match's own name. Without a draw nothing changes.
 *
 * Hand edits after the draw: the MATCH ROSTERS win over the saved draw. A team
 * that plays the questions of exactly one pool (a pool-named question, or an
 * ungrouped one whose drawn teams all sit in that pool) belongs to that pool,
 * even if it was drawn elsewhere or not at all (added to the match by hand);
 * and a drawn team that is on none of its pool's question rosters (taken out
 * of the match by hand) is no longer listed once the pool has questions.
 *
 * Rounds built BY HAND (no draw, matches created and filled manually): when
 * `data.match_rosters` is given ([{match_id, match_name, teams: [{id, name}]}],
 * from GET /match?eq_round_id=) and the round has no draw, every match becomes
 * a pool named after it ("Bảng A" -> "A"), so each match shows its table with
 * all its teams before any question exists.
 *
 * Input is the team-manager's `/round/:id/hexudon-summary` response. Positions
 * are the backend's (numbered among the teams that actually competed, absentees
 * on the roster take the match's last position), not the engine's raw index.
 *
 * Pure: no React, no fetch, so it can be tested with plain node
 * (`node src/utils/group-standings.test.mjs`).
 */

export const NAME_RE = /^\s*(\d+)\s*\.\s*([A-Za-z]+)\s*\.\s*(\d+)\s*$/;

/** Coefficients the organiser's spreadsheet uses for matches 1..4. */
export const DEFAULT_COEFS = [1, 1.25, 1.5, 1.75];

export const DEFAULT_CONFIG = Object.freeze({
	mode: "coef", // "coef" (this module) | "positions" (the backend's sum of positions)
	coefs: DEFAULT_COEFS,
	scale: "fixed", // "fixed": 1st = largest group's size in the round | "group": that group's size
	dnp: "zero", // "zero": no day submitted scores 0 | "rank": still scores by position
});

/** Coefficient for match `n` (1-based); beyond the configured list keeps the +0.25 step. */
export const coefFor = (coefs, n) => {
	const raw = coefs?.[n - 1];
	// A cleared input stores "" and Number("") is 0 -- that must read as "not
	// set" (default), not as a x0 multiplier. An explicit 0 is honoured.
	if (raw === "" || raw === null || raw === undefined) return 1 + 0.25 * (n - 1);
	const v = Number(raw);
	if (Number.isFinite(v)) return v;
	return 1 + 0.25 * (n - 1);
};

/**
 * Tag every scored question with its group and match number.
 * @returns rows in input order, each `{...match, group, matchNo, fromName}`.
 */
export const classify = (matches) => {
	const out = matches.map((m) => {
		const parsed = NAME_RE.exec(m.question_name || "");
		if (m.match_pool) {
			return {
				...m,
				group: String(m.match_pool).toUpperCase(),
				matchNo: parsed ? Number(parsed[3]) : null,
				fromName: false,
				source: "pool",
			};
		}
		if (parsed) {
			return {
				...m,
				group: parsed[2].toUpperCase(),
				matchNo: Number(parsed[3]),
				fromName: true,
				source: "name",
			};
		}
		return {
			...m,
			group: m.match_name || `#${m.match_id}`,
			matchNo: null,
			fromName: false,
			source: "match",
		};
	});
	// Fallback numbering: the unnumbered questions of one match, by their stored
	// order then name, become match 1, 2, 3... of that group.
	const byMatch = new Map();
	for (const row of out) {
		if (row.matchNo !== null) continue;
		const key = String(row.match_id);
		if (!byMatch.has(key)) byMatch.set(key, []);
		byMatch.get(key).push(row);
	}
	for (const rows of byMatch.values()) {
		rows.sort(
			(a, b) =>
				(a.question_order ?? 0) - (b.question_order ?? 0) ||
				String(a.question_name).localeCompare(String(b.question_name)),
		);
		rows.forEach((row, i) => {
			row.matchNo = i + 1;
		});
	}
	return out;
};

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * A question's rows narrowed to one pool's teams, positions re-numbered among
 * them with the backend's own rules (lib/hexudonSummary.js): competing teams
 * keep their relative order (ties stay tied), a team that did not compete
 * takes the pool's last position.
 */
export const rowsWithinPool = (rows, poolTeamIds) => {
	const inPool = (rows || []).filter((row) => poolTeamIds.has(String(row.team_id)));
	const last = inPool.length;
	const competing = inPool.filter((row) => row.competed);
	return inPool.map((row) => {
		if (!row.competed) return { ...row, position: last };
		const ahead = competing.filter((other) => other.position < row.position).length;
		return { ...row, position: ahead + 1 };
	});
};

/** "Bảng A" / "bang a" / "Pool A" / "Group A" -> "A"; anything else as typed. */
export const poolLabelFromMatchName = (name) =>
	String(name ?? "")
		.trim()
		.replace(/^(bảng|bang|pool|group)\s+/i, "")
		.trim();

/**
 * A hand-made round's matches as draw-like pools: [{pool, team_ids, teams}],
 * one per match that has teams; a label used twice gets the match id appended.
 */
export const poolsFromMatches = (rosters) => {
	const out = [];
	const seen = new Set();
	for (const m of rosters || []) {
		const teams = (m.teams || []).map((t) => ({ team_id: String(t.id ?? t.team_id), team_name: t.name ?? t.team_name }));
		if (!teams.length) continue;
		let label = poolLabelFromMatchName(m.match_name ?? m.name) || `#${m.match_id ?? m.id}`;
		if (seen.has(label.toUpperCase())) label = `${label} (${m.match_id ?? m.id})`;
		seen.add(label.toUpperCase());
		out.push({ pool: label, match_id: String(m.match_id ?? m.id), team_ids: teams.map((t) => t.team_id), teams });
	}
	return out;
};

/** Letter labels sort A..Z then AA.. (not A, AA, B); anything else alphabetically. */
const LETTERS = /^[A-Z]+$/;
const groupOrder = (a, b) =>
	LETTERS.test(a) && LETTERS.test(b)
		? a.length - b.length || a.localeCompare(b)
		: a.localeCompare(b);

/**
 * @param data   `{matches, teams}` from the hexudon-summary endpoint
 * @param config `{coefs, scale, dnp}` (see DEFAULT_CONFIG)
 * @returns {{groups: Array, matchNos: number[], drawn: boolean}} groups sorted
 *   by name, each `{group, fromName, fromDraw, source, scaleTop, columns[], teams[]}`;
 *   a team is `{team_id, team_name, rank, total, played, missed, cells: {[question_id]: cell}}`
 *   and a cell `{position, rp, coef, pts, dnp}`. `drawn` says the round has a draw.
 */
export const buildGroupStandings = (data, config = DEFAULT_CONFIG) => {
	const names = new Map(
		(data?.teams || []).map((t) => [String(t.team_id), t.team_name]),
	);
	// The round's draw, if any: pool label -> its team ids. Without a draw, the
	// round's hand-made matches stand in for it (see the header).
	const drawPools = data?.pools?.length ? data.pools : poolsFromMatches(data?.match_rosters);
	const fromMatches = !data?.pools?.length && drawPools.length > 0;
	const pools = new Map();
	for (const pool of drawPools) {
		const label = String(pool.pool).toUpperCase();
		pools.set(label, new Set((pool.team_ids || []).map(String)));
		for (const t of pool.teams || []) {
			if (!names.has(String(t.team_id))) names.set(String(t.team_id), t.team_name);
		}
	}
	const tagged = classify(data?.matches || []);
	// A hand-made round: a question belongs to ITS match's table (teams may sit
	// in several matches, so "the pools it touches" would cross-count).
	if (fromMatches) {
		const labelOfMatch = new Map(drawPools.map((p) => [p.match_id, String(p.pool).toUpperCase()]));
		for (const q of tagged) {
			const label = labelOfMatch.get(String(q.match_id));
			if (label && q.source !== "pool") {
				q.group = label;
				q.source = "pool";
			}
		}
	}

	// Hand edits: move each team to the one pool whose questions it plays.
	// (Not for pools made from match rosters: those ARE the rosters, and a team
	// may rightly sit in several of them.)
	if (pools.size && !fromMatches) {
		const poolOf = (id) => {
			for (const [label, ids] of pools) if (ids.has(id)) return label;
			return null;
		};
		// The single pool a question belongs to, or null (none / several).
		const targetOf = (q) => {
			if (q.source !== "match") return pools.has(q.group) ? q.group : null;
			const touched = new Set();
			for (const row of q.rows || []) {
				const label = poolOf(String(row.team_id));
				if (label) touched.add(label);
			}
			return touched.size === 1 ? [...touched][0] : null;
		};
		const plays = new Map(); // team id -> Set(pool labels it plays in)
		for (const q of tagged) {
			const label = targetOf(q);
			if (!label) continue;
			for (const row of q.rows || []) {
				const id = String(row.team_id);
				if (!plays.has(id)) plays.set(id, new Set());
				plays.get(id).add(label);
			}
		}
		for (const [id, labels] of plays) {
			const drawn = poolOf(id);
			if ((drawn && labels.has(drawn)) || labels.size !== 1) continue;
			const [label] = labels;
			if (drawn) pools.get(drawn).delete(id);
			pools.get(label).add(id);
		}
	}

	const groups = new Map();
	const groupFor = (label, fromName, source) => {
		if (!groups.has(label)) {
			const drawnTeams = pools.get(label);
			groups.set(label, {
				group: label,
				fromName,
				source,
				// `pooled`: listed by the draw (or a hand-made match), so only
				// its own teams count; `fromDraw` is the display flag.
				pooled: !!drawnTeams,
				fromDraw: !!drawnTeams && !fromMatches,
				fromMatch: !!drawnTeams && fromMatches,
				questions: [],
				// A drawn pool lists exactly its drawn teams, played or not.
				teamIds: new Set(drawnTeams || []),
			});
		}
		return groups.get(label);
	};
	// Every pool gets a table straight after the draw, before any question.
	for (const label of pools.keys()) groupFor(label, false, "pool");
	for (let q of tagged) {
		// An ungrouped question over drawn teams: one entry per pool it touches.
		if (pools.size && q.source === "match") {
			const ids = new Set((q.rows || []).map((row) => String(row.team_id)));
			let touched = false;
			for (const [label, poolIds] of pools) {
				if (![...poolIds].some((id) => ids.has(id))) continue;
				touched = true;
				groupFor(label, false, "pool").questions.push({
					...q,
					group: label,
					rows: rowsWithinPool(q.rows, poolIds),
				});
			}
			if (touched) {
				const outside = (q.rows || []).filter(
					(row) => ![...pools.values()].some((poolIds) => poolIds.has(String(row.team_id))),
				);
				if (!outside.length) continue;
				q = { ...q, rows: outside };
			}
		}
		const g = groupFor(q.group, q.fromName, q.source);
		if (g.pooled) {
			// Only the pool's own teams count, positions among them.
			g.questions.push({ ...q, rows: rowsWithinPool(q.rows, pools.get(q.group)) });
		} else {
			g.questions.push(q);
			for (const row of q.rows || []) g.teamIds.add(String(row.team_id));
		}
	}

	// A drawn team on none of its pool's question rosters was taken out by hand.
	for (const g of groups.values()) {
		if (!g.pooled || !g.questions.length) continue;
		const onRoster = new Set();
		for (const q of g.questions) for (const row of q.rows || []) onRoster.add(String(row.team_id));
		g.teamIds = new Set([...g.teamIds].filter((id) => onRoster.has(id)));
	}

	// "fixed" hands every group the same ladder, sized by the largest group of
	// the round -- the spreadsheet's column is 4/3/2/1 for every group even
	// where one group has only 3 teams. "group" sizes each ladder to its group.
	let largest = 0;
	for (const g of groups.values()) largest = Math.max(largest, g.teamIds.size);

	const allMatchNos = new Set();
	const out = [];
	const sortedGroups = [...groups.values()].sort((a, b) => groupOrder(a.group, b.group));
	for (const g of sortedGroups) {
		const scaleTop = config.scale === "group" ? g.teamIds.size : largest;
		const columns = [...g.questions]
			.sort(
				(a, b) =>
					a.matchNo - b.matchNo ||
					String(a.question_name).localeCompare(String(b.question_name)),
			)
			.map((q) => ({
				question_id: q.question_id,
				question_name: q.question_name,
				match_name: q.match_name,
				matchNo: q.matchNo,
				coef: coefFor(config.coefs, q.matchNo),
			}));
		columns.forEach((c) => allMatchNos.add(c.matchNo));

		const teams = new Map();
		for (const id of g.teamIds) {
			teams.set(id, {
				team_id: id,
				team_name: names.get(id) || `#${id}`,
				total: 0,
				played: 0,
				missed: 0,
				cells: {},
			});
		}
		for (const q of g.questions) {
			const coef = coefFor(config.coefs, q.matchNo);
			for (const row of q.rows || []) {
				const t = teams.get(String(row.team_id));
				if (!t) continue;
				const dnp = !row.competed;
				const rp = Math.max(0, scaleTop - row.position + 1);
				const pts = dnp && config.dnp === "zero" ? 0 : round2(rp * coef);
				t.cells[q.question_id] = { position: row.position, rp, coef, pts, dnp };
				t.total = round2(t.total + pts);
				if (dnp) t.missed += 1;
				else t.played += 1;
			}
		}
		const list = [...teams.values()].sort(
			(a, b) =>
				b.total - a.total ||
				b.played - a.played ||
				a.team_name.localeCompare(b.team_name),
		);
		list.forEach((t, i) => {
			t.rank = i + 1;
		});
		out.push({
			group: g.group,
			fromName: g.fromName,
			fromDraw: g.fromDraw,
			fromMatch: !!g.fromMatch,
			source: g.source,
			scaleTop,
			columns,
			teams: list,
		});
	}
	return {
		groups: out,
		matchNos: [...allMatchNos].sort((a, b) => a - b),
		drawn: pools.size > 0,
	};
};

/** CSV of the grouped standings (with a BOM so Excel reads the Vietnamese). */
export const toCsv = (model, labels) => {
	const cell = (v) =>
		/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
	const lines = [];
	for (const g of model.groups) {
		lines.push(
			[
				labels.group,
				"#",
				labels.team,
				...g.columns.flatMap((c) => [
					`${c.question_name} ${labels.position}`,
					`${c.question_name} ${labels.points}`,
				]),
				labels.total,
			]
				.map(cell)
				.join(","),
		);
		for (const t of g.teams) {
			const row = [g.group, t.rank, t.team_name];
			for (const c of g.columns) {
				const x = t.cells[c.question_id];
				row.push(x ? (x.dnp ? labels.dnp : x.position) : "", x ? x.pts : "");
			}
			row.push(t.total);
			lines.push(row.map(cell).join(","));
		}
		lines.push("");
	}
	return "﻿" + lines.join("\n") + "\n";
};
