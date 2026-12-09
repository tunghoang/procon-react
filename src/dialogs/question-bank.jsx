import * as mui from "@mui/material";
import { DateTimePicker } from "@mui/x-date-pickers";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import AddIcon from "@mui/icons-material/Add";
import { Fragment, useContext, useEffect, useMemo, useState } from "react";
import { useIntl } from "react-intl";
import { getError, showMessage } from "../api/commons";
import {
	apiBankGenerate,
	apiBankImport,
	apiBankItem,
	apiBankList,
	apiQuestionsFromBank,
} from "../api/bank";
import HexBoard from "../components/procon26/hex-board";
import { useFetchData } from "../api";
import Context from "../context";
import { withZeroSeconds, copyText } from "../utils/commons";
import { serverNow } from "../utils/server-clock";
import { bankStock, pickSequence } from "../utils/bank-sequence";
import { BANK_TAGS, difficultyLabel, tagColor } from "../utils/difficulty-tags";

/**
 * Question-bank dialogs (SUPERADMIN): generate a batch, import JSON, preview a
 * board, and create a match's questions from the bank. Backend:
 * procon-team-manager controllers/bank.js and POST /question/from-bank.
 */

export const DIFFICULTIES = ["easy", "medium", "hard", "very_hard"];

const DIFFICULTY_COLOR = {
	easy: "success",
	medium: "info",
	hard: "warning",
	very_hard: "error",
};

/** Marks a "freestyle" board (allow_decorative_islands): islands allowed. */
export const FreestyleChip = () => {
	const { formatMessage: tr } = useIntl();
	return (
		<mui.Chip
			size="small"
			color="secondary"
			label={tr({ id: "questions.freestyleTag" })}
			title={tr({ id: "questions.freestyleHint" })}
		/>
	);
};

/** A difficulty chip; unknown/empty labels are shown as they are. */
export const DifficultyChip = ({ value }) => {
	const { formatMessage: tr } = useIntl();
	if (!value) return <mui.Typography variant="caption" color="text.secondary">—</mui.Typography>;
	return (
		<mui.Chip
			size="small"
			color={DIFFICULTY_COLOR[value] || tagColor(value)}
			variant="outlined"
			label={difficultyLabel(tr, value)}
		/>
	);
};

