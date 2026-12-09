import * as mui from "@mui/material";
import VisibilityIcon from "@mui/icons-material/Visibility";
import DeleteIcon from "@mui/icons-material/Delete";
import CasinoIcon from "@mui/icons-material/Casino";
import UploadIcon from "@mui/icons-material/Upload";
import RuleIcon from "@mui/icons-material/Rule";
import { useCallback, useContext, useEffect, useState } from "react";
import { useIntl } from "react-intl";
import { useNavigate } from "@tanstack/react-router";
import { useConfirm } from "material-ui-confirm";
import PageToolbar from "../components/page-toolbar";
import DataTable from "../components/DataTable/data-table";
import Context from "../context";
import { getError, showMessage } from "../api/commons";
import { apiBankBulkDelete, apiBankList, apiBankReclassify, apiBankStats } from "../api/bank";
import { BANK_TAGS, difficultyLabel } from "../utils/difficulty-tags";
import {
	BankGenerateDialog,
	BankImportDialog,
	BankPreviewDialog,
	DifficultyChip,
	FreestyleChip,
	formatDuration,
} from "../dialogs/question-bank";
import { isSuperAdmin } from "../utils/roles";

/**
 * Question bank (SUPERADMIN): boards generated or imported before the event,
 * turned into questions on match day from the Questions page ("From bank") or
 * the create dialog's "From bank" tab. A used board is not locked -- the
 * "used" column only says how often it has been cut into a question.
 */
