import {
	Dialog,
	DialogTitle,
	DialogContent,
	TextField,
	DialogActions,
	Button,
	Stack,
	Switch,
	FormControlLabel,
	Autocomplete,
	Checkbox,
	Box,
	Typography,
	Divider,
	MenuItem,
} from "@mui/material";
import makeStyles from "@mui/styles/makeStyles";
import { useIntl } from "react-intl";
import { useFetchData } from "../api";
import DeleteIcon from "@mui/icons-material/Delete";
import { useState } from "react";
import { DateTimePicker } from "@mui/x-date-pickers";
import { withZeroSeconds } from "../utils/commons";
import { isPlayerAccount } from "../utils/roles";
const useStyles = makeStyles({
	root: {
		// overflow: "visible",
	},
});
const MatchDialog = ({ open, instance, close, save, handleChange, canPickGroup = false }) => {
	const classes = useStyles();
	const { formatMessage: tr } = useIntl();
	// Groups (schools) the superadmin may hand the match to. A group manager
	// never sees this field: its matches belong to its own group by
	// construction (the backend forces it).
	const { data: groups } = useFetchData({
		path: "/group",
		name: "Group",
		isFetch: canPickGroup && !instance?.id,
	});

	// Convert string dates to Date objects if needed
	const startTime = instance?.start_time ? new Date(instance.start_time) : null;
	const endTime = instance?.end_time ? new Date(instance.end_time) : null;

	return (
		<Dialog
			classes={{ paperScrollPaper: classes.root }}
			open={open}
			onClose={close}>
			<DialogTitle>
				{instance?.id
					? tr({ id: "match.editTitle" })
					: tr({ id: "match.createTitle" })}
			</DialogTitle>
			<form>
				<DialogContent className={classes.root} sx={{ width: 500 }}>
					<Stack spacing={3}>
						<TextField
							margin="dense"
							label={tr({ id: "name" })}
							type="text"
							fullWidth
							variant="standard"
							name="name"
							value={instance?.name}
							onChange={(evt) => {
								handleChange({ name: evt.target.value });
							}}
						/>
						<TextField
							margin="dense"
							label={tr({ id: "description" })}
							type="text"
							fullWidth
							variant="standard"
							name="description"
							value={instance?.description || ""}
							onChange={(evt) => {
								handleChange({ description: evt.target.value });
							}}
						/>
						<DateTimePicker
							label={tr({ id: "start-time" })}
							value={startTime}
							onChange={(newValue) => {
								handleChange({ start_time: withZeroSeconds(newValue) });
							}}
							slotProps={{
								textField: {
									variant: "standard",
									fullWidth: true,
								},
							}}
						/>
						{/* <DateTimePicker
							label="End Time"
							value={endTime}
							onChange={(newValue) => {
								handleChange({ end_time: withZeroSeconds(newValue) });
							}}
							slotProps={{
								textField: {
									variant: "standard",
									fullWidth: true,
								},
							}}
						/> */}
						<FormControlLabel
							sx={{ flexDirection: "row" }}
							control={
								<Switch
									checked={instance?.is_active}
									onChange={(evt) => {
										handleChange({ is_active: evt.target.checked });
									}}
								/>
							}
							label={tr({ id: "active" })}
							labelPlacement="start"
						/>
						{/* Scheduled opening (team-manager lib/autoActivate.js): the
						    match turns active by itself at this time. */}
						{!instance?.is_active && (
							<DateTimePicker
								label={tr({ id: "match.activateAt" })}
								value={
									instance?.activate_at_sec ? new Date(Number(instance.activate_at_sec) * 1000) : null
								}
								onChange={(v) =>
									handleChange({
										activate_at_sec:
											v && !Number.isNaN(v.getTime?.()) ? Math.floor(withZeroSeconds(v).getTime() / 1000) : null,
									})
								}
								slotProps={{
									field: { clearable: true },
									textField: {
										variant: "standard",
										fullWidth: true,
										helperText: tr({ id: "match.activateAtHint" }),
									},
								}}
							/>
						)}
						{/* Match mode is fixed at creation (the game service builds
						    the per-mode games at /game/init), so it's disabled when
						    editing an existing match. */}
						<TextField
							select
							margin="dense"
							label={tr({ id: "match.mode" })}
							fullWidth
							variant="standard"
							disabled={!!instance?.id}
							value={
								!instance?.is_practice
									? "competitive"
									: instance?.no_reset
										? "competitive_practice"
										: "practice"
							}
							onChange={(evt) => {
								const mode = evt.target.value;
								handleChange({
									is_practice: mode !== "competitive",
									no_reset: mode === "competitive_practice",
								});
							}}
							helperText={tr({ id: "match.mode.help" })}
						>
							<MenuItem value="competitive">
								{tr({ id: "match.mode.competitive" })}
							</MenuItem>
							<MenuItem value="practice">
								{tr({ id: "match.mode.practice" })}
							</MenuItem>
							<MenuItem value="competitive_practice">
								{tr({ id: "match.mode.competitivePractice" })}
							</MenuItem>
						</TextField>
						{canPickGroup && !instance?.id && (
							<TextField
								select
								margin="dense"
								label={tr({ id: "group.field" })}
								fullWidth
								variant="standard"
								value={instance?.group_id ?? ""}
								onChange={(evt) => handleChange({ group_id: evt.target.value })}
								helperText={tr({ id: "group.matchHelp" })}
							>
								<MenuItem value="">{tr({ id: "group.none" })}</MenuItem>
								{(groups || []).map((g) => (
									<MenuItem key={g.id} value={g.id}>
										{g.name}
									</MenuItem>
								))}
							</TextField>
						)}
					</Stack>
				</DialogContent>
				<DialogActions>
					<Button onClick={close}>{tr({ id: "Cancel" })}</Button>
					<Button onClick={save}>{tr({ id: "Save" })}</Button>
				</DialogActions>
			</form>
		</Dialog>
	);
};

