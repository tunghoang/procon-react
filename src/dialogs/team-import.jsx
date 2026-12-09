import * as mui from "@mui/material";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import DownloadIcon from "@mui/icons-material/Download";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import { useEffect, useRef, useState } from "react";
import { useIntl } from "react-intl";
import { api, showMessage } from "../api/commons";
import { SERVICE_API } from "../config/env";
import { copyText } from "../utils/commons";

/**
 * "Import teams" (SUPERADMIN ONLY): paste or open a CSV, check it, create every
 * account in one go -- POST /team/bulk on the team-manager (all or nothing,
 * lib/teamBulk.js there). The answer is the only place a generated password is
 * ever shown, so the result step keeps it on screen with Download / Copy until
 * the dialog is closed.
 */
const BULK_URL = SERVICE_API + "/team/bulk";
const SAMPLE = "name,account,password,group\nUET 1,uet1,,UET\nUET 2,uet2,,UET\nVKU 1,vku1,,VKU";

const problemsOf = (e) => {
	const data = e?.response?.data;
	if (Array.isArray(data?.problems) && data.problems.length) return data.problems;
	return [data?.message || e?.message || String(e)];
};

const downloadText = (filename, text) => {
	// BOM so Excel opens the Vietnamese names as UTF-8.
	const blob = new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" });
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = filename;
	a.click();
	URL.revokeObjectURL(url);
};

