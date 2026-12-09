import { api } from "./commons";
import { SERVICE_API } from "../config/env";

// A round's roster: teams added to a round WITHOUT a match (team-manager
// controllers/roundTeams.js, SUPERADMIN ONLY). Each call resolves to
// {roster: [ids], in_matches: [ids], team_ids: [ids]} and throws on failure.
const url = (roundId) => `${SERVICE_API}/round/${roundId}/teams`;

export const apiGetRoundTeams = (roundId) => api.get(url(roundId));

/** Also answers `skipped_staff`: names of staff accounts left out. */
export const apiAddRoundTeams = (roundId, teamIds) => api.post(url(roundId), { team_ids: teamIds });

export const apiRemoveRoundTeams = (roundId, teamIds) =>
	api.delete(url(roundId), { data: { team_ids: teamIds } });