const TeamMatchDialog = ({ open, teams, close, handleDelete }) => {
	const classes = useStyles();
	const { formatMessage: tr } = useIntl();
	const [selectedTeams, setSelectedTeams] = useState([]);

	const handleSelect = (e, team) => {
		if (e.target.checked) setSelectedTeams([...selectedTeams, team]);
		else {
			const rmIdx = selectedTeams.findIndex((item) => item.id === team.id);
			selectedTeams.splice(rmIdx, 1);
			setSelectedTeams([...selectedTeams]);
		}
	};

	return (
		<Dialog
			classes={{ paperScrollPaper: classes.root }}
			open={open}
			onClose={close}>
			<DialogTitle>{tr({ id: "Teams" })}</DialogTitle>
			<form>
				<DialogContent className={classes.root} sx={{ width: 500 }}>
					<Stack spacing={1}>
						{teams?.map((item) => {
							return (
								<div key={item.id}>
									<FormControlLabel
										control={<Checkbox />}
										onChange={(e) => handleSelect(e, item)}
										label={item.name}
									/>
								</div>
							);
						})}
					</Stack>
				</DialogContent>
				<DialogActions>
					{!!selectedTeams.length && (
						<Button
							color="error"
							startIcon={<DeleteIcon />}
							onClick={() => handleDelete(selectedTeams)}>
							{tr({ id: "Remove" })}
						</Button>
					)}
					<Button onClick={close}>{tr({ id: "Close" })}</Button>
				</DialogActions>
			</form>
		</Dialog>
	);
};

