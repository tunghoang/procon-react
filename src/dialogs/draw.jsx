import * as mui from "@mui/material";
import CasinoIcon from "@mui/icons-material/Casino";
import StarIcon from "@mui/icons-material/Star";
import SaveIcon from "@mui/icons-material/Save";
import { useEffect, useMemo, useRef, useState } from "react";
import { useIntl } from "react-intl";
import { useConfirm } from "material-ui-confirm";
import { useFetchData } from "../api";
import { getError, showMessage } from "../api/commons";
import {
	apiCreatePoolMatches,
	apiDeleteDraw,
	apiGetDraw,
	apiPreviewDraw,
	apiSaveDraw,
} from "../api/draw";
import { isPlayerAccount } from "../utils/roles";

/**
 * "Bốc thăm chia bảng" for one round (SUPERADMIN). Draw on the server (seeded,
 * reproducible: procon-team-manager lib/draw.js), look at it -- optionally
 * revealed team by team for a projector -- move teams by hand if needed, save,
 * then create one match per pool. The round standings split their tables by
 * the saved pools.
 */

const REVEAL_MS = 450;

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
	const inRound = useMemo(
		() => players.filter((t) => (t.Matches || []).length > 0),
		[players],
	);

	const [saved, setSaved] = useState(null);
	const [selected, setSelected] = useState([]);
	const [poolCount, setPoolCount] = useState(4);
	const [seeded, setSeeded] = useState([]);
	const [spreadSchools, setSpreadSchools] = useState(true);
	const [seed, setSeed] = useState("");
	const [reveal, setReveal] = useState(true);
	const [layout, setLayout] = useState(null);
	const [shown, setShown] = useState(Infinity);
	const [dirty, setDirty] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState(null);
	const [menu, setMenu] = useState(null); // {anchor, teamId, from}
	const [template, setTemplate] = useState("Bảng {pool}");
	const [matchResult, setMatchResult] = useState(null);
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
		setMatchResult(null);
		setDirty(false);
		setShown(Infinity);
		apiGetDraw(round.id)
			.then((draw) => {
				if (cancelled) return;
				setSaved(draw);
				if (draw?.pools?.length) {
					setLayout(layoutFromSaved(draw));
					setPoolCount(draw.pools.length);
					if (draw.meta?.seed != null) setSeed(String(draw.meta.seed));
					if (draw.meta?.spread_schools === false) setSpreadSchools(false);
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
			setSelected(inRound);
			setSeeded([]);
			if (inRound.length) setPoolCount(Math.max(1, Math.ceil(inRound.length / 4)));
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
				spread_schools: spreadSchools,
			});
			setSeed(String(out.seed));
			setLayout({
				pools: out.pools,
				order: out.order,
				meta: {
					seed: out.seed,
					spread_schools: out.spread_schools,
					seeded_team_ids: out.seeded_team_ids,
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

	const remove = async () => {
		try {
			await confirm({ title: tr({ id: "draw.deleteConfirm" }) });
		} catch {
			return;
		}
		try {
			await apiDeleteDraw(round.id);
			setSaved(null);
			setLayout(null);
			setDirty(false);
			showMessage(tr({ id: "draw.deleted" }), "success");
			onSaved?.();
		} catch (e) {
			setError(getError(e));
		}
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
	const schoolOf = (id) => byId.get(Number(id))?.group?.name || null;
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
							helperText={tr({ id: "draw.seedHint" })}
							sx={{ width: 170 }}
						/>
					</mui.Stack>
					<mui.Stack direction="row" spacing={2} alignItems="center" useFlexGap flexWrap="wrap">
						<mui.FormControlLabel
							control={
								<mui.Switch
									checked={spreadSchools}
									onChange={(e) => setSpreadSchools(e.target.checked)}
								/>
							}
							label={tr({ id: "draw.spreadSchools" })}
						/>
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

					{busy && <mui.LinearProgress />}
					{error && <mui.Alert severity="error">{error}</mui.Alert>}

					{layout?.pools?.length > 0 && (
						<mui.Box
							sx={{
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
												return (
													<mui.Chip
														key={id}
														size="small"
														color={id === lastPlaced ? "primary" : "default"}
														variant={id === lastPlaced ? "filled" : "outlined"}
														icon={isSeeded ? <StarIcon fontSize="small" /> : undefined}
														label={
															schoolOf(id) ? `${teamLabel(id)} · ${schoolOf(id)}` : teamLabel(id)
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
				{saved?.pools?.length > 0 && (
					<mui.Button color="error" onClick={remove} disabled={busy}>
						{tr({ id: "draw.delete" })}
					</mui.Button>
				)}
				<mui.Box sx={{ flex: 1 }} />
				<mui.Button onClick={handleClose} disabled={busy}>
					{tr({ id: "Close" })}
				</mui.Button>
				<mui.Button
					variant="contained"
					startIcon={<SaveIcon />}
					onClick={save}
					disabled={busy || !dirty || revealing || !layout?.pools?.length}>
					{tr({ id: "draw.save" })}
				</mui.Button>
			</mui.DialogActions>
		</mui.Dialog>
	);
};

export default DrawDialog;
