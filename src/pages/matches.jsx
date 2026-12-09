import DeleteIcon from "@mui/icons-material/Delete";
import EditIcon from "@mui/icons-material/Edit";
import GroupsIcon from "@mui/icons-material/Groups";
import ToggleOffIcon from "@mui/icons-material/ToggleOff";
import ToggleOnIcon from "@mui/icons-material/ToggleOn";
import VisibilityIcon from "@mui/icons-material/Visibility";
import * as mui from "@mui/material";
import { useParams, useSearch } from "@tanstack/react-router";
import { useContext, useState } from "react";
import { useIntl } from "react-intl";
import { useApi, useFetchData } from "../api";
import { api, showMessage } from "../api/commons";
import { apiBulkAddTeams, apiBulkRemoveTeams } from "../api/match";
import { SERVICE_API } from "../config/env";
import DataTable from "../components/DataTable/data-table";
import PageToolbar from "../components/page-toolbar";
import Context from "../context";
import { ManageTeamMatchDialog, MatchDialog } from "../dialogs/match";
import { formatDateTime } from "../utils/commons";
import { TimeIs } from "../components/time-is";
import { isStaff, isSuperAdmin } from "../utils/roles";
import { sharedGroupId } from "../utils/match-group";

// Generate diverse color based on team id
const getTeamColor = (id) => {
	const colors = [
		"#1976d2", // blue
		"#d32f2f", // red
		"#388e3c", // green
		"#f57c00", // orange
		"#7b1fa2", // purple
		"#0097a7", // cyan
		"#c2185b", // pink
		"#5d4037", // brown
		"#455a64", // blue grey
		"#00897b", // teal
		"#6a1b9a", // deep purple
		"#303f9f", // indigo
	];
	return colors[id % colors.length];
};

// Teams Cell Component with Popover.
// Defined at module level: as an inner function of <Matches> it was a NEW
// component type on every render, so React threw away the popover's state
// (and its DOM) each time the table re-rendered.
const TeamsCell = ({ teams }) => {
	const { formatMessage: tr } = useIntl();
	const [anchorEl, setAnchorEl] = useState(null);

	if (!teams || teams.length === 0) {
		return (
			<mui.Typography
				variant="caption"
				sx={{
					color: "error.main",
					fontWeight: "bold",
				}}>
				{tr({ id: "match.noTeams" })}
			</mui.Typography>
		);
	}

	const handlePopoverOpen = (event) => {
		setAnchorEl(event.currentTarget);
	};

	const handlePopoverClose = () => {
		setAnchorEl(null);
	};

	const open = Boolean(anchorEl);

	return (
		<>
			<mui.Stack
				direction="row"
				alignItems="center"
				spacing={0.5}
				sx={{ cursor: "pointer" }}
				onMouseEnter={handlePopoverOpen}
				onMouseLeave={handlePopoverClose}>
				<VisibilityIcon fontSize="small" color="action" />
				<mui.Typography variant="body2" color="text.secondary">
					{tr({ id: "match.teamCount" }, { count: teams.length })}
				</mui.Typography>
			</mui.Stack>
			<mui.Popover
				sx={{
					pointerEvents: "none",
				}}
				open={open}
				anchorEl={anchorEl}
				anchorOrigin={{
					vertical: "bottom",
					horizontal: "left",
				}}
				transformOrigin={{
					vertical: "top",
					horizontal: "left",
				}}
				onClose={handlePopoverClose}
				disableRestoreFocus>
				<mui.Box sx={{ p: 2, maxWidth: 400 }}>
					<mui.Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
						{teams.map((team) => (
							<mui.Chip
								key={team.id}
								label={team.name}
								size="small"
								sx={{
									backgroundColor: getTeamColor(team.id),
									color: "#fff",
									mb: 0.5,
								}}
							/>
						))}
					</mui.Stack>
				</mui.Box>
			</mui.Popover>
		</>
	);
};

