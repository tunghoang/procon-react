import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
	Alert,
	Box,
	Button,
	Chip,
	Paper,
	Stack,
	Typography,
} from "@mui/material";
import FactCheckOutlinedIcon from "@mui/icons-material/FactCheckOutlined";
import ReplayIcon from "@mui/icons-material/Replay";
import TuneIcon from "@mui/icons-material/Tune";
import { useIntl } from "react-intl";
import { jwtDecode } from "jwt-decode";
import Context from "../../context";
import {
	getGameActions,
	getGameConfig,
	getGameDay,
	getGameError,
	getGameResult,
	getGameState,
	isEndpointMissing,
	selectAgentTypes,
	submitActions,
} from "../../api/gameService";
import { api, showMessage } from "../../api/commons";
import { formatCountdown } from "../../utils/commons";
import { submittedKindsOf } from "../../utils/agent-kinds";
import { initialConfigMemo, planConfigRefetch } from "../../utils/config-refetch";
import { SERVICE_API } from "../../config/env";
import { validatePlan } from "./game-handler";
import HexBoard from "./hex-board";
import AgentKindsPanel from "./agent-kinds-panel";
import PlanEditor from "./plan-editor";
import Standings from "./standings";
import AnswersDialog from "./answers-dialog";
import ReplayDialog from "./replay-dialog";
import GameConfigDialog from "./game-config-dialog";
import LoadingPage from "../loading-page";
import { isStaff } from "../../utils/roles";
import { serverOffsetMs } from "../../utils/server-clock";
import { useServerClock } from "../../utils/use-server-clock";

const POLL_MS = 3000;
// A finished match never changes again: keep a tab open on the final standings
// without spending the engine's per-token read budget every 3 s (that budget is
// shared with the teams still playing other questions).
const FINISHED_POLL_MS = 30000;

// Epoch seconds -> local clock time (matches the answers dialog's format).
const formatClock = (epochSeconds) =>
	epochSeconds ? new Date(epochSeconds * 1000).toLocaleTimeString() : "—";

const useCountdown = (endsAtEpoch) => {
	const [now, setNow] = useState(() => Date.now() / 1000);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now() / 1000), 1000);
		return () => clearInterval(timer);
	}, []);
	if (!endsAtEpoch) return null;
	// CEIL, not floor: with 29.94 s left (the poll's own latency alone eats the
	// first tick) flooring displays "29" for a 30 s window, so a configured
	// window never showed its own number. Ceil counts 30 -> 1 and reaches 0
	// exactly at the deadline.
	return Math.max(0, Math.ceil(endsAtEpoch - now));
};

/**
 * The clock, isolated in its own component on purpose: it re-renders every
 * second, and GamePlay draws the whole SVG board (up to 32x32 = 1024 hexes) plus
 * the plan editor. Keeping the tick's state here means the second hand no longer
 * re-renders the board.
 */
const CountdownChip = ({ endsAt, icon = "⏱", urgent = true }) => {
	const countdown = useCountdown(endsAt);
	if (countdown === null) return null;
	return (
		<Chip
			variant="outlined"
			color={urgent && countdown < 15 ? "error" : "default"}
			sx={{ "& .MuiChip-label": { fontVariantNumeric: "tabular-nums" } }}
			label={`${icon} ${formatCountdown(countdown)}`}
		/>
	);
};

/**
 * Before the agent-kind window opens there is nothing to show yet: one big
 * clock counting down to the opening (re-renders every second on its own,
 * like CountdownChip).
 */
const PreMatchCountdown = ({ opensAt, startsAt }) => {
	const { formatMessage: tr } = useIntl();
	const countdown = useCountdown(opensAt);
	return (
		<Paper variant="outlined" sx={{ p: { xs: 3, md: 5 }, textAlign: "center" }}>
			<Typography variant="overline" color="text.secondary" sx={{ letterSpacing: 2 }}>
				{tr({ id: "hexudon.pre.title" })}
			</Typography>
			<Typography
				variant="h2"
				sx={{ fontWeight: 700, fontVariantNumeric: "tabular-nums", my: 1 }}>
				{countdown === null ? "—" : formatCountdown(countdown)}
			</Typography>
			<Typography variant="body2" color="text.secondary">
				{tr(
					{ id: "hexudon.pre.hint" },
					{ opens: formatClock(opensAt), starts: formatClock(startsAt) },
				)}
			</Typography>
		</Paper>
	);
};

