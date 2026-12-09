import PropTypes from "prop-types";
import styled from "@emotion/styled";
import {
	AppBar,
	Avatar,
	IconButton,
	Stack,
	Toolbar,
	Tooltip,
	Typography,
} from "@mui/material";
import MenuIcon from "@mui/icons-material/Menu";
import LogoutIcon from "@mui/icons-material/MeetingRoom";
import SportsMmaIcon from "@mui/icons-material/SportsMma";
import AccessTimeIcon from "@mui/icons-material/AccessTime";
import AdminPanelSettingsIcon from "@mui/icons-material/AdminPanelSettings";
import VpnKeyIcon from "@mui/icons-material/VpnKey";
import HttpsIcon from "@mui/icons-material/Https";
import LockResetIcon from "@mui/icons-material/LockReset";
import HelpOutlineIcon from "@mui/icons-material/HelpOutline";

import { UserCircle as UserCircleIcon } from "../icons/user-circle";
import { useContext, useState } from "react";
import { useIntl } from "react-intl";
import { useNavigate } from "@tanstack/react-router";
import { Box } from "@mui/system";
import { api, getError, showMessage } from "../api/commons";
import { copyText, copyTextSilently } from "../utils/commons";
import { SERVICE_API } from "../config/env";
import Context from "../context";
import LanguageTrans from "./language-trans";
import Logo from "./logo";
import Breadcrumb from "./breadcrumb";
import TeamPasswordDialog from "../dialogs/password";
import { isStaff, isSuperAdmin } from "../utils/roles";
import { skewLevel } from "../utils/server-clock";
import { resyncServerClock, useServerClock } from "../utils/use-server-clock";

// The admin's own password: lib/adminPassword.js on the team-manager refuses
// anything shorter.
const ADMIN_PASSWORD_MIN = 8;

const DashboardNavbarRoot = styled(AppBar)(({ theme }) => ({
	backgroundColor: theme.palette.background.paper,
	boxShadow: theme.shadows[3],
}));

