import { Box, Tooltip, Typography } from "@mui/material";
import { useEffect, useState } from "react";
import { useIntl } from "react-intl";
import { offsetMessage, serverNow, skewLevel } from "../utils/server-clock";
import { useServerClock } from "../utils/use-server-clock";

// Vietnam time, whatever time zone the viewing machine is set to.
const CLOCK_FORMAT = new Intl.DateTimeFormat("en-GB", {
	timeZone: "Asia/Ho_Chi_Minh",
	hour: "2-digit",
	minute: "2-digit",
	second: "2-digit",
	hour12: false,
});

/**
 * The SERVER's clock (GMT+7), not this machine's: match times come from the
 * server, and the contest LAN has no internet, so a contestant's clock may be
 * off. (This used to be the time.is widget, which needs the internet.) The
 * offset is measured against /question/time; yellow when this machine is 1-2 s
 * off, red beyond 2 s (as the navbar ping), and the tooltip says by how much.
 */
export const TimeIs = ({ sx }) => {
	const { formatMessage: tr } = useIntl();
	const clock = useServerClock();
	const [now, setNow] = useState(serverNow);
	useEffect(() => {
		const timer = setInterval(() => setNow(serverNow()), 250);
		return () => clearInterval(timer);
	}, []);
	// Re-read right away when a measurement lands instead of on the next tick.
	useEffect(() => setNow(serverNow()), [clock]);

	const synced = clock.syncedAt !== null;
	const level = synced ? skewLevel(clock.offsetMs) : "ok";
	const msg = offsetMessage(clock.offsetMs);
	const tooltip = synced
		? `${tr({ id: "clock.server" })} ${tr({ id: msg.id }, msg.values)}`
		: tr({ id: "clock.notSynced" });

	return (
		<Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", ...sx }}>
			<Tooltip title={tooltip}>
				<Typography
					variant="h5"
					sx={{
						fontWeight: "bold",
						fontSize: "18px !important",
						letterSpacing: 2,
						color: { ok: "text.primary", warn: "warning.main", bad: "error.main" }[level],
						opacity: synced ? 0.9 : 0.5,
						whiteSpace: "nowrap",
						fontVariantNumeric: "tabular-nums",
					}}>
					{CLOCK_FORMAT.format(new Date(now))}
				</Typography>
			</Tooltip>
		</Box>
	);
};