const TeamImportDialog = ({ open, close, onDone }) => {
	const { formatMessage: tr } = useIntl();
	const fileRef = useRef(null);
	const [csv, setCsv] = useState("");
	const [createGroups, setCreateGroups] = useState(true);
	const [passwordLength, setPasswordLength] = useState(10);
	const [busy, setBusy] = useState(false);
	const [problems, setProblems] = useState([]);
	const [preview, setPreview] = useState(null); // dry-run answer
	const [result, setResult] = useState(null); // created answer

	useEffect(() => {
		if (open) {
			setCsv("");
			setProblems([]);
			setPreview(null);
			setResult(null);
		}
	}, [open]);

	const body = (dryRun) => ({
		csv,
		create_groups: createGroups,
		password_length: Number(passwordLength) || 10,
		dry_run: dryRun,
	});

	const run = async (dryRun) => {
		setBusy(true);
		setProblems([]);
		try {
			const out = await api.post(BULK_URL, body(dryRun));
			if (dryRun) {
				setPreview(out);
			} else {
				setResult(out);
				setPreview(null);
				showMessage(tr({ id: "teamImport.created" }, { n: out.created }), "success");
				onDone?.();
			}
		} catch (e) {
			setPreview(null);
			setProblems(problemsOf(e));
		} finally {
			setBusy(false);
		}
	};

	const openFile = async (evt) => {
		const file = evt.target.files?.[0];
		evt.target.value = "";
		if (!file) return;
		setCsv(await file.text());
		setPreview(null);
		setProblems([]);
	};

	const edit = (value) => {
		setCsv(value);
		setPreview(null); // a check is only good for the text it checked
	};

	const rows = result?.teams || preview?.teams || [];
	const newGroups = result
		? (result.groups_created || []).map((g) => g.name)
		: preview?.groups_to_create || [];

	return (
		<mui.Dialog open={open} onClose={busy ? undefined : close} maxWidth="md" fullWidth>
			<mui.DialogTitle>{tr({ id: "teamImport.title" })}</mui.DialogTitle>
			<mui.DialogContent>
				<mui.Stack spacing={2} sx={{ pt: 1 }}>
					{!result && (
						<>
							<mui.Alert severity="info">{tr({ id: "teamImport.hint" })}</mui.Alert>
							<mui.Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" useFlexGap>
								<mui.Button
									size="small"
									variant="outlined"
									startIcon={<UploadFileIcon />}
									onClick={() => fileRef.current?.click()}
								>
									{tr({ id: "teamImport.openFile" })}
								</mui.Button>
								<input
									ref={fileRef}
									type="file"
									accept=".csv,text/csv,text/plain"
									hidden
									onChange={openFile}
								/>
								<mui.FormControlLabel
									control={
										<mui.Checkbox
											size="small"
											checked={createGroups}
											onChange={(e) => {
												setCreateGroups(e.target.checked);
												setPreview(null);
											}}
										/>
									}
									label={tr({ id: "teamImport.createGroups" })}
								/>
								<mui.TextField
									size="small"
									type="number"
									sx={{ width: 190 }}
									label={tr({ id: "teamImport.passwordLength" })}
									value={passwordLength}
									onChange={(e) => setPasswordLength(e.target.value)}
									inputProps={{ min: 6, max: 64 }}
								/>
							</mui.Stack>
							<mui.TextField
								multiline
								minRows={8}
								maxRows={16}
								fullWidth
								value={csv}
								onChange={(e) => edit(e.target.value)}
								placeholder={SAMPLE}
								inputProps={{ style: { fontFamily: "monospace", fontSize: 12 } }}
							/>
						</>
					)}

					{problems.length > 0 && (
						<mui.Alert severity="error">
							<div>{tr({ id: "teamImport.problems" })}</div>
							<ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
								{problems.slice(0, 30).map((p, i) => (
									<li key={i}>{p}</li>
								))}
							</ul>
							{problems.length > 30 && <div>… +{problems.length - 30}</div>}
						</mui.Alert>
					)}

					{preview && (
						<mui.Alert severity="success">
							{tr({ id: "teamImport.ready" }, { n: preview.count })}
						</mui.Alert>
					)}
					{result && (
						<mui.Alert severity="warning">
							{tr({ id: "teamImport.done" }, { n: result.created })}
						</mui.Alert>
					)}
					{newGroups.length > 0 && (
						<mui.Typography variant="body2">
							{tr({ id: "teamImport.newGroups" })}: <b>{newGroups.join(", ")}</b>
						</mui.Typography>
					)}

					{rows.length > 0 && (
						<mui.TableContainer sx={{ maxHeight: 360, border: 1, borderColor: "divider", borderRadius: 1 }}>
							<mui.Table size="small" stickyHeader>
								<mui.TableHead>
									<mui.TableRow>
										<mui.TableCell>#</mui.TableCell>
										<mui.TableCell>{tr({ id: "name" })}</mui.TableCell>
										<mui.TableCell>{tr({ id: "Account" })}</mui.TableCell>
										<mui.TableCell>{tr({ id: "Password" })}</mui.TableCell>
										<mui.TableCell>{tr({ id: "teamImport.group" })}</mui.TableCell>
										<mui.TableCell>{tr({ id: "teamImport.role" })}</mui.TableCell>
									</mui.TableRow>
								</mui.TableHead>
								<mui.TableBody>
									{rows.map((t, i) => (
										<mui.TableRow key={i}>
											<mui.TableCell>{t.id ?? t.row ?? i + 1}</mui.TableCell>
											<mui.TableCell>{t.name}</mui.TableCell>
											<mui.TableCell>{t.account}</mui.TableCell>
											<mui.TableCell sx={{ fontFamily: "monospace" }}>
												{result
													? t.password
													: t.generated
														? tr({ id: "teamImport.generated" })
														: tr({ id: "teamImport.given" })}
											</mui.TableCell>
											<mui.TableCell>{t.group_name || "—"}</mui.TableCell>
											<mui.TableCell>
												{t.group_role === "manager" ? (
													<mui.Chip size="small" color="secondary" label={tr({ id: "teamImport.manager" })} />
												) : (
													""
												)}
											</mui.TableCell>
										</mui.TableRow>
									))}
								</mui.TableBody>
							</mui.Table>
						</mui.TableContainer>
					)}
				</mui.Stack>
			</mui.DialogContent>
			<mui.DialogActions>
				{result ? (
					<>
						<mui.Button
							startIcon={<ContentCopyIcon />}
							onClick={() => {
								copyText(result.csv);
								showMessage(tr({ id: "common.copied" }), "success");
							}}
						>
							{tr({ id: "teamImport.copy" })}
						</mui.Button>
						<mui.Button
							variant="contained"
							startIcon={<DownloadIcon />}
							onClick={() => downloadText("team-accounts.csv", result.csv)}
						>
							{tr({ id: "teamImport.download" })}
						</mui.Button>
						<mui.Button onClick={close}>{tr({ id: "Close" })}</mui.Button>
					</>
				) : (
					<>
						<mui.Button onClick={close} disabled={busy}>
							{tr({ id: "Cancel" })}
						</mui.Button>
						<mui.Button onClick={() => run(true)} disabled={busy || !csv.trim()}>
							{tr({ id: "teamImport.check" })}
						</mui.Button>
						<mui.Button
							variant="contained"
							onClick={() => run(false)}
							disabled={busy || !preview}
							startIcon={busy ? <mui.CircularProgress size={16} color="inherit" /> : null}
						>
							{preview
								? tr({ id: "teamImport.create" }, { n: preview.count })
								: tr({ id: "teamImport.createDisabled" })}
						</mui.Button>
					</>
				)}
			</mui.DialogActions>
		</mui.Dialog>
	);
};

export default TeamImportDialog;