export const DashboardNavbar = (props) => {
	const { onSidebarOpen, onSidebarClose, isSidebarOpen, ...other } = props;
	const { team, updateLocalStorage } = useContext(Context);
	const { formatMessage: tr } = useIntl();
	const navigate = useNavigate();
	const superAdmin = isSuperAdmin(team);
	// Every signed-in page measures the server-clock offset once (then every
	// 5 min), so date defaults and countdowns can use server time.
	useServerClock();
	const [dialogName, setDialogName] = useState("");
	// `current_password` is required by PUT /team/password when an account
	// changes its OWN password.
	const [password, setPassword] = useState({
		current_password: "",
		password: "",
	});

	// Measures round trip AND clock offset (best of several samples, see
	// utils/server-clock.js); the old version reported |local - server| as
	// "ping", which mixed latency with a wrong local clock.
	const handleCheckTime = async () => {
		try {
			const clock = await resyncServerClock();
			// Green < 1 s, yellow 1-2 s, red > 2 s off the server clock.
			const level = skewLevel(clock.offsetMs);
			showMessage(
				tr(
					{ id: "nav.pingResult" },
					{ ms: clock.rttMs, offset: Math.abs(clock.offsetMs) },
				),
				{ ok: "success", warn: "warning", bad: "error" }[level],
				level === "ok" ? 3000 : 6000,
			);
		} catch (e) {
			showMessage(getError(e), "error");
		}
	};

	const emptyPassword = { current_password: "", password: "" };

	const closeDialog = () => {
		setPassword(emptyPassword);
		setDialogName("");
	};

	const savePassword = async () => {
		try {
			// Exactly {current_password, password}: the endpoint verifies the
			// current one before writing the new hash.
			await api.put(`${SERVICE_API}/team/password`, {
				current_password: password.current_password,
				password: password.password,
			});
			showMessage(tr({ id: "password.changed" }), "success", 2000);
			setPassword(emptyPassword);
			setDialogName("");
		} catch (e) {
			// Keep the dialog open on a wrong current password so the user can
			// retype it instead of reopening and starting over.
			showMessage(getError(e), "error");
		}
	};

	const changePassword = (changes) => {
		setPassword((prev) => ({ ...prev, ...changes }));
	};

	const toggleSidebar = () => {
		if (isSidebarOpen) {
			onSidebarClose?.();
		} else {
			onSidebarOpen?.();
		}
	};

	return (
		<>
			<DashboardNavbarRoot
				position="sticky"
				sx={{
					top: 0,
					zIndex: 1100,
				}}
				{...other}>
				<Toolbar
					disableGutters
					sx={{
						minHeight: 64,
						left: 0,
						px: 2,
					}}>
					<IconButton
						aria-label={tr({ id: "nav.menu" })}
						onClick={toggleSidebar}>
						<MenuIcon fontSize="small" />
					</IconButton>
					<Stack direction={"row"} flexGrow={1} alignItems="center" spacing={2}>
						{!isSidebarOpen && <Logo sx={{ color: "#000" }} />}
						<Breadcrumb />
					</Stack>
					<Stack direction={"row"} spacing={3} alignItems="center">
						<Tooltip title={tr({ id: "tutorials.nav" })}>
							<IconButton
								aria-label={tr({ id: "tutorials.nav" })}
								href="/tutorials"
								target="_blank"
								rel="noopener">
								<HelpOutlineIcon />
							</IconButton>
						</Tooltip>
						<Tooltip title={tr({ id: "nav.ping" })}>
							<IconButton
								sx={{ ml: 3 }}
								aria-label={tr({ id: "nav.ping" })}
								onClick={handleCheckTime}>
								<AccessTimeIcon />
							</IconButton>
						</Tooltip>
						<Tooltip title={tr({ id: "nav.copyToken" })}>
							<IconButton
								aria-label={tr({ id: "nav.copyToken" })}
								onClick={async () => {
									// Both: copy straight to the clipboard (Clipboard API, or
									// the execCommand fallback on plain HTTP), AND show the
									// token in a prompt for a manual copy in case neither
									// worked or it is needed elsewhere.
									const token = localStorage.getItem("token") || "";
									if (await copyTextSilently(token)) {
										showMessage(tr({ id: "nav.tokenCopied" }), "success", 2000);
									}
									window.prompt(tr({ id: "nav.copyTokenPrompt" }), token);
								}}>
								<VpnKeyIcon />
							</IconButton>
						</Tooltip>
						<Tooltip title={tr({ id: "nav.competition" })}>
							<IconButton
								aria-label={tr({ id: "nav.competition" })}
								onClick={() => navigate({ to: "/competition" })}>
								<SportsMmaIcon />
							</IconButton>
						</Tooltip>
						{superAdmin ? (
							// The admin's own password (also the env-only bootstrap
							// admin, whose new password the server stores as an
							// override of BOOTSTRAP_ADMIN_PASSWORD).
							<Tooltip title={tr({ id: "nav.changeAdminPassword" })}>
								<IconButton
									aria-label={tr({ id: "nav.changeAdminPassword" })}
									color="error"
									onClick={() => setDialogName("TeamPasswordDialog")}>
									<LockResetIcon />
								</IconButton>
							</Tooltip>
						) : (
							<Tooltip title={tr({ id: "nav.changePassword" })}>
								<IconButton
									aria-label={tr({ id: "nav.changePassword" })}
									onClick={() => setDialogName("TeamPasswordDialog")}>
									<HttpsIcon />
								</IconButton>
							</Tooltip>
						)}
						{isStaff(team) && (
							<Tooltip title={tr({ id: "nav.adminArea" })}>
								<IconButton
									aria-label={tr({ id: "nav.adminArea" })}
									onClick={() => navigate({ to: "/tournament" })}
									color="error">
									<AdminPanelSettingsIcon />
								</IconButton>
							</Tooltip>
						)}
						<LanguageTrans />
						<Stack alignItems="center" spacing={0.25}>
							<Tooltip title={team?.name || ""}>
								<Avatar
									style={{ cursor: "pointer" }}
									sx={{
										height: 40,
										width: 40,
									}}
									src={
										isStaff(team)
											? "/static/images/avatars/gigachad.png"
											: "/static/images/avatars/avatar_1.png"
									}>
									<UserCircleIcon fontSize="small" />
								</Avatar>
							</Tooltip>
							{team?.id != null && (
								<Tooltip title={tr({ id: "nav.copyUserId" })}>
									<Typography
										variant="caption"
										color="textSecondary"
										onClick={async () => {
											if (await copyText(String(team.id))) {
												showMessage(tr({ id: "nav.copiedUserId" }), "success", 2000);
											}
										}}
										sx={{ lineHeight: 1, cursor: "pointer", userSelect: "all" }}>
										ID: {team.id}
									</Typography>
								</Tooltip>
							)}
						</Stack>
						<Tooltip title={tr({ id: "Sign Out" })}>
							<IconButton
								sx={{ ml: 1 }}
								aria-label={tr({ id: "Sign Out" })}
								onClick={() => {
									updateLocalStorage({ token: null });
									navigate({ to: "/login" });
								}}>
								<LogoutIcon fontSize="small" />
							</IconButton>
						</Tooltip>
					</Stack>
				</Toolbar>
			</DashboardNavbarRoot>
			<TeamPasswordDialog
				open={dialogName === "TeamPasswordDialog"}
				instance={password}
				close={closeDialog}
				save={savePassword}
				handleChange={changePassword}
				requireCurrent
				{...(superAdmin
					? {
							title: tr({ id: "nav.changeAdminPassword" }),
							hint: tr({ id: "password.adminHint" }),
							minLength: ADMIN_PASSWORD_MIN,
						}
					: {})}
			/>
		</>
	);
};

DashboardNavbar.propTypes = {
	onSidebarOpen: PropTypes.func,
	onSidebarClose: PropTypes.func,
	isSidebarOpen: PropTypes.bool,
};
