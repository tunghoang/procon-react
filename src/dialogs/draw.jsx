import * as mui from "@mui/material";
import CasinoIcon from "@mui/icons-material/Casino";
import EmojiEventsIcon from "@mui/icons-material/EmojiEvents";
import StarIcon from "@mui/icons-material/Star";
import SaveIcon from "@mui/icons-material/Save";
import DeleteSweepIcon from "@mui/icons-material/DeleteSweep";
import UndoIcon from "@mui/icons-material/Undo";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import { useEffect, useMemo, useRef, useState } from "react";
import { useIntl } from "react-intl";
import { useConfirm } from "material-ui-confirm";
import { useFetchData } from "../api";
import { api, getError, showMessage } from "../api/commons";
import { SERVICE_API } from "../config/env";
import {
	apiCreatePoolMatches,
	apiDeleteDraw,
	apiGetDraw,
	apiPreviewDraw,
	apiSaveDraw,
} from "../api/draw";
import { isPlayerAccount } from "../utils/roles";
import { copySheet, poolSheet } from "../utils/pool-sheet";
import { pairViolations } from "../utils/school-pairs";
import { buildGroupStandings } from "../utils/group-standings";
import { loadStandingsConfig } from "../utils/standings-config";
import {
	NATIONAL_FORMAT,
	defaultRules,
	describeStep,
	isDefaultRules,
	resolveStep,
	sourceRounds,
	stepFromRules,
	validateRules,
} from "../utils/advance-format";
import AdvanceForm from "./advance-form";
import RestartAltIcon from "@mui/icons-material/RestartAlt";

// Remembered across openings: the header the organiser uses in its own sheet.
const COPY_HEADER_KEY = "draw.copyHeader";

/**
 * "Bốc thăm chia bảng" for one round (SUPERADMIN). Draw on the server (seeded,
 * reproducible: procon-team-manager lib/draw.js), look at it -- optionally
 * revealed team by team for a projector -- move teams by hand if needed, save,
 * then create one match per pool. The round standings split their tables by
 * the saved pools.
 */

const REVEAL_MS = 450;

/** "ignore" | "spread" | "separate" -- see procon-team-manager lib/draw.js. */
const SCHOOL_RULES = ["separate", "spread", "ignore"];

/** The school rule a saved draw was made with (older draws only had the boolean). */
const schoolRuleOf = (meta) =>
	meta?.school_rule || (meta?.spread_schools === false ? "ignore" : "spread");

/** Saved draw (GET) -> the editable layout shape used below. */
const layoutFromSaved = (draw) => ({
	pools: (draw?.pools || []).map((p) => ({
		pool: p.pool,
		team_ids: p.teams.map((t) => Number(t.id)),
		seeded_ids: p.teams.filter((t) => t.seeded).map((t) => Number(t.id)),
	})),
	meta: draw?.meta || {},
	order: null,
});

