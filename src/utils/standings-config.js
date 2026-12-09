import { DEFAULT_CONFIG } from "./group-standings";

/**
 * The round standings' scoring knobs (coefficients, ladder, DNP rule), saved
 * in this browser by the standings page and read by the draw dialog's
 * "Xếp theo kết quả", so both rank teams the same way.
 */
export const STANDINGS_CFG_KEY = "hexudon.standings.cfg";

export const loadStandingsConfig = () => {
	try {
		const saved = JSON.parse(localStorage.getItem(STANDINGS_CFG_KEY) || "{}");
		return {
			...DEFAULT_CONFIG,
			...saved,
			coefs: Array.isArray(saved.coefs) ? saved.coefs : DEFAULT_CONFIG.coefs,
		};
	} catch {
		return { ...DEFAULT_CONFIG };
	}
};