/**
 * The HEXUDON play screen for one game (= one team-manager question).
 *
 * Data sources (matching the real game-service contract):
 *  - static board config: the question's question_data (team-manager) — this
 *    is the /game/init body, available to admins and members alike;
 *  - team-only: GET /game/config (own agents) and GET /game/day (positions,
 *    fuel, traffics, day deadline);
 *  - both roles: GET /game/state — note the real service returns `teams` to
 *    everyone, so the admin/spectator switch comes from the JWT, never from
 *    the response shape.
 */
const GamePlay = ({ gameId, mapConfigOverride = null }) => {
	const { formatMessage: tr } = useIntl();
	const { team: contextTeam } = useContext(Context);

	const decodedTeam = useMemo(() => {
		if (contextTeam) return contextTeam;
		try {
			return jwtDecode(localStorage.getItem("token"));
		} catch {
			return null;
		}
	}, [contextTeam]);
	// Superadmin, or a group manager spectating its own group's game.
	const isAdmin = isStaff(decodedTeam);
	const ownTeamId = decodedTeam?.id !== undefined ? String(decodedTeam.id) : null;

	// Measures (and keeps fresh) this machine's offset from the server clock;
	// the re-render on a new measurement re-anchors the startsAt fallback below.
	useServerClock();
	const [questionConfig, setQuestionConfig] = useState(null); // parsed question_data
	const [matchId, setMatchId] = useState(null); // the question's match, for the roster
	// {teamId: name} from the match roster, so standings and the spectator list
	// show team NAMES instead of raw engine ids.
	const [teamNames, setTeamNames] = useState({});
	const [teamConfig, setTeamConfig] = useState(null); // GET /game/config (team only)
	const [state, setState] = useState(null);
	const [dayInfo, setDayInfo] = useState(null); // GET /game/day (team only)
	// Absolute day deadline, re-anchored from state.day_deadline_in each poll so
	// it is immune to client/server clock skew — used for BOTH roles.
	const [dayEndsAt, setDayEndsAt] = useState(null);
	// Same treatment for the agent-selection deadline (state.selection_deadline_in).
	const [selectionDeadlineAt, setSelectionDeadlineAt] = useState(null);
	// ...and for the instant the window OPENS (state.selection_opens_in), so the
	// screen counts down to the opening instead of pretending the window is
	// already running from the moment the question exists.
	const [selectionOpensAt, setSelectionOpensAt] = useState(null);
	const [result, setResult] = useState(null);
	const [loadError, setLoadError] = useState(null);
	// Team /game/config load failure — kept separate from loadError (which a
	// successful state poll clears) and retried, so a transient failure can't
	// strand the selection panel on a silent spinner.
	const [configError, setConfigError] = useState(null);
	const [plan, setPlan] = useState([]);
	const [planDay, setPlanDay] = useState(null);
	const [selectedAgent, setSelectedAgent] = useState(0);
	const [submitting, setSubmitting] = useState(false);
	const [submittedDay, setSubmittedDay] = useState(null);
	const [answersOpen, setAnswersOpen] = useState(false);
	const [replayOpen, setReplayOpen] = useState(false);
	const [configOpen, setConfigOpen] = useState(false);
	// The actions/replay endpoints are optional (not part of the checked-in
	// FastAPI): probe once and hide the buttons when they don't exist.
	const [historySupported, setHistorySupported] = useState(null);
	const historyProbed = useRef(false);

	// --- static config ------------------------------------------------------
	useEffect(() => {
		let cancelled = false;
		// When a board config is supplied (e.g. an admin viewing one team's
		// practice sub-game, whose id isn't a question id), use it directly and
		// skip the /question lookup.
		if (mapConfigOverride) {
			setQuestionConfig(mapConfigOverride);
			return undefined;
		}
		(async () => {
			try {
				// Single-object endpoint: api.get returns the body directly
				// (doGet's extra .data unwrap is for {count, data} lists only).
				const question = await api.get(`${SERVICE_API}/question/${gameId}`);
				if (cancelled) return;
				if (question?.question_data) {
					setQuestionConfig(JSON.parse(question.question_data));
				}
				// Keep the match id: its roster is the only place team NAMES
				// exist (the engine speaks ids only).
				if (question?.match_id) setMatchId(question.match_id);
			} catch (e) {
				if (!cancelled) setLoadError(e.response?.data?.message || e.message);
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [gameId, mapConfigOverride]);

	// Match roster -> team names. Same call the practice screen already makes
	// (pages/user/game.jsx); failure is tolerated because names are cosmetic --
	// the tables fall back to the engine's ids.
	useEffect(() => {
		if (!matchId) return undefined;
		let cancelled = false;
		(async () => {
			try {
				const match = await api.get(`${SERVICE_API}/match/${matchId}`);
				if (cancelled) return;
				const names = {};
				(match?.teams || []).forEach((entry) => {
					names[String(entry.id)] = entry.name;
				});
				setTeamNames(names);
			} catch {
				/* names are cosmetic: fall back to raw team ids */
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [matchId]);

	// Team-only /game/config (own agents). Admins never call it (it 403s).
	//
	// Re-fetched on EVERY state poll while it hasn't loaded (so a transient
	// failure never strands the selection panel) AND while the payload is still
	// the redacted `{board_withheld: true}` one. Fetching it once was the P0:
	// the config is served redacted during the lead-in, the board is published
	// when the pre-match window opens, and a screen that never asked again kept
	// the plan editor hidden and then dereferenced the missing `map` at Day 1 --
	// a blank page until the team pressed F5.
	//
	// The decision itself lives in utils/config-refetch.js (with a node test):
	// storing a config re-runs this effect, so "re-ask once per poll while
	// withheld" is easy to turn into a request-per-render loop.
	const configMemo = useRef(initialConfigMemo());
	useEffect(() => {
		const { fetch: shouldFetch, memo } = planConfigRefetch({
			isAdmin,
			gameId,
			teamConfig,
			state,
			memo: configMemo.current,
		});
		configMemo.current = memo;
		if (!shouldFetch) return undefined;
		let cancelled = false;
		getGameConfig(gameId)
			.then((cfg) => {
				if (!cancelled) {
					setTeamConfig(cfg);
					setConfigError(null);
				}
			})
			.catch((e) => {
				if (!cancelled) setConfigError(getGameError(e));
			});
		return () => {
			cancelled = true;
		};
	}, [gameId, isAdmin, teamConfig, state]);

	// --- polling --------------------------------------------------------------
	const refreshState = useCallback(async () => {
		try {
			// Anchor the relative deadlines on the instant the request was SENT,
			// not the instant the reply was parsed. The server measured "x seconds
			// left" somewhere between the two, so anchoring on send can only
			// under-state the remaining time, while anchoring on receive adds the
			// whole round trip and would show a team time the engine will not
			// honour. Under-stating is the safe direction for a submit deadline.
			const requestedAt = Date.now() / 1000;
			const next = await getGameState(gameId);
			setState(next);
			setLoadError(null);
			setDayEndsAt(
				next.day_deadline_in !== null && next.day_deadline_in !== undefined
					? requestedAt + next.day_deadline_in
					: null,
			);
			setSelectionDeadlineAt(
				next.selection_deadline_in !== null &&
					next.selection_deadline_in !== undefined
					? requestedAt + next.selection_deadline_in
					: null,
			);
			setSelectionOpensAt(
				next.selection_opens_in !== null &&
					next.selection_opens_in !== undefined
					? requestedAt + next.selection_opens_in
					: null,
			);
			if (!isAdmin && next.status !== "finished") {
				try {
					setDayInfo(await getGameDay(gameId));
				} catch {
					// tolerated: e.g. right around game creation/deletion
				}
			}
			if (next.status === "finished" || (isAdmin && next.status === "in_progress")) {
				setResult(await getGameResult(gameId));
			}
		} catch (e) {
			// A 429 from the server's per-team throttle is transient by
			// definition: keep the last known state and let the next poll pick
			// things up, rather than replacing the screen with an alarming error
			// (e.g. when a team has several tabs open on the same match).
			if (e.response?.status === 429) return;
			setLoadError(getGameError(e));
		}
	}, [gameId, isAdmin]);

	// Poll cadence: 3 s while anything can still change, 30 s once the match is
	// finished (state AND result are then frozen, so the fast poll bought
	// nothing and cost every other team's rate-limit budget).
	const pollMs = state?.status === "finished" ? FINISHED_POLL_MS : POLL_MS;
	useEffect(() => {
		refreshState();
		const timer = setInterval(refreshState, pollMs);
		return () => clearInterval(timer);
	}, [refreshState, pollMs]);

	// --- optional history endpoints (feature-detected) -------------------------
	useEffect(() => {
		if (historyProbed.current || !state) return;
		if (!(state.status === "finished" || state.day >= 1)) return;
		historyProbed.current = true;
		getGameActions(gameId)
			.then(() => setHistorySupported(true))
			.catch((e) => setHistorySupported(isEndpointMissing(e) ? false : true));
	}, [state, gameId]);

	const mapConfig = teamConfig || questionConfig;
	// The board (map, spots, steps, fuel) is published when the match opens, so
	// before that a team holds only the schedule: both the game service's
	// /game/config and the manager's question_data flag it `board_withheld`.
	// Admins always get the real thing.
	const boardWithheld =
		!isAdmin && (!!mapConfig?.board_withheld || !mapConfig?.map?.cells);
	const dayInformation = isAdmin ? null : dayInfo;
	const stepsToday = state?.steps_today;
	const totalDays =
		mapConfig?.daySteps?.length ?? questionConfig?.daySteps?.length ?? null;

	// Reset the plan whenever a new day opens: default every agent to an
	// all-day wait (always a valid, submittable baseline).
	useEffect(() => {
		if (!dayInformation || !stepsToday) return;
		if (!dayInformation.agents.length) return;
		if (planDay === state.day) return;
		setPlan(dayInformation.agents.map(() => [-stepsToday]));
		setPlanDay(state.day);
		setSelectedAgent(0);
	}, [dayInformation, stepsToday, planDay, state?.day]);

	const validation = useMemo(() => {
		if (!mapConfig || !dayInformation || !stepsToday) return null;
		if (!dayInformation.agents.length) return null;
		return validatePlan(mapConfig, dayInformation, plan, stepsToday);
	}, [mapConfig, dayInformation, plan, stepsToday]);

	const paths = useMemo(() => {
		if (!validation) return {};
		const result_ = {};
		validation.agents.forEach((agentResult, index) => {
			if (agentResult?.path) result_[index] = agentResult.path;
		});
		return result_;
	}, [validation]);

	// Countdown target: selection window end while selecting; the day
	// deadline while playing (teams read it from /game/day, admins derive it
	// from state.day_deadline_in).
	//
	// The selection deadline comes from the ENGINE (state.selection_deadline_in,
	// re-anchored per poll like dayEndsAt) so it always matches the window the
	// engine actually enforces; the fallback below uses the config's own
	// startsAt.
	//
	// `configuredSelectionSeconds` is only the window's LENGTH, used to say when
	// the board goes out (startsAt - N). It stays null when the stored init body
	// omits agent_selection_time_limit rather than inventing a 60 s default,
	// which used to be displayed as if it were configured.
	const configuredSelectionSeconds =
		mapConfig?.agent_selection_time_limit ??
		questionConfig?.agent_selection_time_limit ??
		null;
	// The window is [startsAt - N, startsAt): it CLOSES at startsAt, which is
	// when Day 1 opens. The old fallback added the limit instead of subtracting
	// it, so a service that didn't send selection_deadline_in showed a window
	// running N seconds past the moment the engine had already closed it.
	// startsAt is SERVER epoch seconds; the countdown runs on this machine's
	// clock, so shift it by the measured offset (utils/server-clock.js).
	const configStartsAt = questionConfig?.startsAt ?? mapConfig?.startsAt ?? null;
	const selectionEndsAt =
		selectionDeadlineAt ??
		(configStartsAt !== null ? configStartsAt - serverOffsetMs() / 1000 : null);
	// Read per poll, not per second: a 1 s tick in GamePlay would re-render the
	// whole board (CountdownChip is a separate component for exactly that
	// reason). Worst case the picker unlocks one poll late; the engine is the
	// authority either way. Practice games send null here and stay open.
	const selectionNotOpenYet = (state?.selection_opens_in ?? 0) > 0;
	// day_deadline_in (re-anchored to the client clock each poll) is returned to
	// both roles, so the day countdown uses it regardless of role — immune to
	// client/server clock skew, unlike the absolute /game/day endsAt.
	//
	// While selecting: count down to the window's OPENING if it has not opened
	// (nothing can be chosen before that), otherwise to its close.
	const countdownTarget =
		state?.status === "selecting_agents"
			? selectionNotOpenYet
				? selectionOpensAt
				: selectionEndsAt
			: dayEndsAt;
	// Practice games are self-paced (no wall-clock deadline) -- no countdown.
	const isPractice = !!questionConfig?.is_practice;
	const countdownEndsAt =
		state?.status === "finished" || isPractice ? null : countdownTarget;

	const handleKinds = async (types) => {
		setSubmitting(true);
		try {
			await selectAgentTypes(gameId, types);
			showMessage(tr({ id: "hexudon.kinds.saved" }), "success");
			// Refresh immediately so the board + agent info reflect the just-made
			// selection instead of waiting up to POLL_MS for the next poll.
			await refreshState();
		} catch (e) {
			showMessage(getGameError(e), "error", 4000);
		} finally {
			setSubmitting(false);
		}
	};

	const handleSubmitPlan = async (payload) => {
		setSubmitting(true);
		try {
			await submitActions(gameId, state.day, payload);
			setSubmittedDay(state.day);
			showMessage(tr({ id: "hexudon.plan.accepted" }), "success");
			// Pull fresh state right away (agent fuel/positions, day, standings)
			// rather than leaving the UI stale until the next poll tick.
			await refreshState();
		} catch (e) {
			showMessage(getGameError(e), "error", 5000);
		} finally {
			setSubmitting(false);
		}
	};

	if (loadError && !state) {
		return <Alert severity="error">{loadError}</Alert>;
	}
	if (!mapConfig || !state) return <LoadingPage />;

	const showHistoryButtons =
		historySupported === true && (state.status === "finished" || state.day >= 1);

	// Own team's live state (the service returns every team, but submit_count /
	// last_submitted_at are attached only for the caller's own team).
	const ownTeamState = ownTeamId ? state.teams?.[ownTeamId] : null;

	const statusChip = (
		<Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
			<Chip
				label={tr({ id: `hexudon.status.${state.status}` })}
				color={state.status === "in_progress" ? "primary" : state.status === "finished" ? "success" : "default"}
			/>
			{state.status === "in_progress" && totalDays ? (
				<Chip
					variant="outlined"
					label={`${tr({ id: "hexudon.day" })} ${state.day + 1}/${totalDays}`}
				/>
			) : null}
			{stepsToday ? (
				<Chip variant="outlined" label={`${tr({ id: "hexudon.steps" })}: ${stepsToday}`} />
			) : null}
			{/* Own team's submission cadence for the current day: how many times
			    it has (re)submitted and when it last did. */}
			{!isAdmin && state.status === "in_progress" && ownTeamId && ownTeamState ? (
				<Chip
					variant="outlined"
					label={`${tr({ id: "hexudon.submit.count" })}: ${ownTeamState.submit_count ?? 0}${
						ownTeamState.last_submitted_at
							? ` · ${tr({ id: "hexudon.submit.last" })}: ${formatClock(ownTeamState.last_submitted_at)}`
							: ""
					}`}
				/>
			) : null}
			{/* A locked clock while the agent-kind window has not opened: it counts
			    down to the OPENING, so nobody reads it as "you may choose now". */}
			{state.status !== "finished" && (
				<CountdownChip
					endsAt={countdownEndsAt}
					icon={selectionNotOpenYet ? "🔒" : "⏱"}
					urgent={!selectionNotOpenYet}
				/>
			)}
			<Box sx={{ flex: 1 }} />
			{/* The config dialog reads /game/board, which a team may only open
			    once the match starts -- don't offer a button that 409s. */}
			{!boardWithheld && (
				<Button
					size="small"
					variant="outlined"
					startIcon={<TuneIcon />}
					onClick={() => setConfigOpen(true)}
				>
					{tr({ id: "hexudon.config.button" })}
				</Button>
			)}
			{showHistoryButtons && (
				<Button
					size="small"
					variant="outlined"
					startIcon={<ReplayIcon />}
					onClick={() => setReplayOpen(true)}
				>
					{tr({ id: "hexudon.replay.button" })}
				</Button>
			)}
			{showHistoryButtons && (
				<Button
					size="small"
					variant="outlined"
					startIcon={<FactCheckOutlinedIcon />}
					onClick={() => setAnswersOpen(true)}
				>
					{tr({ id: "hexudon.answers.button" })}
				</Button>
			)}
		</Stack>
	);

	// Not started yet (the agent-kind window has not opened): only the
	// countdown, for every role -- no status chip, no picker, no board.
	if (!isPractice && state.status === "selecting_agents" && selectionNotOpenYet) {
		const startsAtLocal =
			questionConfig?.startsAt != null
				? questionConfig.startsAt - serverOffsetMs() / 1000
				: selectionEndsAt;
		return (
			<Stack spacing={2}>
				{loadError && <Alert severity="warning">{loadError}</Alert>}
				<PreMatchCountdown opensAt={selectionOpensAt} startsAt={startsAtLocal} />
			</Stack>
		);
	}

	return (
		<Stack spacing={2}>
			{statusChip}
			{loadError && <Alert severity="warning">{loadError}</Alert>}
			{configError && <Alert severity="warning">{configError}</Alert>}

			{/* Phase panel on top, the (zoomable) board below it, full width. */}
			<Paper variant="outlined" sx={{ p: 2 }}>
				{state.status === "selecting_agents" && !isAdmin && (
					<Stack spacing={2}>
						{/* The pre-match window opens one window before startsAt (locked
						    before that, with the clock above counting down to it) and
						    closes when Day 1 opens at startsAt. */}
						{teamConfig ? (
							<AgentKindsPanel
								mapConfig={teamConfig}
								onSubmit={handleKinds}
								submitting={submitting}
								opensIn={state.selection_opens_in ?? 0}
								// Start from what the engine already holds for this
								// team, not from all-patrol: selection can be
								// re-sent until the window closes. /game/state
								// spells the kinds "patrol"/"refuel", so the
								// conversion goes through utils/agent-kinds.js.
								submittedKinds={submittedKindsOf(ownTeamState)}
							/>
						) : (
							<LoadingPage />
						)}
					</Stack>
				)}

				{/* Missed the agent-kind window -> the engine defaulted the team to
				    all-patrol. It plays on, so this is a note above the plan
				    editor, not a wall. */}
				{state.status !== "selecting_agents" && !isAdmin && ownTeamState?.missed_selection && (
					<Alert severity="warning" sx={{ mb: 2 }}>
						{tr({ id: "hexudon.kinds.missed" })}
					</Alert>
				)}

				{/* The board is published when the pre-match window opens, but a
				    team can be sitting on the redacted config for one more poll
				    when Day 1 starts. Say so instead of mounting an editor that
				    has no map to validate against. */}
				{state.status === "in_progress" && !isAdmin && boardWithheld && (
					<Alert severity="info">{tr({ id: "hexudon.boardLoading" })}</Alert>
				)}

				{state.status === "in_progress" && !isAdmin && !boardWithheld && dayInformation && (
					dayInformation.agents.length ? (
						<PlanEditor
							mapConfig={mapConfig}
							dayInformation={dayInformation}
							requiredSteps={stepsToday}
							plan={plan}
							onPlanChange={setPlan}
							selectedAgent={selectedAgent}
							onSelectAgent={setSelectedAgent}
							onSubmit={handleSubmitPlan}
							submitting={submitting}
							submitted={submittedDay === state.day}
						/>
					) : (
						<Alert severity="info">{tr({ id: "hexudon.waitingStart" })}</Alert>
					)
				)}

				{isAdmin && state.status !== "finished" && (
					<Stack spacing={1}>
						<Typography variant="subtitle1">
							{tr({ id: "hexudon.admin.spectator" })}
						</Typography>
						{Object.entries(state.teams || {}).map(([teamId, teamState]) => (
							<Box key={teamId}>
								<Typography variant="body2">
									{/* Name from the match roster; the engine only knows
									    ids, and "Team 37" means nothing on a projector. */}
									<b>
										{tr({ id: "hexudon.standings.team" })}{" "}
										{teamNames[String(teamId)] || teamId}
									</b>
									{" — "}
									{tr({ id: "hexudon.standings.distinct" })}:{" "}
									{(teamState.distinct_types || []).length},{" "}
									{tr({ id: "hexudon.standings.servings" })}: {teamState.total_servings}
									{state.status === "in_progress" &&
										` — ${tr({ id: "hexudon.submit.count" })}: ${teamState.submit_count ?? 0}${
											teamState.last_submitted_at
												? ` (${tr({ id: "hexudon.submit.last" })}: ${formatClock(teamState.last_submitted_at)})`
												: ""
										}`}
									{state.status === "selecting_agents" &&
										` — ${tr({ id: teamState.types_selected ? "hexudon.kinds.selected" : "hexudon.kinds.waiting" })}`}
									{/* Missed the window -> playing with kinds it did not
									    choose; the admin needs to see that. */}
									{teamState.missed_selection &&
										` — ${tr({ id: "hexudon.kinds.missedShort" })}`}
								</Typography>
							</Box>
						))}
						{state.status === "in_progress" && result && (
							<>
								<Typography variant="subtitle2" sx={{ pt: 1 }}>
									{tr({ id: "hexudon.standings.live" })}
								</Typography>
								<Standings result={result} ownTeamId={null} teamNames={teamNames} />
							</>
						)}
					</Stack>
				)}

				{state.status === "finished" && (
					<Standings result={result} ownTeamId={ownTeamId} teamNames={teamNames} />
				)}
			</Paper>

			<Paper variant="outlined" sx={{ p: 1.5 }}>
				{boardWithheld ? (
					// Nothing to draw yet: the board is published when the match
					// opens, so say when that is instead of showing an empty frame.
					<Alert severity="info">
						{tr(
							{ id: "hexudon.boardWithheld" },
							{
								// startsAt is Day 1; the board goes out one pre-match
								// window earlier, which is the instant to show.
								time: questionConfig?.startsAt
									? formatClock(
											questionConfig.startsAt -
												(configuredSelectionSeconds ?? 0),
										)
									: "—",
							},
						)}
					</Alert>
				) : (
					<HexBoard
						mapConfig={mapConfig}
						dayInformation={dayInformation}
						adminTeams={isAdmin ? state.teams : null}
						roadByCell={isAdmin ? state.road_condition : null}
						paths={state.status === "in_progress" && !isAdmin ? paths : {}}
						selectedAgent={selectedAgent}
						radius={16}
					/>
				)}
			</Paper>

			<AnswersDialog
				gameId={gameId}
				open={answersOpen}
				onClose={() => setAnswersOpen(false)}
				ownTeamId={ownTeamId}
			/>
			<ReplayDialog
				gameId={gameId}
				mapConfig={mapConfig}
				open={replayOpen}
				onClose={() => setReplayOpen(false)}
				ownTeamId={ownTeamId}
				// Real (competitive) match: a competing team must never see any
				// opponent's trace. Admins/spectators keep the full multi-team view.
				ownTeamOnly={!isPractice && !isAdmin}
			/>
			<GameConfigDialog gameId={gameId} open={configOpen} onClose={() => setConfigOpen(false)} />
		</Stack>
	);
};

export default GamePlay;