const AddTeamMatchDialog = ({ open, close, teams, handleAdd }) => {
	const classes = useStyles();
	const { formatMessage: tr } = useIntl();
	const { data: allTeams } = useFetchData({ path: "/team", name: "Team" });
	const [selectedTeams, setSelectedTeams] = useState([]);

	const filterTeams = allTeams.filter(
		(item) => !teams.find((team) => team.id === item.id)
	);

	return (
		<Dialog
			classes={{ paperScrollPaper: classes.root }}
			open={open}
			onClose={close}>
			<DialogTitle>{tr({ id: "Add Team" })}</DialogTitle>
			<form>
				<DialogContent className={classes.root} sx={{ width: 500 }}>
					<Autocomplete
						multiple
						disableCloseOnSelect
						options={filterTeams}
						getOptionLabel={(option) => option.name}
						isOptionEqualToValue={(option, value) => option.id === value.id}
						renderOption={(props, option, { selected }) => {
							const { key, ...optionProps } = props;
							return (
								<Box key={key} {...optionProps}>
									<Checkbox size="small" sx={{ mr: 1 }} checked={selected} />
									{option.name}
								</Box>
							);
						}}
						renderInput={(params) => (
							<TextField
								{...params}
								label={tr({ id: "hexudon.standings.team" })}
								variant="standard"
							/>
						)}
						onChange={(_, values) => setSelectedTeams(values)}
					/>
				</DialogContent>
			</form>
			<DialogActions>
				<Button onClick={close}>{tr({ id: "Cancel" })}</Button>
				<Button
					disabled={!selectedTeams.length}
					onClick={() => handleAdd(selectedTeams)}>
					{tr({ id: "Save" })}
				</Button>
			</DialogActions>
		</Dialog>
	);
};

