import { api } from "./commons";
import { SERVICE_API } from "../config/env";

// The draw of a round ("bốc thăm chia bảng") on the team-manager,
// SUPERADMIN ONLY: controllers/draw.js. Every call throws on failure; the
// dialog shows getError(e).
const drawUrl = (roundId) => `${SERVICE_API}/round/${roundId}/draw`;

/** {round_id, meta, pools: [{pool, teams: [...]}], pool_matches: [...]} */
export const apiGetDraw = (roundId) => api.get(drawUrl(roundId));

/**
 * Draw without storing: {team_ids, pool_count, seed?, seeded_team_ids?,
 *   school_rule?: "ignore" | "spread" | "separate"} (400 if "separate" cannot hold)
 * -> {seed, pools: [{pool, team_ids, seeded_ids}], order: [{team_id, pool, seeded}]}
 */
export const apiPreviewDraw = (roundId, body) => api.post(`${drawUrl(roundId)}/preview`, body);

/** Store a layout: {pools: [{pool, team_ids, seeded_ids}], meta}. */
export const apiSaveDraw = (roundId, body) => api.put(drawUrl(roundId), body);

export const apiDeleteDraw = (roundId) => api.delete(drawUrl(roundId));

/**
 * One match per pool. Answers 200 or 207 (some pools refused) -- both 2xx, so
 * both resolve -- with {created, synced, untouched, refused}.
 */
export const apiCreatePoolMatches = (roundId, body) =>
	api.post(`${drawUrl(roundId)}/matches`, body);