const Matches = () => {
	const routeParams = useParams({ strict: false });
	const searchParams = useSearch({ strict: false });
	const roundId =
		routeParams.roundId || searchParams.roundId || searchParams.round_id;
	const { formatMessage: tr } = useIntl();
	const { team } = useContext(Context);
	// Superadmin or group manager may edit; the backend keeps a manager to its
	// own group's matches (the list it gets back is already just those).
	const isReadOnly = !isStaff(team);
	const [selectedMatchIds, setSelectedMatchIds] = useState([]);
	const [showTimeFilter, setShowTimeFilter] = useState(false);
	const [timeFrom, setTimeFrom] = useState("");
	const [timeTo, setTimeTo] = useState("");
	const [matchActiveStates, setMatchActiveStates] = useState({});
	const { useConfirmDelete, apiCreate, apiEdit } = useApi("/match", "Match");
	const apiDeleteMatch = useConfirmDelete();
	const buildParams = () => {
		const params = {
			eq_round_id: roundId,
		};
		if (timeFrom) {
			params["gte_start_time"] = timeFrom;
			params["gte_end_time"] = timeFrom;
		}
		if (timeTo) {
			params["lte_start_time"] = timeTo;
			params["lte_end_time"] = timeTo;
		}
		return params;
	};

	const {
		data: matches,
		refetch: originalRefetch,
		loading,
	} = useFetchData({
		path: "/match",
		name: "Match",
		config: {
			params: buildParams(),
		},
	});

	const refetch = async (...args) => {
		setMatchActiveStates({});
		return await originalRefetch(...args);
	};

	const filterOptions = [
		{
			key: "match_id",
			label: "ID",
			type: "text",
		},
		{
			key: "match_name",
			label: "Name",
			type: "text",
		},
		{
			key: "match_is_active",
			label: "Status",
			type: "boolean",
			options: [
				{
					label: "Active",
					value: 1,
				},
				{
					label: "Inactive",
					value: 0,
				},
			],
		},
	];

	const columns = [
		{
			field: "id",
			headerName: "ID",
			flex: 0.5,
		},
		{
			field: "name",
			headerName: tr({ id: "name" }),
			flex: 1.5,
			renderCell: ({ row }) => (
				<mui.Stack direction="row" spacing={0.5} alignItems="center">
					<span>{row.name}</span>
					{row.group && (
						<mui.Tooltip title={tr({ id: "group.matchOwnedBy" }, { name: row.group.name })}>
							<mui.Chip size="small" color="secondary" variant="outlined" label={row.group.name} />
						</mui.Tooltip>
					)}
					{row.is_practice && (
						<mui.Chip
							size="small"
							color={row.no_reset ? "warning" : "info"}
							variant="outlined"
							label={tr({
								id: row.no_reset
									? "match.mode.competitivePractice"
									: "match.practice",
							})}
						/>
					)}
				</mui.Stack>
			),
		},
		{
			field: "teams",
			headerName: tr({ id: "teams" }),
			filterable: false,
			sortable: false,
			flex: 1,
			renderCell: ({ row }) => <TeamsCell teams={row.teams} />,
		},
		{
			field: "description",
			headerName: tr({ id: "description" }),
			flex: 2,
		},
		{
			field: "start_time",
			headerName: tr({ id: "start-time" }),
			filterable: false,
			flex: 1.5,
			valueGetter: ({ value }) => {
				return formatDateTime(value);
			},
		},
		// {
		// 	field: "end_time",
		// 	headerName: tr({ id: "end-time" }),
		// 	filterable: false,
		// 	flex: 1.5,
		// 	valueGetter: ({ value }) => {
		// 		return formatDateTime(value);
		// 	},
		// },
		{
			field: "is_active",
			headerName: tr({ id: "active" }),
			filterable: false,
			flex: 2,
			renderCell: ({ row }) => {
				const isActive =
					matchActiveStates[row.id] !== undefined
						? matchActiveStates[row.id]
						: row.is_active;
				if (isReadOnly) {
					return isActive ? (
						<mui.Chip label={tr({ id: "competition.active" })} color="success" />
					) : (
						<mui.Chip label={tr({ id: "competition.inactive" })} />
					);
				}
				return (
					<mui.Stack direction="row" alignItems="center" spacing={0.5}>
						<mui.Switch
							checked={isActive}
							onChange={() => handleToggleActive(row.id, isActive)}
							color="success"
							size="medium"
						/>
						{!isActive && row.activate_at_sec && (
							<mui.Tooltip title={tr({ id: "match.activateAtHint" })}>
								<mui.Chip
									size="small"
									variant="outlined"
									color="info"
									label={tr(
										{ id: "match.opensAt" },
										{ at: new Date(Number(row.activate_at_sec) * 1000).toLocaleString([], { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" }) },
									)}
								/>
							</mui.Tooltip>
						)}
					</mui.Stack>
				);
			},
		},
		{
			field: "actions",
			headerName: tr({ id: "actions" }),
			filterable: false,
			sortable: false,
			width: 160,
			renderCell: ({ row }) => {
				if (isReadOnly) return null;
				return (
					<mui.Stack direction="row" spacing={0.5}>
						<mui.Tooltip title={tr({ id: "Edit" })}>
							<mui.IconButton
								size="small"
								color="primary"
								onClick={() => {
									setCurrentMatch({
										...row,
										teams: row?.teams || [],
									});
									setDialogName("MatchDialog");
								}}>
								<EditIcon fontSize="small" />
							</mui.IconButton>
						</mui.Tooltip>
						<mui.Tooltip title={tr({ id: "Manage Teams" })}>
							<mui.IconButton
								size="small"
								color="primary"
								onClick={() => {
									setCurrentMatch({
										...row,
										teams: row?.teams || [],
									});
									setDialogName("ManageTeamMatchDialog");
								}}>
								<GroupsIcon fontSize="small" />
							</mui.IconButton>
						</mui.Tooltip>
						<mui.Tooltip title={tr({ id: "Delete" })}>
							<mui.IconButton
								size="small"
								color="error"
								onClick={() => handleDeleteMatch(row.id)}>
								<DeleteIcon fontSize="small" />
							</mui.IconButton>
						</mui.Tooltip>
					</mui.Stack>
				);
			},
		},
	];
	const [dialogName, setDialogName] = useState("");
	const [currentMatch, setCurrentMatch] = useState({});
	const [confirmDialog, setConfirmDialog] = useState({
		open: false,
		title: "",
		message: "",
		onConfirm: null,
	});

	const openConfirmDialog = (title, message, onConfirm) => {
		setConfirmDialog({ open: true, title, message, onConfirm });
	};

	const closeConfirmDialog = () => {
		setConfirmDialog((prev) => ({ ...prev, open: false }));
	};

	const handleToggleActive = async (matchId, currentStatus) => {
		const newStatus = !currentStatus;

		// Check if trying to activate a match without teams
		if (newStatus) {
			const match = matches.find((m) => m.id === matchId);
			if (!match?.teams || match.teams.length === 0) {
				openConfirmDialog(
					tr({ id: "no-teams-assigned" }),
					tr({ id: "no-teams-assigned-message" }),
					async () => {
						await toggleMatchActive(matchId, currentStatus, newStatus);
						closeConfirmDialog();
					}
				);
				return;
			}
		}

		// If no warning needed, toggle directly
		await toggleMatchActive(matchId, currentStatus, newStatus);
	};

	const toggleMatchActive = async (matchId, currentStatus, newStatus) => {
		// Optimistic update
		setMatchActiveStates((prev) => ({
			...prev,
			[matchId]: newStatus,
		}));
		try {
			await api.put(`${SERVICE_API}/match/${matchId}`, {
				is_active: newStatus,
			});
		} catch (error) {
			console.error("Failed to toggle match status:", error);
			// Revert on error
			setMatchActiveStates((prev) => ({
				...prev,
				[matchId]: currentStatus,
			}));
		}
	};

	const handleDeleteMatch = async (matchId) => {
		const result = await apiDeleteMatch([matchId]);
		if (result.length) await refetch();
	};

	const handleBulkToggleActive = async (activate) => {
		const action = activate ? "activate" : "deactivate";

		// Check if trying to activate matches without teams
		if (activate) {
			const selectedMatches = matches.filter((m) =>
				selectedMatchIds.includes(m.id)
			);
			const matchesWithoutTeams = selectedMatches.filter(
				(m) => !m.teams || m.teams.length === 0
			);

			if (matchesWithoutTeams.length > 0) {
				const matchNames = matchesWithoutTeams.map((m) => m.name).join(", ");
				openConfirmDialog(
					tr({ id: "match.bulkNoTeamsTitle" }),
					tr(
						{ id: "match.bulkNoTeamsConfirm" },
						{ count: matchesWithoutTeams.length, matches: matchNames },
					),
					async () => {
						await performBulkToggle(activate);
						closeConfirmDialog();
					}
				);
				return;
			}
		}

		// If no warning needed, show normal confirmation
		openConfirmDialog(
			tr({ id: activate ? "match.activateTitle" : "match.deactivateTitle" }),
			tr(
				{ id: activate ? "match.activateConfirm" : "match.deactivateConfirm" },
				{ count: selectedMatchIds.length },
			),
			async () => {
				await performBulkToggle(activate);
				closeConfirmDialog();
			}
		);
	};

	const performBulkToggle = async (activate) => {
		const action = activate ? "activate" : "deactivate";

		// Optimistic update for all selected matches
		const updates = {};
		selectedMatchIds.forEach((id) => {
			updates[id] = activate;
		});
		setMatchActiveStates((prev) => ({ ...prev, ...updates }));

		try {
			await Promise.all(
				selectedMatchIds.map((id) =>
					api.put(`${SERVICE_API}/match/${id}`, {
						is_active: activate,
					})
				)
			);
		} catch (error) {
			console.error(`Failed to ${action} matches:`, error);
			// Revert on error
			await refetch();
			setMatchActiveStates({});
		}
	};

	const handleManageTeams = () => {
		// Get all unique teams from all selected matches
		const selectedMatches = matches.filter((m) =>
			selectedMatchIds.includes(m.id)
		);
		const allTeamsMap = new Map();
		selectedMatches.forEach((match) => {
			match.teams?.forEach((team) => {
				allTeamsMap.set(team.id, team);
			});
		});
		const allUniqueTeams = Array.from(allTeamsMap.values());

		// A group match only accepts that group's members (the backend rejects
		// outsiders for the WHOLE batch with a 400), so the bulk dialog has to
		// respect the scope too. Offering every account made the obvious
		// selection fail server-side with nothing added.
		const { mixed, groupId } = sharedGroupId(selectedMatches);
		if (mixed) {
			// Mixed ownership: there is no roster that is valid for all of them.
			showMessage(tr({ id: "match.bulkMixedGroups" }), "warning", 6000);
			return;
		}

		setCurrentMatch({
			id: "bulk",
			teams: allUniqueTeams,
			group_id: groupId,
		});
		setDialogName("BulkManageTeamMatchDialog");
	};

	const clickNew = () => {
		setCurrentMatch({
			name: "New Match",
			description: "",
			is_active: false,
			is_practice: false,
			no_reset: false,
			group_id: "",
			team_id: "",
		});
		setDialogName("MatchDialog");
	};
	const closeDialog = () => {
		setDialogName("");
	};
	const clickDelete = async () => {
		const result = await apiDeleteMatch(selectedMatchIds);
		if (result.length) await refetch();
	};

	const saveInstance = async () => {
		// Belt and braces: the Create button is disabled without a round, but a
		// stale dialog could still get here.
		if (!currentMatch.id && !roundId) {
			showMessage(tr({ id: "match.pickRoundFirst" }), "warning", 5000);
			return;
		}
		// Only send the editable columns -- not the whole row (which carries
		// nested `teams`/`round`/timestamps). The backend would ignore the
		// extras, but sending a stale `round_id` etc. is a needless risk.
		const fields = {
			name: currentMatch.name,
			description: currentMatch.description,
			start_time: currentMatch.start_time,
			is_active: currentMatch.is_active,
			// Scheduled opening; meaningless once active.
			activate_at_sec: currentMatch.is_active ? null : currentMatch.activate_at_sec ?? null,
		};
		let result;
		if (currentMatch.id) {
			// is_practice is create-time only (existing games were already built
			// shared-vs-per-team), so it's not sent on edit.
			result = await apiEdit(currentMatch.id, fields);
		} else {
			// Mode (is_practice / no_reset) is create-time only: the game service
			// builds the per-mode games at /game/init and can't switch afterwards.
			// group_id: a superadmin may hand the match to a group (its roster
			// is then limited to that group's members); the backend forces a
			// manager's own group regardless of what is sent.
			result = await apiCreate({
				...fields,
				is_practice: !!currentMatch.is_practice,
				no_reset: !!currentMatch.is_practice && !!currentMatch.no_reset,
				group_id: currentMatch.group_id || null,
				round_id: roundId,
			});
		}
		if (result) await refetch();
		setDialogName("");
	};
	const changeInstance = (changes) => {
		setCurrentMatch({ ...currentMatch, ...changes });
	};

	// api/match.js resolves to the server payload on success AND on a 502
	// partial (`{partial: true}`): the team-match rows ARE written then, only
	// the engine-side roster sync failed, so the table must be refetched either
	// way. It used to return false there and leave a stale roster on screen.
	const handleAction = async (teams, action) => {
		const matchIds = [currentMatch.id];
		const teamIds = teams.map((t) => t.id);

		let result;
		if (action === "add") {
			result = await apiBulkAddTeams(matchIds, teamIds);
		} else if (action === "delete") {
			result = await apiBulkRemoveTeams(matchIds, teamIds);
		} else return;

		if (result) await refetch();
		setDialogName("");
	};

	const handleBulkAction = async (teams, action) => {
		const teamIds = teams.map((t) => t.id);

		let result;
		if (action === "add") {
			result = await apiBulkAddTeams(selectedMatchIds, teamIds);
		} else if (action === "delete") {
			result = await apiBulkRemoveTeams(selectedMatchIds, teamIds);
		} else return;

		if (result) await refetch();
		setDialogName("");
	};

	const handleDeleteAllTeams = async () => {
		openConfirmDialog(
			tr({ id: "Delete All Teams" }),
			tr({ id: "match.deleteAllTeamsConfirm" }, { count: selectedMatchIds.length }),
			async () => {
				try {
					// Get all selected matches
					const selectedMatches = matches.filter((m) =>
						selectedMatchIds.includes(m.id)
					);

					// Get all unique team IDs from selected matches
					const allTeamIds = [
						...new Set(
							selectedMatches.flatMap((m) => m.teams?.map((t) => t.id) || [])
						),
					];

					if (allTeamIds.length === 0) {
						closeConfirmDialog();
						return;
					}

					const result = await apiBulkRemoveTeams(selectedMatchIds, allTeamIds);
					if (result) await refetch();
					setDialogName("");
				} catch (error) {
					console.error("Failed to delete all teams:", error);
				}
				closeConfirmDialog();
			}
		);
	};

	return (
		<>
			<PageToolbar
				title={tr({ id: "Matches" })}
				showNew={!isReadOnly}
				// A match belongs to a round, and this page can be reached from
				// the sidebar with no round in the URL -- creating one then
				// posted `round_id: undefined` and failed on the server. Keep
				// the button visible but disabled, with a tooltip that says what
				// to do, instead of offering a doomed form.
				newDisabled={!roundId}
				newTooltip={!roundId ? tr({ id: "match.pickRoundFirst" }) : ""}
        showTimeIs={true}
				showDelete={!isReadOnly && !!selectedMatchIds.length}
				handleNew={clickNew}
				handleDelete={clickDelete}
				customBtns={
					!isReadOnly && selectedMatchIds.length > 0
						? [
								{
									label: tr({ id: "Manage Teams" }),
									fn: handleManageTeams,
									color: "primary",
									icon: <GroupsIcon />,
								},
								{
									label: tr({ id: "Activate" }),
									fn: () => handleBulkToggleActive(true),
									color: "success",
									icon: <ToggleOnIcon />,
								},
								{
									label: tr({ id: "Deactivate" }),
									fn: () => handleBulkToggleActive(false),
									color: "warning",
									icon: <ToggleOffIcon />,
								},
						  ]
						: []
				}
			/>
			<mui.Paper
				component="main"
				sx={{ height: "calc(100vh - 64px - 48px)", pt: 0, pb: 4, px: 2 }}>
				<DataTable
					showTimeFilter={showTimeFilter}
					onToggleTimeFilter={() => setShowTimeFilter(!showTimeFilter)}
					timeFrom={timeFrom}
					timeTo={timeTo}
					onTimeFromChange={setTimeFrom}
					onTimeToChange={setTimeTo}
					onTimeFilterSearch={refetch}
					onTimeFilterClear={() => {
						setTimeFrom("");
						setTimeTo("");
					}}
					filterOptions={filterOptions}
					onFilter={async (params) => await refetch(params)}
					rows={matches}
					columns={columns}
					onSelectionModelChange={(ids) => {
						setSelectedMatchIds(ids);
					}}
					loading={loading}
					onRefresh={() => refetch()}
				/>
			</mui.Paper>
			{dialogName === "MatchDialog" && (
				<MatchDialog
					open={dialogName === "MatchDialog"}
					instance={currentMatch}
					close={closeDialog}
					save={saveInstance}
					handleChange={changeInstance}
					canPickGroup={isSuperAdmin(team)}
				/>
			)}
			{dialogName === "ManageTeamMatchDialog" && (
				<ManageTeamMatchDialog
					open={dialogName === "ManageTeamMatchDialog"}
					close={closeDialog}
					groupId={currentMatch.group_id ?? currentMatch.group?.id ?? null}
					teams={currentMatch.teams}
					handleAdd={(teams) => handleAction(teams, "add")}
					handleDelete={(teams) => handleAction(teams, "delete")}
				/>
			)}
			{dialogName === "BulkManageTeamMatchDialog" && (
				<ManageTeamMatchDialog
					open={dialogName === "BulkManageTeamMatchDialog"}
					close={closeDialog}
					// Every selected match shares this group (handleManageTeams
					// refuses a mixed selection), so the candidate list can be
					// narrowed exactly like the single-match dialog's.
					groupId={currentMatch.group_id ?? null}
					teams={currentMatch.teams}
					handleAdd={(teams) => handleBulkAction(teams, "add")}
					handleDelete={(teams) => handleBulkAction(teams, "delete")}
					isBulkMode={true}
					handleDeleteAll={handleDeleteAllTeams}
				/>
			)}
			<mui.Dialog open={confirmDialog.open} onClose={closeConfirmDialog}>
				<mui.DialogTitle>{confirmDialog.title}</mui.DialogTitle>
				<mui.DialogContent>
					<mui.Typography>{confirmDialog.message}</mui.Typography>
				</mui.DialogContent>
				<mui.DialogActions>
					<mui.Button onClick={closeConfirmDialog}>
						{tr({ id: "Cancel" })}
					</mui.Button>
					<mui.Button
						onClick={confirmDialog.onConfirm}
						color="error"
						variant="contained">
						{tr({ id: "Confirm" })}
					</mui.Button>
				</mui.DialogActions>
			</mui.Dialog>
		</>
	);
};

Matches.wName = "Matches";

export default Matches;