const DrawDialog = ({ open, close, round, onSaved }) => {
	const { formatMessage: tr } = useIntl();
	const confirm = useConfirm();
	const { data: allTeams } = useFetchData({
		path: "/team",
		name: "Team",
		isFetch: open && !!round?.id,
		config: { params: { round_id: round?.id } },
	});
	const players = useMemo(() => (allTeams || []).filter(isPlayerAccount), [allTeams]);
	const byId = useMemo(() => new Map(players.map((t) => [Number(t.id), t])), [players]);
	// In the round: on its roster (added without a match) or in one of its
	// matches -- `in_round` from GET /team?round_id (older servers: matches only).
	const inRound = useMemo(
		() => players.filter((t) => t.in_round || (t.Matches || []).length > 0),
		[players],
	);

	const [saved, setSaved] = useState(null);
	const [selected, setSelected] = useState([]);
	const [poolCount, setPoolCount] = useState(4);
	const [seeded, setSeeded] = useState([]);
	const [schoolRule, setSchoolRule] = useState("spread");
	const [seed, setSeed] = useState("");
	const [reveal, setReveal] = useState(true);
	const [layout, setLayout] = useState(null);
	const [copyHeader, setCopyHeader] = useState(
		() => localStorage.getItem(COPY_HEADER_KEY) || "Bảng {pool}",
	);
	const [shown, setShown] = useState(Infinity);
	const [dirty, setDirty] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState(null);
	// The last draw failed, so the pools on screen are the previous result.
	const [stale, setStale] = useState(false);
	const [menu, setMenu] = useState(null); // {anchor, teamId, from}
	const [template, setTemplate] = useState("Bảng {pool}");
	const [matchResult, setMatchResult] = useState(null);
	// The tournament's rounds (by id = creation order): this round's position
	// picks its step of the fixed format (utils/advance-format.js).
	const [tourRounds, setTourRounds] = useState([]);
	const [advanceWarnings, setAdvanceWarnings] = useState([]);
	// "draw" (random, with the school rules) or "advance" (filled from earlier
	// rounds' results by the fixed format). Picked per round when it opens.
	const [tab, setTab] = useState("draw");
	// The "Xếp theo kết quả" form rows ([{pool, rules}]) and the pool letters of
	// each earlier round's saved draw ({position: ["A"...]}).
	const [rules, setRules] = useState(null);
	const [srcPools, setSrcPools] = useState({});
	const timer = useRef(null);

	const stopReveal = () => {
		if (timer.current) clearInterval(timer.current);
		timer.current = null;
	};

	// Load the saved draw when the dialog opens.
	useEffect(() => {
		if (!open || !round?.id) return undefined;
		let cancelled = false;
		setError(null);
		setStale(false);
		setMatchResult(null);
		setDirty(false);
		setShown(Infinity);
		setSaved(null);
		setSelected([]);
		setSeeded([]);
		apiGetDraw(round.id)
			.then((draw) => {
				if (cancelled) return;
				setSaved(draw);
				if (draw?.pools?.length) {
					setLayout(layoutFromSaved(draw));
					setPoolCount(draw.pools.length);
					if (draw.meta?.seed != null) setSeed(String(draw.meta.seed));
					setSchoolRule(schoolRuleOf(draw.meta));
				} else {
					setLayout(null);
				}
			})
			.catch((e) => !cancelled && setError(getError(e)));
		return () => {
			cancelled = true;
			stopReveal();
		};
	}, [open, round?.id]);

	// The tournament's rounds, for "Xếp theo kết quả". Any failure just leaves
	// the button hidden.
	useEffect(() => {
		if (!open || !round?.id) return undefined;
		let cancelled = false;
		setTourRounds([]);
		setAdvanceWarnings([]);
		(async () => {
			try {
				const me = await api.get(`${SERVICE_API}/round/${round.id}`);
				if (me?.tournament_id === null || me?.tournament_id === undefined) return;
				const list = await api.get(`${SERVICE_API}/round`, {
					params: { eq_tournament_id: me.tournament_id },
				});
				const rows = [...(list?.data || list || [])].sort((a, b) => Number(a.id) - Number(b.id));
				if (!cancelled) setTourRounds(rows);
			} catch {
				/* no format button */
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [open, round?.id]);
	const position = tourRounds.findIndex((r) => Number(r.id) === Number(round?.id)) + 1;
	// Any round after the first can be filled from results. The form starts
	// from the organiser's sheet (or the last rows used for this round on this
	// browser) and may be edited freely.
	const canAdvance = position > 1;
	const rulesKey = round?.id ? `hexudon.advance.rules.${round.id}` : null;
	useEffect(() => {
		if (!open || !canAdvance) {
			setRules(null);
			return;
		}
		let kept = null;
		try {
			kept = JSON.parse(localStorage.getItem(rulesKey) || "null");
		} catch {
			kept = null;
		}
		setRules(Array.isArray(kept) && kept.length ? kept : defaultRules(position));
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, round?.id, position]);
	const updateRules = (next) => {
		setRules(next);
		try {
			localStorage.setItem(rulesKey, JSON.stringify(next));
		} catch {
			/* not remembered */
		}
	};
	const resetRules = () => {
		setRules(defaultRules(position));
		try {
			localStorage.removeItem(rulesKey);
		} catch {
			/* nothing kept */
		}
	};
	const step = canAdvance && rules ? stepFromRules(round?.name || "", rules) : null;
	const ruleErrors = step ? validateRules(rules, position) : [];
	const customRules = step ? !isDefaultRules(position, rules) : false;
	const totalSlots = step ? step.pools.reduce((n, p) => n + p.slots.length, 0) : 0;
	// Pool letters of the earlier rounds' saved draws, for the form's toggles.
	useEffect(() => {
		if (!open || !canAdvance) return undefined;
		let cancelled = false;
		(async () => {
			const out = {};
			for (let pos = 1; pos < position; pos += 1) {
				const src = tourRounds[pos - 1];
				if (!src) continue;
				try {
					const draw = await apiGetDraw(src.id);
					out[pos] = (draw?.pools || []).map((p) => String(p.pool));
				} catch {
					out[pos] = [];
				}
			}
			if (!cancelled) setSrcPools(out);
		})();
		return () => {
			cancelled = true;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, position, tourRounds]);
	// Later rounds open on "advance" (their saved layout's mode wins if any);
	// the first round, or a round outside the format, stays on "draw".
	useEffect(() => {
		if (!open) return;
		if (saved?.meta?.mode === "draw") setTab("draw");
		else setTab(step ? "advance" : "draw");
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, round?.id, Boolean(step), saved?.meta?.mode]);

	// Default team selection: the saved draw's teams, else the round's roster.
	useEffect(() => {
		if (!open || !players.length) return;
		if (saved?.pools?.length) {
			const ids = new Set(saved.pools.flatMap((p) => p.teams.map((t) => Number(t.id))));
			setSelected(players.filter((t) => ids.has(Number(t.id))));
			const seededIds = new Set(
				saved.pools.flatMap((p) => p.teams.filter((t) => t.seeded).map((t) => Number(t.id))),
			);
			setSeeded(players.filter((t) => seededIds.has(Number(t.id))));
		} else {
			// No saved draw (never drawn, or just cleared): keep a selection the
			// admin already made, so "clear, then draw again" needs no re-picking.
			setSelected((prev) => {
				if (prev.length) return prev;
				if (inRound.length) setPoolCount(Math.max(1, Math.ceil(inRound.length / 4)));
				return inRound;
			});
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, players, saved]);

	const runDraw = async (withSeed) => {
		stopReveal();
		setBusy(true);
		setError(null);
		setMatchResult(null);
		try {
			const out = await apiPreviewDraw(round.id, {
				team_ids: selected.map((t) => t.id),
				pool_count: Number(poolCount),
				...(withSeed && seed !== "" ? { seed: Number(seed) } : {}),
				seeded_team_ids: seeded
					.filter((t) => selected.some((s) => s.id === t.id))
					.map((t) => t.id),
				school_rule: schoolRule,
			});
			setSeed(String(out.seed));
			setStale(false);
			setLayout({
				pools: out.pools,
				order: out.order,
				meta: {
					seed: out.seed,
					school_rule: out.school_rule,
					spread_schools: out.spread_schools,
					seeded_team_ids: out.seeded_team_ids,
					school_pairs: out.school_pairs || [],
				},
			});
			setDirty(true);
			if (reveal) {
				setShown(0);
				timer.current = setInterval(() => {
					setShown((n) => {
						if (n + 1 >= out.order.length) {
							stopReveal();
							return Infinity;
						}
						return n + 1;
					});
				}, REVEAL_MS);
			} else {
				setShown(Infinity);
			}
		} catch (e) {
			const tooBig = e.response?.data?.schools;
			setError(
				Array.isArray(tooBig) && tooBig.length
					? tr(
							{ id: "draw.schoolTooBig" },
							{
								k: Number(poolCount),
								min: Math.max(...tooBig.map((x) => x.count)),
								list: tooBig
									.map(
										(x) =>
											`${x.name || `#${x.school}`} (${tr({ id: "draw.teamCount" }, { n: x.count })})`,
									)
									.join(", "),
							},
						)
					: getError(e),
			);
			if (layout?.pools?.length) setStale(true);
		} finally {
			setBusy(false);
		}
	};

	// A round of the tournament by position: its own name ("Vòng bảng (V1)"),
	// or "Vòng thứ N" when it does not exist yet.
	const roundLabel = (pos) => {
		const name = tourRounds[pos - 1]?.name;
		return name ? `${name} (V${pos})` : tr({ id: "draw.advance.roundN" }, { n: pos });
	};
	const problemText = (x) =>
		tr(
			{ id: `draw.advance.problem.${x.code}` },
			{ round: roundLabel(x.round), pool: x.pool, rank: x.rank, team: x.team },
		);
	const ruleErrorText = (x) => tr({ id: `draw.form.err.${x.code}` }, { pool: x.pool, row: x.row });
	const warningText = (x) =>
		tr(
			{ id: `draw.advance.warn.${x.code}` },
			{ round: roundLabel(x.round), pool: x.pool, rank: x.rank, teams: (x.teams || []).join(" / ") },
		);

	/**
	 * "Xếp theo kết quả": fill this round's pools from the standings of the
	 * earlier rounds, by the fixed format -- no draw. Ranked exactly like the
	 * round standings page (same saved scoring knobs).
	 */
	const advance = async () => {
		stopReveal();
		setBusy(true);
		setError(null);
		setMatchResult(null);
		setAdvanceWarnings([]);
		if (ruleErrors.length) {
			setError(ruleErrors.map(ruleErrorText).join(" · "));
			setBusy(false);
			return;
		}
		try {
			const cfg = loadStandingsConfig();
			const sources = new Map();
			for (const pos of sourceRounds(step)) {
				const src = tourRounds[pos - 1];
				if (!src) continue;
				const data = await api.get(`${SERVICE_API}/round/${src.id}/hexudon-summary`);
				sources.set(pos, { name: src.name, groups: buildGroupStandings(data, cfg).groups });
			}
			const res = resolveStep(step, sources);
			if (res.problems.length) {
				setError(res.problems.map(problemText).join(" · "));
				return;
			}
			setLayout({
				pools: res.pools,
				order: null,
				meta: {
					mode: "advance",
					format: customRules ? "custom" : NATIONAL_FORMAT.id,
					school_rule: "ignore",
					spread_schools: false,
					sources: res.sources,
				},
			});
			setPoolCount(res.pools.length);
			setShown(Infinity);
			setStale(false);
			setDirty(true);
			setAdvanceWarnings(res.warnings);
		} catch (e) {
			setError(getError(e));
		} finally {
			setBusy(false);
		}
	};

	// Which teams are visible during a reveal: the first `shown` placements.
	const visible = useMemo(() => {
		if (!layout?.order || shown === Infinity) return null;
		return new Set(layout.order.slice(0, shown + 1).map((o) => Number(o.team_id)));
	}, [layout, shown]);
	const revealing = visible !== null;
	const lastPlaced = revealing ? Number(layout.order[shown]?.team_id) : null;

	const moveTeam = (teamId, from, to) => {
		setLayout((prev) => ({
			...prev,
			order: null,
			meta: { ...prev.meta, edited: true },
			pools: prev.pools.map((p) => {
				if (p.pool === from) {
					return {
						...p,
						team_ids: p.team_ids.filter((id) => Number(id) !== teamId),
						seeded_ids: (p.seeded_ids || []).filter((id) => Number(id) !== teamId),
					};
				}
				if (p.pool === to) {
					const wasSeeded = prev.pools
						.find((x) => x.pool === from)
						?.seeded_ids?.some((id) => Number(id) === teamId);
					return {
						...p,
						team_ids: [...p.team_ids, teamId],
						seeded_ids: wasSeeded ? [...(p.seeded_ids || []), teamId] : p.seeded_ids,
					};
				}
				return p;
			}),
		}));
		setDirty(true);
		setStale(false);
		setError(null);
	};

	const save = async () => {
		setBusy(true);
		setError(null);
		try {
			const draw = await apiSaveDraw(round.id, { pools: layout.pools, meta: layout.meta });
			setSaved(draw);
			setLayout(layoutFromSaved(draw));
			setDirty(false);
			showMessage(tr({ id: "draw.saved" }), "success");
			onSaved?.();
		} catch (e) {
			setError(getError(e));
		} finally {
			setBusy(false);
		}
	};

	/**
	 * Clear the draw result. An unsaved result is just dropped; a saved one is
	 * deleted on the server (after a confirmation) -- the pool matches stay.
	 */
	const remove = async () => {
		const hasSaved = saved?.pools?.length > 0;
		if (hasSaved) {
			try {
				await confirm({
					title: tr({ id: "draw.delete" }),
					description: tr({ id: "draw.deleteConfirm" }, { round: round?.name || "" }),
					confirmationText: tr({ id: "draw.delete" }),
					cancellationText: tr({ id: "Cancel" }),
					confirmationButtonProps: { color: "error", variant: "contained" },
				});
			} catch {
				return;
			}
		}
		stopReveal();
		setError(null);
		setStale(false);
		setMatchResult(null);
		if (!hasSaved) {
			setLayout(null);
			setDirty(false);
			setShown(Infinity);
			return;
		}
		setBusy(true);
		try {
			await apiDeleteDraw(round.id);
			setSaved(await apiGetDraw(round.id));
			setLayout(null);
			setDirty(false);
			setShown(Infinity);
			showMessage(tr({ id: "draw.deleted" }), "success");
			onSaved?.();
		} catch (e) {
			setError(getError(e));
		} finally {
			setBusy(false);
		}
	};

	/** Throw away an unsaved re-draw / hand edit and show the saved draw again. */
	const revert = () => {
		stopReveal();
		setLayout(layoutFromSaved(saved));
		setPoolCount(saved.pools.length);
		setSchoolRule(schoolRuleOf(saved.meta));
		if (saved.meta?.seed != null) setSeed(String(saved.meta.seed));
		setDirty(false);
		setShown(Infinity);
		setError(null);
		setStale(false);
	};

	const createMatches = async () => {
		setBusy(true);
		setError(null);
		try {
			const out = await apiCreatePoolMatches(round.id, { name_template: template });
			setMatchResult(out);
			setSaved(await apiGetDraw(round.id));
			onSaved?.();
		} catch (e) {
			setError(getError(e));
		} finally {
			setBusy(false);
		}
	};

	const teamLabel = (id) => byId.get(Number(id))?.name || `#${id}`;

	/** The result as a sheet (one column per pool) for Excel / Google Sheets. */
	const copyResult = async () => {
		localStorage.setItem(COPY_HEADER_KEY, copyHeader);
		const ok = await copySheet(poolSheet(layout.pools, teamLabel, copyHeader));
		showMessage(tr({ id: ok ? "draw.copied" : "draw.copyFailed" }), ok ? "success" : "error");
	};
	const schoolOf = (id) => byId.get(Number(id))?.group?.name || null;
	const schoolIdOf = (id) => {
		const team = byId.get(Number(id));
		const g = team?.group_id ?? team?.group?.id;
		return g === null || g === undefined || g === "" ? null : String(g);
	};

	// Teams sharing a pool with a team of their own school (a hand edit, or a
	// "spread" draw that had to double a school up).
	const clashing = useMemo(() => {
		const out = new Set();
		// Pools filled from results put whoever qualified together.
		if (layout?.meta?.mode === "advance") return out;
		for (const p of layout?.pools || []) {
			const bySchool = new Map();
			for (const id of p.team_ids.map(Number)) {
				const school = schoolIdOf(id);
				if (school === null) continue;
				bySchool.set(school, [...(bySchool.get(school) || []), id]);
			}
			for (const ids of bySchool.values()) if (ids.length > 1) ids.forEach((id) => out.add(id));
		}
		return out;
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [layout, byId]);
	const layoutRule = schoolRuleOf(layout?.meta);
	const separateBroken = layoutRule === "separate" && clashing.size > 0;
	const schoolName = (id) =>
		players.find((t) => schoolIdOf(t.id) === String(id))?.group?.name || `#${id}`;
	// The organiser's fixed school pairs live on the server (team-manager
	// lib/draw.js FIXED_SCHOOL_PAIRS); a draw echoes the ones it applied in
	// meta.school_pairs. A hand edit breaking them is flagged here and refused
	// by the server on save -- hard, like "separate".
	const pairBroken = useMemo(
		() =>
			pairViolations(
				layout?.pools || [],
				(id) => schoolIdOf(id),
				layout?.meta?.school_pairs || [],
			),
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[layout, byId],
	);

	const hasSaved = saved?.pools?.length > 0;
	// Selected teams with no school: the school rule cannot see them, so they
	// never count as a clash -- usually a team nobody put in its school's group.
	const noSchool = selected.filter((t) => schoolIdOf(t.id) === null);
	const poolMatch = (pool) => (saved?.pool_matches || []).find((m) => m.pool === pool);
	const nSelected = selected.length;
	const sizes =
		nSelected && Number(poolCount) >= 1
			? (() => {
					const k = Number(poolCount);
					const small = Math.floor(nSelected / k);
					const big = nSelected % k;
					return big ? `${big}×${small + 1} + ${k - big}×${small}` : `${k}×${small}`;
				})()
			: "";

	const handleClose = () => {
		stopReveal();
		close();
	};

	return (
		<mui.Dialog open={open} onClose={busy ? undefined : handleClose} maxWidth="lg" fullWidth>
			<mui.DialogTitle>
				{tr({ id: "draw.title" }, { round: round?.name || "" })}
			</mui.DialogTitle>
			<mui.DialogContent>
				<mui.Stack spacing={2} sx={{ pt: 1 }}>
					{saved?.meta?.drawn_at_sec && !dirty && (
						<mui.Alert severity="info">
							{tr(
								{ id: "draw.savedAt" },
								{
									at: new Date(saved.meta.drawn_at_sec * 1000).toLocaleString(),
									seed: saved.meta.seed ?? "—",
								},
							)}
							{saved.meta.edited ? ` · ${tr({ id: "draw.edited" })}` : ""}
						</mui.Alert>
					)}

					<mui.Tabs
						value={tab}
						onChange={(e, v) => setTab(v)}
						sx={{ borderBottom: 1, borderColor: "divider", minHeight: 40 }}>
						<mui.Tab
							value="draw"
							icon={<CasinoIcon fontSize="small" />}
							iconPosition="start"
							label={tr({ id: "draw.tab.draw" })}
							disabled={busy || revealing}
							sx={{ minHeight: 40 }}
						/>
						<mui.Tab
							value="advance"
							icon={<EmojiEventsIcon fontSize="small" />}
							iconPosition="start"
							label={tr({ id: "draw.tab.advance" })}
							disabled={!step || busy || revealing}
							sx={{ minHeight: 40 }}
						/>
					</mui.Tabs>
					{!step && (
						<mui.Typography variant="caption" color="text.secondary">
							{tr({ id: "draw.tab.advanceOff" })}
						</mui.Typography>
					)}

					{tab === "draw" && (
					<>
					<mui.Stack direction="row" spacing={1} alignItems="flex-start">
						<mui.Autocomplete
							multiple
							fullWidth
							limitTags={12}
							options={players}
							value={selected}
							disableCloseOnSelect
							getOptionLabel={(t) => (t.group?.name ? `${t.name} (${t.group.name})` : t.name)}
							isOptionEqualToValue={(a, b) => a.id === b.id}
							onChange={(e, v) => setSelected(v)}
							renderInput={(params) => (
								<mui.TextField
									{...params}
									size="small"
									label={tr({ id: "draw.teams" }, { n: nSelected })}
								/>
							)}
						/>
						<mui.Stack spacing={0.5}>
							<mui.Button size="small" onClick={() => setSelected(inRound)}>
								{tr({ id: "draw.roundTeams" }, { n: inRound.length })}
							</mui.Button>
							<mui.Button size="small" onClick={() => setSelected(players)}>
								{tr({ id: "draw.allPlayers" }, { n: players.length })}
							</mui.Button>
						</mui.Stack>
					</mui.Stack>

					<mui.Stack direction="row" spacing={2} alignItems="flex-start" useFlexGap flexWrap="wrap">
						<mui.TextField
							size="small"
							type="number"
							label={tr({ id: "draw.poolCount" })}
							value={poolCount}
							onChange={(e) => setPoolCount(e.target.value)}
							inputProps={{ min: 1, max: Math.max(1, nSelected) }}
							helperText={sizes}
							sx={{ width: 150 }}
						/>
						<mui.Autocomplete
							multiple
							sx={{ flex: 1, minWidth: 260 }}
							options={selected}
							value={seeded.filter((t) => selected.some((s) => s.id === t.id))}
							getOptionLabel={(t) => t.name}
							isOptionEqualToValue={(a, b) => a.id === b.id}
							onChange={(e, v) => setSeeded(v)}
							renderInput={(params) => (
								<mui.TextField
									{...params}
									size="small"
									label={tr({ id: "draw.seeded" })}
									helperText={tr({ id: "draw.seededHint" })}
								/>
							)}
						/>
						<mui.TextField
							size="small"
							type="number"
							label={tr({ id: "draw.seed" })}
							value={seed}
							onChange={(e) => setSeed(e.target.value)}
							sx={{ width: 170 }}
						/>
					</mui.Stack>
					<mui.Stack direction="row" spacing={2} alignItems="center" useFlexGap flexWrap="wrap">
						<mui.TextField
							select
							size="small"
							label={tr({ id: "draw.schoolRule" })}
							value={schoolRule}
							onChange={(e) => setSchoolRule(e.target.value)}
							helperText={
								schoolRule === "separate" ? undefined : tr({ id: `draw.schoolRule.${schoolRule}.hint` })
							}
							sx={{ width: 340 }}>
							{SCHOOL_RULES.map((rule) => (
								<mui.MenuItem key={rule} value={rule}>
									{tr({ id: `draw.schoolRule.${rule}` })}
								</mui.MenuItem>
							))}
						</mui.TextField>
						<mui.FormControlLabel
							control={<mui.Switch checked={reveal} onChange={(e) => setReveal(e.target.checked)} />}
							label={tr({ id: "draw.reveal" })}
						/>
						<mui.Box sx={{ flex: 1 }} />
						<mui.Button
							variant="outlined"
							disabled={busy || !nSelected || seed === ""}
							onClick={() => runDraw(true)}>
							{tr({ id: "draw.replaySeed" })}
						</mui.Button>
						<mui.Button
							variant="contained"
							startIcon={<CasinoIcon />}
							disabled={busy || !nSelected || !(Number(poolCount) >= 1)}
							onClick={() => runDraw(false)}>
							{tr({ id: "draw.draw" })}
						</mui.Button>
					</mui.Stack>
					</>
					)}

					{tab === "advance" && step && (
						<>
						<mui.Alert severity="info">
							<strong>
								{tr({ id: "draw.advance.title" }, { label: round?.name || step.label, n: position })}
							</strong>
							{describeStep(step).map((d) => (
								<div key={d.pool}>
									{tr({ id: "standings.group" }, { g: d.pool })} ← {d.slots.join(", ") || "—"}
								</div>
							))}
							<mui.Typography variant="caption" component="div">
								{sourceRounds(step)
									.map((pos) => `V${pos} = ${tourRounds[pos - 1]?.name || tr({ id: "draw.advance.roundN" }, { n: pos })}`)
									.join(" · ")}
								{sourceRounds(step).length ? ". " : ""}
								{tr({ id: "draw.advance.hint" })}
							</mui.Typography>
						</mui.Alert>
						<AdvanceForm
							rules={rules}
							onChange={updateRules}
							position={position}
							tourRounds={tourRounds}
							srcPools={srcPools}
							disabled={busy || revealing}
						/>
						{ruleErrors.length > 0 && (
							<mui.Alert severity="warning">
								{ruleErrors.map((x, i) => (
									<div key={i}>{ruleErrorText(x)}</div>
								))}
							</mui.Alert>
						)}
						<mui.Stack direction="row" spacing={2} alignItems="center" useFlexGap flexWrap="wrap">
							<mui.Typography variant="body2" color="text.secondary">
								{tr({ id: "draw.form.total" }, { n: totalSlots, p: step.pools.length })}
								{customRules ? ` · ${tr({ id: "draw.form.custom" })}` : ""}
							</mui.Typography>
							<mui.Box sx={{ flex: 1 }} />
							{customRules && defaultRules(position) && (
								<mui.Button
									size="small"
									startIcon={<RestartAltIcon />}
									disabled={busy || revealing}
									onClick={resetRules}>
									{tr({ id: "draw.form.reset" })}
								</mui.Button>
							)}
							<mui.Button
								variant="contained"
								startIcon={<EmojiEventsIcon />}
								disabled={busy || revealing || ruleErrors.length > 0}
								sx={{ whiteSpace: "nowrap" }}
								onClick={advance}>
								{tr({ id: "draw.advance.button" })}
							</mui.Button>
						</mui.Stack>
						</>
					)}
					{tab === "advance" && advanceWarnings.length > 0 && layout?.meta?.mode === "advance" && (
						<mui.Alert severity="warning">
							{tr({ id: "draw.advance.warnTitle" })}
							{advanceWarnings.map((w, i) => (
								<div key={i}>{warningText(w)}</div>
							))}
						</mui.Alert>
					)}

					{tab === "draw" && schoolRule !== "ignore" && noSchool.length > 0 && (
						<mui.Alert severity="warning">
							{tr(
								{ id: "draw.noSchool" },
								{
									n: noSchool.length,
									total: nSelected,
									names:
										noSchool
											.slice(0, 10)
											.map((t) => t.name)
											.join(", ") + (noSchool.length > 10 ? ", …" : ""),
								},
							)}
						</mui.Alert>
					)}
					{busy && <mui.LinearProgress />}
					{error && <mui.Alert severity="error">{error}</mui.Alert>}
					{clashing.size > 0 && !revealing && (
						<mui.Alert severity={separateBroken ? "error" : "warning"}>
							{tr(
								{ id: separateBroken ? "draw.clashSeparate" : "draw.clashSpread" },
								{ n: clashing.size },
							)}
						</mui.Alert>
					)}

					{pairBroken.length > 0 && !revealing && (
						<mui.Alert severity="error">
							{tr({ id: "draw.pairBroken" })}
							{pairBroken.map((v) => (
								<div key={`${v.pool}-${v.rule}-${v.a}-${v.b}`}>
									{tr({ id: "standings.group" }, { g: v.pool })}:{" "}
									{v.rule === "apart"
										? tr(
												{ id: "draw.pairBroken.apart" },
												{ a: schoolName(v.a), b: schoolName(v.b) },
											)
										: tr(
												{ id: "draw.pairBroken.together" },
												{
													a: schoolName(v.a === v.missing ? v.b : v.a),
													b: schoolName(v.missing),
												},
											)}
								</div>
							))}
						</mui.Alert>
					)}

					{layout?.pools?.length > 0 && (
						<mui.Stack direction="row" spacing={1} alignItems="center" useFlexGap flexWrap="wrap">
							<mui.Typography variant="subtitle1" fontWeight={600}>
								{tr({ id: "draw.result" })}
							</mui.Typography>
							{stale && (
								<mui.Typography variant="body2" color="warning.main">
									{tr({ id: "draw.staleResult" })}
								</mui.Typography>
							)}
							<mui.Box sx={{ flex: 1 }} />
							<mui.TextField
								size="small"
								sx={{ width: 170 }}
								label={tr({ id: "draw.copyHeader" })}
								title={tr({ id: "draw.copyHeaderHint" })}
								value={copyHeader}
								onChange={(e) => setCopyHeader(e.target.value)}
							/>
							<mui.Button
								variant="outlined"
								startIcon={<ContentCopyIcon />}
								disabled={revealing}
								onClick={copyResult}>
								{tr({ id: "draw.copy" })}
							</mui.Button>
							{hasSaved && dirty && (
								<mui.Button startIcon={<UndoIcon />} disabled={busy} onClick={revert}>
									{tr({ id: "draw.revert" })}
								</mui.Button>
							)}
							<mui.Button
								color="error"
								variant="outlined"
								startIcon={<DeleteSweepIcon />}
								disabled={busy}
								onClick={remove}>
								{tr({ id: hasSaved ? "draw.delete" : "draw.clear" })}
							</mui.Button>
						</mui.Stack>
					)}
					{layout?.pools?.length > 0 && (
						<mui.Box
							sx={{
								opacity: stale ? 0.45 : 1,
								display: "grid",
								gap: 1.5,
								gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))",
							}}>
							{layout.pools.map((p) => {
								const match = poolMatch(p.pool);
								const ids = p.team_ids
									.map(Number)
									.filter((id) => !visible || visible.has(id));
								return (
									<mui.Paper key={p.pool} variant="outlined" sx={{ p: 1.5 }}>
										<mui.Stack direction="row" alignItems="baseline" spacing={1}>
											<mui.Typography variant="h6">
												{tr({ id: "standings.group" }, { g: p.pool })}
											</mui.Typography>
											<mui.Typography variant="caption" color="text.secondary">
												{tr({ id: "draw.teamCount" }, { n: p.team_ids.length })}
											</mui.Typography>
										</mui.Stack>
										{match && (
											<mui.Typography variant="caption" color="success.main" display="block">
												{tr({ id: "draw.hasMatch" }, { name: match.name })}
											</mui.Typography>
										)}
										<mui.Stack spacing={0.5} sx={{ mt: 1 }}>
											{ids.map((id) => {
												const isSeeded = (p.seeded_ids || []).some((s) => Number(s) === id);
												const src = layout.meta?.sources?.[id];
												const base = schoolOf(id) ? `${teamLabel(id)} · ${schoolOf(id)}` : teamLabel(id);
												const clash = clashing.has(id) && !revealing;
												return (
													<mui.Chip
														key={id}
														size="small"
														color={
															id === lastPlaced
																? "primary"
																: clash
																	? separateBroken
																		? "error"
																		: "warning"
																	: "default"
														}
														variant={id === lastPlaced ? "filled" : "outlined"}
														icon={isSeeded ? <StarIcon fontSize="small" /> : undefined}
														label={src ? `${src.rank}${src.pool}·V${src.round}  ${base}` : base}
														title={
															src
																? tr(
																		{ id: "draw.advance.source" },
																		{ rank: src.rank, pool: src.pool, round: src.round_name },
																	)
																: undefined
														}
														onClick={
															revealing
																? undefined
																: (e) => setMenu({ anchor: e.currentTarget, teamId: id, from: p.pool })
														}
														sx={{ justifyContent: "flex-start" }}
													/>
												);
											})}
										</mui.Stack>
									</mui.Paper>
								);
							})}
						</mui.Box>
					)}
					{layout?.pools?.length > 0 && !revealing && (
						<mui.Typography variant="caption" color="text.secondary">
							{tr({ id: "draw.moveHint" })}
						</mui.Typography>
					)}

					{saved?.pools?.length > 0 && !dirty && (
						<mui.Paper variant="outlined" sx={{ p: 1.5 }}>
							<mui.Typography variant="subtitle2" gutterBottom>
								{tr({ id: "draw.matchesTitle" })}
							</mui.Typography>
							<mui.Stack direction="row" spacing={2} alignItems="flex-start">
								<mui.TextField
									size="small"
									label={tr({ id: "draw.nameTemplate" })}
									value={template}
									onChange={(e) => setTemplate(e.target.value)}
									helperText={tr({ id: "draw.nameTemplateHint" })}
									sx={{ width: 260 }}
								/>
								<mui.Button
									variant="outlined"
									disabled={busy || !template.includes("{pool}")}
									onClick={createMatches}>
									{tr({ id: "draw.createMatches" })}
								</mui.Button>
							</mui.Stack>
							{matchResult && (
								<mui.Alert
									severity={matchResult.refused?.length ? "warning" : "success"}
									sx={{ mt: 1 }}>
									{matchResult.message}
									{[...(matchResult.untouched || []), ...(matchResult.refused || [])].map((row) => (
										<div key={`${row.pool}-${row.name}`}>
											{row.pool}: {row.name} — {row.reason}
										</div>
									))}
								</mui.Alert>
							)}
						</mui.Paper>
					)}
				</mui.Stack>
				<mui.Menu
					open={!!menu}
					anchorEl={menu?.anchor}
					onClose={() => setMenu(null)}>
					<mui.MenuItem disabled>{tr({ id: "draw.moveTo" })}</mui.MenuItem>
					{(layout?.pools || [])
						.filter((p) => p.pool !== menu?.from)
						.map((p) => (
							<mui.MenuItem
								key={p.pool}
								onClick={() => {
									moveTeam(menu.teamId, menu.from, p.pool);
									setMenu(null);
								}}>
								{tr({ id: "standings.group" }, { g: p.pool })}
							</mui.MenuItem>
						))}
				</mui.Menu>
			</mui.DialogContent>
			<mui.DialogActions>
				<mui.Box sx={{ flex: 1 }} />
				<mui.Button onClick={handleClose} disabled={busy}>
					{tr({ id: "Close" })}
				</mui.Button>
				<mui.Button
					variant="contained"
					startIcon={<SaveIcon />}
					onClick={save}
					disabled={
						busy ||
						!dirty ||
						revealing ||
						!layout?.pools?.length ||
						separateBroken ||
						pairBroken.length > 0
					}>
					{tr({ id: "draw.save" })}
				</mui.Button>
			</mui.DialogActions>
		</mui.Dialog>
	);
};

export default DrawDialog;