const ManageTeamMatchDialog = ({
	open,
	close,
	teams = [],
	handleAdd,
	handleDelete,
	isBulkMode = false,
	handleDeleteAll,
	// A group match only takes that group's members (the backend rejects
	// anyone else), so offer only those. null = an organiser match, anyone.
	groupId = null,
}) => {
	const classes = useStyles();
	const { formatMessage: tr } = useIntl();
	const { data: allTeams } = useFetchData({ path: "/team", name: "Team" });
	const [selectedTeamsToAdd, setSelectedTeamsToAdd] = useState([]);
	const [selectedTeamsToRemove, setSelectedTeamsToRemove] = useState([]);

	// Staff accounts are excluded: the backend filters them out of a bulk add
	// (and refuses a single one), because an admin's/manager's token
	// administers the game instead of playing it. Offering them here just
	// produced silently-skipped selections.
	const availableTeams = allTeams.filter(
		(item) =>
			isPlayerAccount(item) &&
			!teams?.find((team) => team.id === item.id) &&
			(groupId == null || Number(item.group_id) === Number(groupId))
	);

	const handleAddTeams = async () => {
		if (selectedTeamsToAdd.length > 0) {
			await handleAdd(selectedTeamsToAdd);
			setSelectedTeamsToAdd([]);
		}
	};

	const handleRemoveTeams = async () => {
		if (selectedTeamsToRemove.length > 0) {
			await handleDelete(selectedTeamsToRemove);
			setSelectedTeamsToRemove([]);
		}
	};

	const handleClose = () => {
		setSelectedTeamsToAdd([]);
		setSelectedTeamsToRemove([]);
		close();
	};

	return (
		<Dialog
			classes={{ paperScrollPaper: classes.root }}
			open={open}
			onClose={handleClose}
			maxWidth="sm"
			fullWidth>
			<DialogTitle>{tr({ id: "Manage Teams" })}</DialogTitle>
			<DialogContent className={classes.root}>
				<Stack spacing={3} sx={{ mt: 1 }}>
					{/* Add Teams Section */}
					<Box>
						<Stack
							direction="row"
							justifyContent="space-between"
							alignItems="center"
							sx={{ mb: 1 }}>
							<Typography variant="subtitle2" color="primary">
								➕ {tr({ id: "Add Teams" })}:
							</Typography>
							<Stack direction="row" spacing={1}>
								{selectedTeamsToAdd.length < availableTeams.length &&
									availableTeams.length > 0 && (
										<Button
											size="small"
											variant="outlined"
											onClick={() => setSelectedTeamsToAdd(availableTeams)}>
											{tr({ id: "selectAll" }, { count: availableTeams.length })}
										</Button>
									)}
								{selectedTeamsToAdd.length > 0 && (
									<Button
										size="small"
										variant="outlined"
										color="secondary"
										onClick={() => setSelectedTeamsToAdd([])}>
										{tr({ id: "deselectAll" })}
									</Button>
								)}
							</Stack>
						</Stack>
						<Autocomplete
							multiple
							disableCloseOnSelect
							options={availableTeams}
							value={selectedTeamsToAdd}
							getOptionLabel={(option) => option.name}
							isOptionEqualToValue={(option, value) => option.id === value.id}
							renderOption={(props, option, { selected }) => {
								const { key, ...optionProps } = props;
								return (
									<Box key={key} {...optionProps}>
										<Checkbox size="small" sx={{ mr: 1 }} checked={selected} />
										{option.name}
									</Box>
								);
							}}
							renderInput={(params) => (
								<TextField
									{...params}
									placeholder={tr({ id: "match.pickTeamsToAdd" })}
									variant="outlined"
									size="small"
								/>
							)}
							onChange={(_, values) => setSelectedTeamsToAdd(values)}
						/>
						{selectedTeamsToAdd.length > 0 && (
							<Button
								sx={{ mt: 1 }}
								variant="contained"
								color="primary"
								size="small"
								onClick={handleAddTeams}>
								{tr({ id: "Add" })} ({selectedTeamsToAdd.length})
							</Button>
						)}
					</Box>

					{/* Remove Teams Section */}
					{teams && teams.length > 0 && (
						<>
							<Divider />
							<Box>
								<Stack
									direction="row"
									justifyContent="space-between"
									alignItems="center"
									sx={{ mb: 1 }}>
									<Typography variant="subtitle2" color="error">
										➖ {tr({ id: "Remove Teams" })}:
									</Typography>
									<Stack direction="row" spacing={1}>
										{selectedTeamsToRemove.length < teams.length && (
											<Button
												size="small"
												variant="outlined"
												color="error"
												onClick={() => setSelectedTeamsToRemove(teams)}>
												{tr({ id: "selectAll" }, { count: teams.length })}
											</Button>
										)}
										{selectedTeamsToRemove.length > 0 && (
											<Button
												size="small"
												variant="outlined"
												color="secondary"
												onClick={() => setSelectedTeamsToRemove([])}>
												{tr({ id: "deselectAll" })}
											</Button>
										)}
									</Stack>
								</Stack>
								<Autocomplete
									multiple
									disableCloseOnSelect
									options={teams}
									value={selectedTeamsToRemove}
									getOptionLabel={(option) => option.name}
									isOptionEqualToValue={(option, value) =>
										option.id === value.id
									}
									renderOption={(props, option, { selected }) => {
										const { key, ...optionProps } = props;
										return (
											<Box key={key} {...optionProps}>
												<Checkbox size="small" sx={{ mr: 1 }} checked={selected} />
												{option.name}
											</Box>
										);
									}}
									renderInput={(params) => (
										<TextField
											{...params}
											placeholder={tr({ id: "match.pickTeamsToRemove" })}
											variant="outlined"
											size="small"
										/>
									)}
									onChange={(_, values) => setSelectedTeamsToRemove(values)}
								/>
								{selectedTeamsToRemove.length > 0 && (
									<Button
										sx={{ mt: 1 }}
										variant="contained"
										color="error"
										size="small"
										startIcon={<DeleteIcon />}
										onClick={handleRemoveTeams}>
										{tr({ id: "Remove" })} ({selectedTeamsToRemove.length})
									</Button>
								)}
							</Box>
						</>
					)}
				</Stack>
			</DialogContent>
			<DialogActions>
				<Button onClick={handleClose}>{tr({ id: "Close" })}</Button>
				{isBulkMode && (
					<Button
						onClick={handleDeleteAll}
						color="error"
						variant="contained"
						startIcon={<DeleteIcon />}>
						{tr({ id: "Delete All Teams" })}
					</Button>
				)}
			</DialogActions>
		</Dialog>
	);
};

export {
	MatchDialog,
	AddTeamMatchDialog,
	TeamMatchDialog,
	ManageTeamMatchDialog,
};
