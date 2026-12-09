import * as mui from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import { useIntl } from "react-intl";
import { nextPoolLabel, ruleSlots } from "../utils/advance-format";

/** Pool letters offered when a source round has no saved draw yet. */
const FALLBACK_POOLS = ["A", "B", "C", "D", "E", "F"];

/**
 * The "Xếp theo kết quả" dynamic form: one block per new pool, one row per
 * source = "ranks from..to of these pools of that earlier round". Pure UI over
 * `rules` ([{pool, rules: [{round, pools, from, to}]}], utils/advance-format.js);
 * every change goes straight to `onChange` with a new array.
 *
 * @param position   this round's position in the tournament (rows may only
 *                   read rounds 1..position-1)
 * @param tourRounds the tournament's rounds by position (index 0 = round 1)
 * @param srcPools   {position: ["A", "B"...]} pool letters of each earlier
 *                   round's saved draw
 */
const AdvanceForm = ({ rules, onChange, position, tourRounds, srcPools, disabled }) => {
	const { formatMessage: tr } = useIntl();
	const earlier = Array.from({ length: Math.max(0, position - 1) }, (_, i) => i + 1);
	const roundName = (pos) => tourRounds[pos - 1]?.name || tr({ id: "draw.advance.roundN" }, { n: pos });
	const poolsOf = (pos) => (srcPools[pos]?.length ? srcPools[pos] : FALLBACK_POOLS);

	const setPool = (pi, patch) => onChange(rules.map((p, i) => (i === pi ? { ...p, ...patch } : p)));
	const setRow = (pi, ri, patch) =>
		setPool(pi, { rules: rules[pi].rules.map((r, j) => (j === ri ? { ...r, ...patch } : r)) });
	const addRow = (pi) => {
		const last = rules[pi].rules[rules[pi].rules.length - 1];
		const round = last?.round || position - 1;
		setPool(pi, { rules: [...rules[pi].rules, { round, pools: [], from: 1, to: 1 }] });
	};
	const removeRow = (pi, ri) => setPool(pi, { rules: rules[pi].rules.filter((_, j) => j !== ri) });
	const addPool = () =>
		onChange([...rules, { pool: nextPoolLabel(rules), rules: [{ round: position - 1, pools: [], from: 1, to: 1 }] }]);
	const removePool = (pi) => onChange(rules.filter((_, i) => i !== pi));

	return (
		<mui.Stack spacing={1.5}>
			{rules.map((p, pi) => {
				const count = p.rules.reduce((n, r) => n + ruleSlots(r).length, 0);
				return (
					<mui.Paper key={pi} variant="outlined" sx={{ p: 1.5 }}>
						<mui.Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }}>
							<mui.Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
								{tr({ id: "standings.group" }, { g: p.pool })}
							</mui.Typography>
							<mui.Chip size="small" label={tr({ id: "draw.form.count" }, { n: count })} />
							<mui.Box sx={{ flex: 1 }} />
							<mui.Tooltip title={tr({ id: "draw.form.removePool" })}>
								<span>
									<mui.IconButton size="small" disabled={disabled} onClick={() => removePool(pi)}>
										<DeleteOutlineIcon fontSize="small" />
									</mui.IconButton>
								</span>
							</mui.Tooltip>
						</mui.Stack>
						<mui.Stack spacing={1}>
							{p.rules.map((r, ri) => (
								<mui.Stack key={ri} direction="row" spacing={1.5} alignItems="center" useFlexGap flexWrap="wrap">
									<mui.TextField
										select
										size="small"
										label={tr({ id: "draw.form.round" })}
										value={earlier.includes(Number(r.round)) ? Number(r.round) : ""}
										disabled={disabled}
										onChange={(e) => setRow(pi, ri, { round: Number(e.target.value), pools: [] })}
										sx={{ minWidth: 220 }}>
										{earlier.map((pos) => (
											<mui.MenuItem key={pos} value={pos}>
												V{pos} – {roundName(pos)}
											</mui.MenuItem>
										))}
									</mui.TextField>
									<mui.ToggleButtonGroup
										size="small"
										color="primary"
										value={r.pools}
										disabled={disabled}
										onChange={(e, v) => {
											const order = poolsOf(Number(r.round));
											setRow(pi, ri, { pools: [...v].sort((a, b) => order.indexOf(a) - order.indexOf(b)) });
										}}
										aria-label={tr({ id: "draw.form.pools" })}>
										{poolsOf(Number(r.round)).map((l) => (
											<mui.ToggleButton
												key={l}
												value={l}
												sx={{ px: 1.5, py: 0.5, "&.Mui-selected": { fontWeight: 700 } }}>
												{l}
											</mui.ToggleButton>
										))}
									</mui.ToggleButtonGroup>
									<mui.TextField
										size="small"
										type="number"
										label={tr({ id: "draw.form.from" })}
										value={r.from}
										disabled={disabled}
										onChange={(e) => setRow(pi, ri, { from: e.target.value === "" ? "" : Number(e.target.value) })}
										inputProps={{ min: 1 }}
										sx={{ width: 90 }}
									/>
									<mui.TextField
										size="small"
										type="number"
										label={tr({ id: "draw.form.to" })}
										value={r.to}
										disabled={disabled}
										onChange={(e) => setRow(pi, ri, { to: e.target.value === "" ? "" : Number(e.target.value) })}
										inputProps={{ min: 1 }}
										sx={{ width: 90 }}
									/>
									<mui.Typography variant="body2" color="text.secondary">
										= {tr({ id: "draw.form.count" }, { n: ruleSlots(r).length })}
									</mui.Typography>
									<mui.Tooltip title={tr({ id: "draw.form.removeSource" })}>
										<span>
											<mui.IconButton size="small" disabled={disabled} onClick={() => removeRow(pi, ri)}>
												<DeleteOutlineIcon fontSize="small" />
											</mui.IconButton>
										</span>
									</mui.Tooltip>
								</mui.Stack>
							))}
							<mui.Box>
								<mui.Button size="small" startIcon={<AddIcon />} disabled={disabled} onClick={() => addRow(pi)}>
									{tr({ id: "draw.form.addSource" })}
								</mui.Button>
							</mui.Box>
						</mui.Stack>
					</mui.Paper>
				);
			})}
			<mui.Box>
				<mui.Button variant="outlined" size="small" startIcon={<AddIcon />} disabled={disabled} onClick={addPool}>
					{tr({ id: "draw.form.addPool" })}
				</mui.Button>
			</mui.Box>
		</mui.Stack>
	);
};

export default AdvanceForm;
