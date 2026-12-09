import { api, getError, showMessage } from "./commons";
import { SERVICE_API } from "../config/env";

// Question bank on the team-manager (SUPERADMIN ONLY): boards generated or
// imported ahead of the event, cut into questions on match day.
// controllers/bank.js + POST /question/from-bank.
const BANK_URL = SERVICE_API + "/bank";

/** Tolerate both an already-unwrapped array and a {count, data} envelope. */
const asList = (result) =>
	Array.isArray(result) ? result : Array.isArray(result?.data) ? result.data : [];

/** Boards without their board JSON: [{id, name, difficulty, width, ..., used_count}]. */
export const apiBankList = async (params = {}) => {
	try {
		return asList(await api.get(BANK_URL, { params }));
	} catch (e) {
		if (!e.handled) showMessage(getError(e), "error");
		return [];
	}
};

/** {difficulty: {total, unused}} */
export const apiBankStats = async () => {
	try {
		return (await api.get(`${BANK_URL}/stats`)) || {};
	} catch {
		return {};
	}
};

/** One stored board with `board` parsed. Throws (the caller shows why). */
export const apiBankItem = (id) => api.get(`${BANK_URL}/${id}`);

/**
 * Generate `count` boards. Resolves to the server's body for 201 AND 207
 * (partial: `failed` lists the boards the generator gave up on); throws
 * otherwise.
 */
export const apiBankGenerate = async ({ difficulty, count, seed, name_prefix, note }) => {
	try {
		return await api.post(`${BANK_URL}/generate`, {
			difficulty,
			count,
			...(seed === "" || seed === null || seed === undefined ? {} : { seed: Number(seed) }),
			...(name_prefix ? { name_prefix } : {}),
			...(note ? { note } : {}),
		});
	} catch (e) {
		const data = e.response?.data;
		if (e.response?.status === 502 && data) return data;
		throw e;
	}
};

/** All-or-nothing import of /game/init payloads. Throws with the bad entry named. */
export const apiBankImport = (boards, defaults = {}) =>
	api.post(`${BANK_URL}/import`, { boards, ...defaults });

export const apiBankUpdate = (id, fields) => api.put(`${BANK_URL}/${id}`, fields);

/** Re-tag every board against the difficulty table: {total, updated, unchanged, unclassified}. */
export const apiBankReclassify = () => api.post(`${BANK_URL}/reclassify`, {});

export const apiBankBulkDelete = (ids) => api.post(`${BANK_URL}/bulk-delete`, { ids });

/**
 * POST /question/from-bank. Resolves to the created body; throws with the
 * server's reason (bulk-create's, e.g. a refused board or a duplicate name).
 */
export const apiQuestionsFromBank = (payload) =>
	api.post(`${SERVICE_API}/question/from-bank`, payload);