/** 754 -> "12:34". */
export const formatDuration = (seconds) => {
	const s = Math.max(0, Math.round(Number(seconds) || 0));
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** One line describing a stored board: "#12 · 20×20 · 7d · 4 agents". */
export const bankLabel = (row, tr) =>
	[
		`#${row.id}`,
		row.name,
		`${row.width}×${row.height}`,
		tr({ id: "bank.daysShort" }, { n: row.days }),
		tr({ id: "bank.agentsShort" }, { n: row.agents }),
		row.used_count ? tr({ id: "bank.usedTimes" }, { n: row.used_count }) : null,
	]
		.filter(Boolean)
		.join(" · ");

const DifficultySelect = ({ value, onChange, allowAny = false, label, options = DIFFICULTIES }) => {
	const { formatMessage: tr } = useIntl();
	return (
		<mui.TextField
			select
			size="small"
			fullWidth
			label={label || tr({ id: "questions.difficulty" })}
			value={value}
			onChange={(e) => onChange(e.target.value)}>
			{allowAny && <mui.MenuItem value="">{tr({ id: "bank.anyDifficulty" })}</mui.MenuItem>}
			{options.map((d) => (
				<mui.MenuItem key={d} value={d}>
					{difficultyLabel(tr, d)}
				</mui.MenuItem>
			))}
		</mui.TextField>
	);
};

/* ------------------------------------------------------------------------- */

const SEQUENCE_KEY = "hexudon.bank.sequence";
const DEFAULT_SEQUENCE = ["easy (V1 - V2)", "easy (V1 - V2)", "medium (V1 - V2)", "hard (V1 - V2)"];
const loadSequence = () => {
	try {
		const v = JSON.parse(localStorage.getItem(SEQUENCE_KEY) || "null");
		return Array.isArray(v) && v.length && v.every((d) => d === "" || BANK_TAGS.includes(d)) ? v : DEFAULT_SEQUENCE;
	} catch {
		return DEFAULT_SEQUENCE;
	}
};
const CYCLE = [...BANK_TAGS, ""];

/**
 * The difficulty sequence of "auto" mode: one tag per question, in order
 * (Dễ -> Dễ -> Trung bình -> Khó...). Click a tag to change its difficulty,
 * x to drop it, the buttons append one. No limit on the length.
 */
const SequenceEditor = ({ tags, onChange, stock }) => {
	const { formatMessage: tr } = useIntl();
	const label = (d) => (d ? difficultyLabel(tr, d) : tr({ id: "bank.anyDifficulty" }));
	return (
		<mui.Stack spacing={1}>
			<mui.Typography variant="body2" color="text.secondary">
				{tr({ id: "bank.sequence" })}
			</mui.Typography>
			<mui.Stack direction="row" spacing={0.75} useFlexGap flexWrap="wrap" alignItems="center">
				{tags.map((d, i) => (
					<Fragment key={i}>
						{i > 0 && <mui.Typography color="text.disabled">→</mui.Typography>}
						<mui.Chip
							size="small"
							color={d ? tagColor(d) : "default"}
							label={`${i + 1}. ${label(d)}`}
							onClick={() => onChange(tags.map((x, j) => (j === i ? CYCLE[(CYCLE.indexOf(x) + 1) % CYCLE.length] : x)))}
							onDelete={() => onChange(tags.filter((_, j) => j !== i))}
						/>
					</Fragment>
				))}
				{!tags.length && (
					<mui.Typography variant="caption" color="error">
						{tr({ id: "bank.sequenceEmpty" })}
					</mui.Typography>
				)}
			</mui.Stack>
			<mui.Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" alignItems="center">
				{CYCLE.map((d) => (
					<mui.Button
						key={d || "any"}
						size="small"
						variant="outlined"
						color={d ? tagColor(d) : "inherit"}
						startIcon={<AddIcon />}
						onClick={() => onChange([...tags, d])}>
						{label(d)}
					</mui.Button>
				))}
				{tags.length > 0 && (
					<mui.Button size="small" color="secondary" onClick={() => onChange([])}>
						{tr({ id: "bank.sequenceClear" })}
					</mui.Button>
				)}
			</mui.Stack>
			<mui.Typography variant="caption" color="text.secondary">
				{tr({ id: "bank.sequenceStock" })}:{" "}
				{BANK_TAGS.map((d) => `${label(d)} ${stock[d]?.unused || 0}/${stock[d]?.total || 0}`).join(" · ")}
			</mui.Typography>
		</mui.Stack>
	);
};

/* ------------------------------------------------------------------------- */

export const BankGenerateDialog = ({ open, close, onDone }) => {
	const { formatMessage: tr } = useIntl();
	const [form, setForm] = useState({
		difficulty: "medium",
		count: 10,
		seed: "",
		name_prefix: "",
		note: "",
	});
	const [busy, setBusy] = useState(false);
	const [result, setResult] = useState(null);

	useEffect(() => {
		if (open) setResult(null);
	}, [open]);

	const set = (key) => (e) => setForm((prev) => ({ ...prev, [key]: e.target.value }));

	const submit = async () => {
		setBusy(true);
		try {
			const out = await apiBankGenerate({ ...form, count: Number(form.count) });
			setResult(out);
			if (out.created_count) {
				showMessage(
					tr({ id: "bank.generated" }, { n: out.created_count, total: Number(form.count) }),
					out.failed?.length ? "warning" : "success",
					4000,
				);
				onDone?.();
			} else {
				showMessage(out.failed?.[0]?.message || out.message, "error", 6000);
			}
		} catch (e) {
			showMessage(getError(e), "error", 6000);
		} finally {
			setBusy(false);
		}
	};

	return (
		<mui.Dialog open={open} onClose={busy ? undefined : close} maxWidth="sm" fullWidth>
			<mui.DialogTitle>{tr({ id: "bank.generateTitle" })}</mui.DialogTitle>
			<mui.DialogContent>
				<mui.Stack spacing={2} sx={{ pt: 1 }}>
					<mui.Alert severity="info">{tr({ id: "bank.generateHint" })}</mui.Alert>
					<mui.Stack direction="row" spacing={2}>
						<DifficultySelect
							value={form.difficulty}
							onChange={(difficulty) => setForm((prev) => ({ ...prev, difficulty }))}
						/>
						<mui.TextField
							size="small"
							type="number"
							label={tr({ id: "bank.count" })}
							value={form.count}
							onChange={set("count")}
							inputProps={{ min: 1, max: 100 }}
							helperText="1-100"
							sx={{ width: 140 }}
						/>
					</mui.Stack>
					<mui.Stack direction="row" spacing={2}>
						<mui.TextField
							size="small"
							type="number"
							fullWidth
							label={tr({ id: "bank.baseSeed" })}
							value={form.seed}
							onChange={set("seed")}
							helperText={tr({ id: "bank.baseSeedHint" })}
						/>
						<mui.TextField
							size="small"
							fullWidth
							label={tr({ id: "bank.namePrefix" })}
							value={form.name_prefix}
							onChange={set("name_prefix")}
							placeholder="medium-"
						/>
					</mui.Stack>
					<mui.TextField
						size="small"
						fullWidth
						label={tr({ id: "bank.note" })}
						value={form.note}
						onChange={set("note")}
					/>
					{busy && <mui.LinearProgress />}
					{result && (
						<mui.Alert severity={result.failed?.length ? "warning" : "success"}>
							{tr(
								{ id: "bank.generated" },
								{ n: result.created_count, total: Number(form.count) },
							)}
							{result.failed?.map((f) => (
								<div key={f.index}>
									#{f.index + 1}
									{f.seed != null ? ` (seed ${f.seed})` : ""}: {f.message}
								</div>
							))}
						</mui.Alert>
					)}
				</mui.Stack>
			</mui.DialogContent>
			<mui.DialogActions>
				<mui.Button onClick={close} disabled={busy}>
					{tr({ id: "Close" })}
				</mui.Button>
				<mui.Button variant="contained" onClick={submit} disabled={busy || !(Number(form.count) >= 1)}>
					{tr({ id: "bank.generate" })}
				</mui.Button>
			</mui.DialogActions>
		</mui.Dialog>
	);
};

/* ------------------------------------------------------------------------- */

/** Accepts one payload, an array of payloads, or {boards: [...]}. */
const parseImport = (text) => {
	const parsed = JSON.parse(text);
	if (Array.isArray(parsed)) return parsed;
	if (Array.isArray(parsed?.boards)) return parsed.boards;
	return [parsed];
};

export const BankImportDialog = ({ open, close, onDone }) => {
	const { formatMessage: tr } = useIntl();
	const [text, setText] = useState("");
	const [difficulty, setDifficulty] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState(null);

	useEffect(() => {
		if (open) {
			setText("");
			setError(null);
		}
	}, [open]);

	const submit = async () => {
		let boards;
		try {
			boards = parseImport(text);
		} catch (e) {
			setError(`JSON: ${e.message}`);
			return;
		}
		setBusy(true);
		setError(null);
		try {
			const out = await apiBankImport(boards, difficulty ? { difficulty } : {});
			showMessage(
				`${tr({ id: "bank.imported" }, { n: out.created_count })} ${tr(
					{ id: "bank.autoTagged" },
					{ n: out.auto_tagged ?? 0, rest: out.unclassified ?? 0 },
				)}`,
				out.unclassified ? "warning" : "success",
				6000,
			);
			onDone?.();
			close();
		} catch (e) {
			setError(getError(e));
		} finally {
			setBusy(false);
		}
	};

	return (
		<mui.Dialog open={open} onClose={busy ? undefined : close} maxWidth="md" fullWidth>
			<mui.DialogTitle>{tr({ id: "bank.importTitle" })}</mui.DialogTitle>
			<mui.DialogContent>
				<mui.Stack spacing={2} sx={{ pt: 1 }}>
					<mui.Alert severity="info">{tr({ id: "bank.importHint" })}</mui.Alert>
					<DifficultySelect
						value={difficulty}
						onChange={setDifficulty}
						allowAny
						options={BANK_TAGS}
						label={tr({ id: "bank.importDifficulty" })}
					/>
					<mui.TextField
						multiline
						minRows={10}
						maxRows={20}
						fullWidth
						value={text}
						onChange={(e) => setText(e.target.value)}
						placeholder='[{"daySeconds": [...], "daySteps": [...], "map": {...}, "spots": [...], "fuelLimits": ..., "busyThreshold": ..., "jammedThreshold": ..., "agents": [start cells]}]'
						inputProps={{ style: { fontFamily: "monospace", fontSize: 12 } }}
					/>
					{error && <mui.Alert severity="error">{error}</mui.Alert>}
				</mui.Stack>
			</mui.DialogContent>
			<mui.DialogActions>
				<mui.Button onClick={close} disabled={busy}>
					{tr({ id: "Cancel" })}
				</mui.Button>
				<mui.Button variant="contained" onClick={submit} disabled={busy || !text.trim()}>
					{tr({ id: "bank.import" })}
				</mui.Button>
			</mui.DialogActions>
		</mui.Dialog>
	);
};

/* ------------------------------------------------------------------------- */

export const BankPreviewDialog = ({ open, close, bankId }) => {
	const { formatMessage: tr } = useIntl();
	const [item, setItem] = useState(null);
	const [error, setError] = useState(null);

	useEffect(() => {
		if (!open || !bankId) return undefined;
		let cancelled = false;
		setItem(null);
		setError(null);
		apiBankItem(bankId)
			.then((row) => !cancelled && setItem(row))
			.catch((e) => !cancelled && setError(getError(e)));
		return () => {
			cancelled = true;
		};
	}, [open, bankId]);

	const board = item?.board;
	return (
		<mui.Dialog open={open} onClose={close} maxWidth="lg">
			<mui.DialogTitle>
				{item ? bankLabel(item, tr) : tr({ id: "bank.preview" })}
			</mui.DialogTitle>
			<mui.DialogContent>
				{!item && !error && <mui.LinearProgress />}
				{error && <mui.Alert severity="error">{error}</mui.Alert>}
				{item && (
					<mui.Stack spacing={1.5}>
						<mui.Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" alignItems="center">
							<DifficultyChip value={item.difficulty} />
							{item.freestyle && <FreestyleChip />}
							{[
								[tr({ id: "questions.mapSize" }), `${item.width}×${item.height}`],
								[tr({ id: "questions.days" }), item.days],
								[tr({ id: "questions.agents" }), item.agents],
								[tr({ id: "questions.spots" }), item.spots],
								[tr({ id: "questions.brands" }), item.brands],
								[tr({ id: "bank.duration" }), formatDuration(item.duration_seconds)],
								["Seed", item.seed ?? "—"],
								["fuelLimits", board?.fuelLimits],
								["busy/jammed", `${board?.busyThreshold}/${board?.jammedThreshold}`],
							].map(([label, value]) => (
								<mui.Chip key={label} size="small" variant="outlined" label={`${label}: ${value}`} />
							))}
							<mui.IconButton
								size="small"
								title={tr({ id: "questions.copyData" })}
								onClick={() => {
									copyText(JSON.stringify(board));
									showMessage(tr({ id: "common.copied" }), "success");
								}}>
								<ContentCopyIcon fontSize="small" />
							</mui.IconButton>
						</mui.Stack>
						{board?.daySteps && (
							<mui.Typography variant="caption" color="text.secondary">
								daySteps: {board.daySteps.join(", ")} — daySeconds: {board.daySeconds.join(", ")}
								{" — "}
								{tr({ id: "questions.selectionSeconds" })}: {board.agent_selection_time_limit ?? 0}
							</mui.Typography>
						)}
						{item.note && <mui.Alert severity="info">{item.note}</mui.Alert>}
						{board?.map?.cells && <HexBoard mapConfig={board} radius={9} />}
					</mui.Stack>
				)}
			</mui.DialogContent>
			<mui.DialogActions>
				<mui.Button onClick={close}>{tr({ id: "Close" })}</mui.Button>
			</mui.DialogActions>
		</mui.Dialog>
	);
};

/* ------------------------------------------------------------------------- */

/**
 * Create several questions from the bank, scheduled back to back
 * (POST /question/from-bank), for ONE OR MORE matches of the current round at
 * once (e.g. every pool of a draw). With "same boards" the first match picks
 * the boards and every other match gets exactly those, in the same order and
 * schedule, so parallel pools play identical maps. `{pool}` in the name prefix
 * becomes the match's pool label (or its name when it has no pool).
 */
export const CreateFromBankDialog = ({ open, close, onDone }) => {
	const { formatMessage: tr } = useIntl();
	const { round } = useContext(Context);
	const { data: matches } = useFetchData({
		path: "/match",
		isFetch: open,
		config: { params: { eq_round_id: round?.id } },
	});
	const [matchIds, setMatchIds] = useState([]);
	const [sameBoards, setSameBoards] = useState(true);
	const [mode, setMode] = useState("auto"); // "auto" | "pick"
	const [difficulty, setDifficulty] = useState("");
	const [tags, setTags] = useState(loadSequence);
	const updateTags = (next) => {
		setTags(next);
		try {
			localStorage.setItem(SEQUENCE_KEY, JSON.stringify(next));
		} catch {
			/* not remembered */
		}
	};
	const [picked, setPicked] = useState([]);
	const [bank, setBank] = useState([]);
	const [namePrefix, setNamePrefix] = useState("");
	const [nameStart, setNameStart] = useState(1);
	const [startsAt, setStartsAt] = useState(() =>
		withZeroSeconds(new Date(serverNow() + 10 * 60 * 1000)),
	);
	const [gap, setGap] = useState(60);
	const [selection, setSelection] = useState("");
	const [weight, setWeight] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState(null);
	const [result, setResult] = useState(null);

	useEffect(() => {
		if (!open) return;
		setError(null);
		setResult(null);
		setPicked([]);
		apiBankList().then(setBank);
	}, [open]);

	// Default the first start to the (first) match's own start time, as the
	// single create dialog does.
	const selectedMatches = matches.filter((m) => matchIds.includes(m.id));
	const match = selectedMatches[0] || null;
	useEffect(() => {
		if (match?.start_time) {
			const at = new Date(match.start_time);
			if (at.getTime() > serverNow()) setStartsAt(withZeroSeconds(at));
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [match?.id]);
	const prefixFor = (m) =>
		namePrefix.replace(/\{pool\}/gi, m ? String(m.pool || m.name || "") : "");

	const available = useMemo(
		() => bank.filter((row) => !difficulty || row.difficulty === difficulty),
		[bank, difficulty],
	);
	const howMany = mode === "pick" ? picked.length : tags.length;
	const stock = useMemo(() => bankStock(bank), [bank]);
	const previewNames = Array.from(
		{ length: Math.min(howMany, 4) },
		(_, i) => `${prefixFor(match)}${Number(nameStart) + i}`,
	);

	const submit = async () => {
		const at = withZeroSeconds(startsAt);
		const startsAtSec = at ? Math.floor(at.getTime() / 1000) : NaN;
		if (!selectedMatches.length) return setError(tr({ id: "questions.selectMatchFirst" }));
		if (!Number.isFinite(startsAtSec)) return setError("invalid start time");
		// The boards for each selected match, decided up front: "pick" = the
		// picked boards everywhere; "auto" = the difficulty sequence, the same
		// boards for every match, or fresh boards per match when not shared.
		const plan = [];
		const label = (d) => (d ? difficultyLabel(tr, d) : tr({ id: "bank.anyDifficulty" }));
		if (mode === "pick") {
			for (const m of selectedMatches) plan.push(picked.map((row) => row.id));
		} else {
			const taken = new Set();
			for (const [k, m] of selectedMatches.entries()) {
				if (sameBoards && k > 0) {
					plan.push(plan[0]);
					continue;
				}
				const seq = pickSequence(bank.filter((row) => !taken.has(row.id)), tags);
				if (seq.missing.length) {
					return setError(
						tr(
							{ id: "bank.sequenceMissing" },
							{
								match: m.name,
								list: seq.missing.map((x) => `${x.index + 1}. ${label(x.difficulty)}`).join(", "),
							},
						),
					);
				}
				seq.ids.forEach((id) => taken.add(id));
				plan.push(seq.ids);
			}
		}
		setBusy(true);
		setError(null);
		const common = {
			name_start: Number(nameStart),
			// When the first question's agent-kind window opens; the server
			// puts Day 1 one window later (POST /question/from-bank `opensAt`).
			opensAt: startsAtSec,
			gap_seconds: Number(gap) || 0,
			...(selection === "" ? {} : { selection_seconds: Number(selection) }),
			...(weight === "" ? {} : { weight: Number(weight) }),
		};
		const per = []; // [{match, out} | {match, error}]
		for (const [k, m] of selectedMatches.entries()) {
			try {
				const out = await apiQuestionsFromBank({
					match_id: m.id,
					bank_ids: plan[k],
					name_prefix: prefixFor(m),
					...common,
				});
				per.push({ match: m, out });
			} catch (e) {
				per.push({ match: m, error: getError(e) });
			}
		}
		const created = per.reduce((n, x) => n + (x.out?.created_count || 0), 0);
		setResult({ per, created_count: created });
		if (per.some((x) => x.error)) setError(per.filter((x) => x.error).map((x) => `${x.match.name}: ${x.error}`).join(" · "));
		if (created) {
			showMessage(tr({ id: "bank.questionsCreated" }, { n: created }), "success", 4000);
			onDone?.();
		}
		setBusy(false);
	};

	return (
		<mui.Dialog open={open} onClose={busy ? undefined : close} maxWidth="md" fullWidth>
			<mui.DialogTitle>{tr({ id: "bank.fromBankTitle" })}</mui.DialogTitle>
			<mui.DialogContent>
				<mui.Stack spacing={2} sx={{ pt: 1 }}>
					<mui.Stack direction="row" spacing={1} alignItems="flex-start">
						<mui.Autocomplete
							multiple
							fullWidth
							disableCloseOnSelect
							options={matches}
							value={selectedMatches}
							getOptionLabel={(option) => option.name}
							isOptionEqualToValue={(option, value) => option.id === value.id}
							onChange={(e, v) => setMatchIds(v.map((m) => m.id))}
							renderOption={(props, option, { selected }) => {
								const { key, ...rest } = props;
								return (
									<li key={key} {...rest}>
										<mui.Checkbox size="small" checked={selected} sx={{ mr: 1 }} />
										{option.name}
										<mui.Typography variant="caption" color="text.secondary" sx={{ ml: 1 }}>
											{tr({ id: "questions.teamsInMatch" })}: {option.teams?.length ?? "?"}
											{option.pool ? ` · ${tr({ id: "standings.group" }, { g: option.pool })}` : ""}
										</mui.Typography>
									</li>
								);
							}}
							renderInput={(params) => (
								<mui.TextField
									{...params}
									size="small"
									label={tr({ id: "bank.matches" }, { n: selectedMatches.length })}
								/>
							)}
						/>
						<mui.Button
							size="small"
							sx={{ whiteSpace: "nowrap", mt: 0.5 }}
							disabled={!matches.length}
							onClick={() =>
								setMatchIds(selectedMatches.length === matches.length ? [] : matches.map((m) => m.id))
							}>
							{selectedMatches.length === matches.length && matches.length
								? tr({ id: "deselectAll" })
								: tr({ id: "selectAll" }, { count: matches.length })}
						</mui.Button>
					</mui.Stack>
					{selectedMatches.some((m) => !m.teams?.length) && (
						<mui.Typography variant="caption" color="error">
							{tr({ id: "bank.matchNoTeams" }, {
								names: selectedMatches.filter((m) => !m.teams?.length).map((m) => m.name).join(", "),
							})}
						</mui.Typography>
					)}
					{selectedMatches.length > 1 && (
						<mui.FormControlLabel
							control={<mui.Switch checked={sameBoards} onChange={(e) => setSameBoards(e.target.checked)} />}
							label={tr({ id: "bank.sameBoards" })}
						/>
					)}

					<mui.ToggleButtonGroup
						exclusive
						size="small"
						value={mode}
						onChange={(e, v) => v && setMode(v)}>
						<mui.ToggleButton value="auto">{tr({ id: "bank.modeAuto" })}</mui.ToggleButton>
						<mui.ToggleButton value="pick">{tr({ id: "bank.modePick" })}</mui.ToggleButton>
					</mui.ToggleButtonGroup>

					{mode === "auto" ? (
						<SequenceEditor tags={tags} onChange={updateTags} stock={stock} />
					) : (
					<mui.Stack direction="row" spacing={2} alignItems="flex-start">
						<mui.Box sx={{ width: 220 }}>
							<DifficultySelect value={difficulty} onChange={setDifficulty} allowAny options={BANK_TAGS} />
						</mui.Box>
						{(
							<mui.Autocomplete
								multiple
								fullWidth
								options={available}
								value={picked}
								disableCloseOnSelect
								getOptionLabel={(row) => bankLabel(row, tr)}
								isOptionEqualToValue={(a, b) => a.id === b.id}
								onChange={(e, v) => setPicked(v)}
								renderInput={(params) => (
									<mui.TextField
										{...params}
										size="small"
										label={tr({ id: "bank.pickBoards" })}
										helperText={tr({ id: "bank.pickHint" })}
									/>
								)}
							/>
						)}
					</mui.Stack>
					)}

					<mui.Stack direction="row" spacing={2}>
						<mui.TextField
							size="small"
							label={tr({ id: "bank.namePrefix" })}
							value={namePrefix}
							onChange={(e) => setNamePrefix(e.target.value)}
							placeholder="1.{pool}."
							helperText={
								previewNames.length
									? `${previewNames.join(", ")}${howMany > 4 ? ", ..." : ""} · ${tr({ id: "bank.poolToken" })}`
									: `${tr({ id: "bank.namePrefixHint" })} · ${tr({ id: "bank.poolToken" })}`
							}
							sx={{ flex: 1 }}
						/>
						<mui.TextField
							size="small"
							type="number"
							label={tr({ id: "bank.nameStart" })}
							value={nameStart}
							onChange={(e) => setNameStart(e.target.value)}
							sx={{ width: 120 }}
						/>
					</mui.Stack>

					<mui.Stack direction="row" spacing={2} alignItems="flex-start">
						<DateTimePicker
							label={tr({ id: "bank.firstStart" })}
							value={startsAt}
							onChange={(v) => setStartsAt(withZeroSeconds(v))}
							slotProps={{ textField: { size: "small", sx: { flex: 1 } } }}
						/>
						<mui.TextField
							size="small"
							type="number"
							label={tr({ id: "bank.gapSeconds" })}
							value={gap}
							onChange={(e) => setGap(e.target.value)}
							inputProps={{ min: 0 }}
							sx={{ width: 150 }}
						/>
						<mui.TextField
							size="small"
							type="number"
							label={tr({ id: "questions.selectionSeconds" })}
							value={selection}
							onChange={(e) => setSelection(e.target.value)}
							inputProps={{ min: 0 }}
							helperText={tr({ id: "bank.selectionBlank" })}
							sx={{ width: 170 }}
						/>
						<mui.TextField
							size="small"
							type="number"
							label={tr({ id: "bank.weight" })}
							value={weight}
							onChange={(e) => setWeight(e.target.value)}
							inputProps={{ step: 0.05 }}
							sx={{ width: 110 }}
						/>
					</mui.Stack>
					<mui.Typography variant="caption" color="text.secondary">
						{tr({ id: "bank.scheduleHint" })}
					</mui.Typography>

					{busy && <mui.LinearProgress />}
					{error && <mui.Alert severity="error">{error}</mui.Alert>}
					{result?.per?.some((x) => x.out) && (
						<mui.Alert severity="success">
							{tr({ id: "bank.questionsCreated" }, { n: result.created_count })}
							{result.per
								.filter((x) => x.out)
								.map((x) => (
									<div key={x.match.id}>
										<strong>{x.match.name}</strong>:{" "}
										{(x.out.schedule || [])
											.map(
												(row) =>
													`${row.name} (#${row.bank_id}, ${new Date((row.opensAt ?? row.startsAt) * 1000).toLocaleTimeString()})`,
											)
											.join(" · ")}
									</div>
								))}
						</mui.Alert>
					)}
				</mui.Stack>
			</mui.DialogContent>
			<mui.DialogActions>
				<mui.Button onClick={close} disabled={busy}>
					{tr({ id: "Close" })}
				</mui.Button>
				<mui.Button
					variant="contained"
					onClick={submit}
					disabled={busy || !selectedMatches.length || howMany < 1 || !!result}>
					{tr({ id: "bank.createQuestions" }, { n: howMany * Math.max(1, selectedMatches.length) })}
				</mui.Button>
			</mui.DialogActions>
		</mui.Dialog>
	);
};

/* ------------------------------------------------------------------------- */

/**
 * The create-question dialog's "From bank" tab: pick a stored board (or the
 * oldest unused one of a difficulty) and hand it to `onApply(item, selection)`,
 * which turns it into the question's raw_questions exactly like a freshly
 * generated board. `selection` is the agent-kind window to use, or null for
 * the board's own.
 *
 * The start-time picker belongs to the dialog (shared with the Generate tab)
 * and is passed in as `startPicker`.
 */
export const BankTab = ({ open, onApply, startPicker, appliedId }) => {
	const { formatMessage: tr } = useIntl();
	const [bank, setBank] = useState([]);
	const [difficulty, setDifficulty] = useState("");
	const [selected, setSelected] = useState(null);
	const [selection, setSelection] = useState("");
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		if (!open) return;
		setSelected(null);
		apiBankList().then(setBank);
	}, [open]);

	// Unused first, then oldest first -- the order POST /question/from-bank
	// consumes the bank in.
	const options = useMemo(
		() =>
			bank
				.filter((row) => !difficulty || row.difficulty === difficulty)
				.sort(
					(a, b) =>
						(a.used_count || 0) - (b.used_count || 0) ||
						String(a.createdAt).localeCompare(String(b.createdAt)) ||
						a.id - b.id,
				),
		[bank, difficulty],
	);

	const apply = async (row) => {
		if (!row) return;
		setBusy(true);
		try {
			const item = await apiBankItem(row.id);
			await onApply(item, selection === "" ? null : Number(selection));
		} catch (e) {
			showMessage(getError(e), "error", 6000);
		} finally {
			setBusy(false);
		}
	};

	return (
		<mui.Stack spacing={2}>
			{!bank.length && <mui.Alert severity="warning">{tr({ id: "bank.empty" })}</mui.Alert>}
			<mui.Stack direction="row" spacing={2} alignItems="center">
				<mui.Box sx={{ width: 200 }}>
					<DifficultySelect value={difficulty} onChange={setDifficulty} allowAny options={BANK_TAGS} />
				</mui.Box>
				<mui.Autocomplete
					sx={{ flex: 1 }}
					options={options}
					value={selected}
					getOptionLabel={(row) => bankLabel(row, tr)}
					isOptionEqualToValue={(a, b) => a.id === b.id}
					onChange={(e, v) => setSelected(v)}
					renderInput={(params) => (
						<mui.TextField {...params} size="small" label={tr({ id: "bank.pickBoard" })} />
					)}
				/>
				<mui.Button
					variant="outlined"
					disabled={busy || !options.length}
					onClick={() => {
						const first = options[0];
						setSelected(first);
						apply(first);
					}}>
					{tr({ id: "bank.oldestUnused" })}
				</mui.Button>
			</mui.Stack>
			<mui.Stack direction="row" spacing={2} alignItems="flex-start">
				{startPicker}
				<mui.TextField
					size="small"
					type="number"
					label={tr({ id: "questions.selectionSeconds" })}
					value={selection}
					onChange={(e) => setSelection(e.target.value)}
					inputProps={{ min: 0 }}
					helperText={tr({ id: "bank.selectionBlank" })}
					sx={{ width: 200 }}
				/>
				<mui.Button
					variant="contained"
					disabled={busy || !selected}
					onClick={() => apply(selected)}
					startIcon={busy ? <mui.CircularProgress size={16} color="inherit" /> : null}>
					{tr({ id: "bank.useBoard" })}
				</mui.Button>
			</mui.Stack>
			{appliedId && (
				<mui.Typography variant="caption" color="text.secondary">
					{tr({ id: "bank.appliedBoard" }, { id: appliedId })}
				</mui.Typography>
			)}
		</mui.Stack>
	);
};