const QuestionBank = () => {
	const { formatMessage: tr } = useIntl();
	const { team } = useContext(Context);
	const navigate = useNavigate();
	const confirm = useConfirm();
	const [rows, setRows] = useState([]);
	const [stats, setStats] = useState({});
	const [loading, setLoading] = useState(false);
	const [difficulty, setDifficulty] = useState("");
	const [unusedOnly, setUnusedOnly] = useState(false);
	const [selectedIds, setSelectedIds] = useState([]);
	const [dialog, setDialog] = useState("");
	const [previewId, setPreviewId] = useState(null);

	const allowed = !team || isSuperAdmin(team);
	useEffect(() => {
		if (team && !isSuperAdmin(team)) navigate({ to: "/forbidden", replace: true });
	}, [team, navigate]);

	const refetch = useCallback(async () => {
		setLoading(true);
		const [list, counts] = await Promise.all([
			apiBankList({
				...(difficulty ? { difficulty } : {}),
				...(unusedOnly ? { unused: 1 } : {}),
			}),
			apiBankStats(),
		]);
		setRows(list);
		setStats(counts);
		setLoading(false);
	}, [difficulty, unusedOnly]);

	useEffect(() => {
		if (allowed) refetch();
	}, [refetch, allowed]);

	const deleteIds = async (ids) => {
		try {
			await confirm({
				title: tr({ id: "confirm.deleteTitle" }),
				description: tr({ id: "bank.deleteConfirm" }, { n: ids.length }),
			});
		} catch {
			return;
		}
		try {
			await apiBankBulkDelete(ids);
			setSelectedIds([]);
			await refetch();
		} catch (e) {
			showMessage(getError(e), "error");
		}
	};

	const columns = [
		{ field: "id", headerName: "ID", width: 70 },
		{ field: "name", headerName: tr({ id: "name" }), flex: 1 },
		{
			field: "difficulty",
			headerName: tr({ id: "questions.difficulty" }),
			width: 130,
			renderCell: ({ row }) => (
				<mui.Stack direction="row" spacing={0.5} alignItems="center" sx={{ height: "100%" }}>
					<DifficultyChip value={row.difficulty} />
					{row.freestyle && <FreestyleChip />}
				</mui.Stack>
			),
		},
		{
			field: "size",
			headerName: tr({ id: "questions.mapSize" }),
			width: 90,
			valueGetter: (params) => `${params.row.width}×${params.row.height}`,
		},
		{ field: "days", headerName: tr({ id: "questions.days" }), width: 70 },
		{ field: "agents", headerName: tr({ id: "questions.agents" }), width: 80 },
		{
			field: "spots",
			headerName: `${tr({ id: "questions.spots" })} / ${tr({ id: "questions.brands" })}`,
			width: 110,
			valueGetter: (params) => `${params.row.spots} / ${params.row.brands}`,
		},
		{
			field: "duration_seconds",
			headerName: tr({ id: "bank.duration" }),
			width: 90,
			renderCell: ({ row }) => formatDuration(row.duration_seconds),
		},
		{
			field: "used_count",
			headerName: tr({ id: "bank.used" }),
			width: 120,
			renderCell: ({ row }) =>
				row.used_count ? (
					<mui.Tooltip
						title={
							row.last_used_at_sec
								? new Date(row.last_used_at_sec * 1000).toLocaleString()
								: ""
						}>
						<mui.Chip
							size="small"
							variant="outlined"
							label={tr({ id: "bank.usedTimes" }, { n: row.used_count })}
						/>
					</mui.Tooltip>
				) : (
					<mui.Chip size="small" color="success" label={tr({ id: "bank.unused" })} />
				),
		},
		{
			field: "actions",
			headerName: tr({ id: "actions" }),
			width: 110,
			sortable: false,
			filterable: false,
			renderCell: ({ row }) => (
				<mui.Stack direction="row" spacing={0.5}>
					<mui.Tooltip title={tr({ id: "bank.preview" })}>
						<mui.IconButton
							size="small"
							color="primary"
							onClick={() => {
								setPreviewId(row.id);
								setDialog("preview");
							}}>
							<VisibilityIcon fontSize="small" />
						</mui.IconButton>
					</mui.Tooltip>
					<mui.Tooltip title={tr({ id: "Delete" })}>
						<mui.IconButton size="small" color="error" onClick={() => deleteIds([row.id])}>
							<DeleteIcon fontSize="small" />
						</mui.IconButton>
					</mui.Tooltip>
				</mui.Stack>
			),
		},
	];

	// Re-tag every stored board against the organiser's difficulty table.
	const reclassify = async () => {
		try {
			const out = await apiBankReclassify();
			showMessage(
				tr({ id: "bank.reclassified" }, { updated: out.updated, unchanged: out.unchanged, rest: out.unclassified }),
				"success",
				6000,
			);
			refetch();
		} catch (e) {
			showMessage(getError(e), "error");
		}
	};

	if (!allowed) return null;

	return (
		<>
			<PageToolbar
				title={tr({ id: "bank.title" })}
				showDelete={selectedIds.length}
				handleDelete={() => deleteIds(selectedIds)}
				customBtns={[
					{
						label: tr({ id: "bank.generateBatch" }),
						icon: <CasinoIcon sx={{ mr: 0.5 }} />,
						fn: () => setDialog("generate"),
					},
					{
						label: tr({ id: "bank.import" }),
						icon: <UploadIcon sx={{ mr: 0.5 }} />,
						fn: () => setDialog("import"),
						color: "inherit",
					},
					{
						label: tr({ id: "bank.reclassify" }),
						icon: <RuleIcon sx={{ mr: 0.5 }} />,
						fn: reclassify,
						color: "inherit",
					},
				]}
			/>
			<mui.Paper
				component="main"
				sx={{ height: "calc(100vh - 64px - 48px)", pt: 0, pb: 4, px: 2 }}>
				<mui.Stack
					direction="row"
					spacing={2}
					useFlexGap
					flexWrap="wrap"
					alignItems="center"
					sx={{ py: 1.5 }}>
					<mui.TextField
						select
						size="small"
						label={tr({ id: "questions.difficulty" })}
						value={difficulty}
						onChange={(e) => setDifficulty(e.target.value)}
						sx={{ minWidth: 180 }}>
						<mui.MenuItem value="">{tr({ id: "bank.anyDifficulty" })}</mui.MenuItem>
						{[...new Set([...BANK_TAGS, ...Object.keys(stats)])].map((d) => (
							<mui.MenuItem key={d} value={d}>
								{difficultyLabel(tr, d)}
							</mui.MenuItem>
						))}
					</mui.TextField>
					<mui.FormControlLabel
						control={
							<mui.Switch checked={unusedOnly} onChange={(e) => setUnusedOnly(e.target.checked)} />
						}
						label={tr({ id: "bank.unusedOnly" })}
					/>
					<mui.Box sx={{ flex: 1 }} />
					{Object.entries(stats).map(([key, value]) => (
						<mui.Chip
							key={key}
							size="small"
							variant="outlined"
							label={`${difficultyLabel(tr, key)}: ${tr({ id: "bank.statsLine" }, { total: value.total, unused: value.unused })}`}
						/>
					))}
				</mui.Stack>
				<DataTable
					rows={rows}
					columns={columns}
					onSelectionModelChange={(ids) => setSelectedIds(ids)}
					loading={loading}
					onRefresh={refetch}
				/>
			</mui.Paper>
			<BankGenerateDialog open={dialog === "generate"} close={() => setDialog("")} onDone={refetch} />
			<BankImportDialog open={dialog === "import"} close={() => setDialog("")} onDone={refetch} />
			<BankPreviewDialog
				open={dialog === "preview"}
				close={() => setDialog("")}
				bankId={previewId}
			/>
		</>
	);
};

QuestionBank.wName = "QuestionBank";

export default QuestionBank;
