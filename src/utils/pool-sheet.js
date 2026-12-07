/**
 * The draw result as a sheet to paste into Excel / Google Sheets: one COLUMN
 * per pool, a header row ("Bảng A", "Bảng 1.1", ...) and the pool's teams
 * below it, shorter pools padded with empty cells.
 *
 * Copied as both text/plain (tab-separated -- what every spreadsheet reads)
 * and text/html (a <table>, so Excel keeps the bold header and the borders).
 */

/**
 * Header text of one pool column. In `template`, `{pool}` is the pool's label
 * (A, B, ...) and `{n}` its 1-based position (1, 2, ...): "Bảng 1.{n}" gives
 * "Bảng 1.1", "Bảng 1.2", ...
 */
export const poolHeader = (template, pool, index) =>
	String(template ?? "")
		.replaceAll("{pool}", String(pool))
		.replaceAll("{n}", String(index + 1));

/** Header row + body rows (strings), one column per pool. */
export const poolSheetRows = (pools, nameOf, template = "Bảng {pool}") => {
	const head = pools.map((p, i) => poolHeader(template, p.pool, i));
	const cols = pools.map((p) => (p.team_ids || []).map((id) => String(nameOf(id) ?? "")));
	const height = cols.reduce((max, c) => Math.max(max, c.length), 0);
	const body = Array.from({ length: height }, (_, r) => cols.map((c) => c[r] ?? ""));
	return [head, ...body];
};

// A tab or newline inside a cell would split it into two cells / rows.
const tsvCell = (value) => String(value).replace(/[\t\r\n]+/g, " ");

const htmlCell = (value) =>
	String(value)
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");

/** {tsv, html} for the clipboard. */
export const poolSheet = (pools, nameOf, template) => {
	const [head, ...body] = poolSheetRows(pools, nameOf, template);
	const tsv = [head, ...body].map((row) => row.map(tsvCell).join("\t")).join("\n");
	const cell = "border:1px solid #000;padding:2px 6px";
	const html =
		'<table style="border-collapse:collapse">' +
		`<tr>${head.map((h) => `<th style="${cell};font-weight:bold;text-align:left">${htmlCell(h)}</th>`).join("")}</tr>` +
		body
			.map((row) => `<tr>${row.map((v) => `<td style="${cell}">${htmlCell(v)}</td>`).join("")}</tr>`)
			.join("") +
		"</table>";
	return { tsv, html };
};

/**
 * Put the sheet on the clipboard. Rich (html + text) where the async
 * Clipboard API allows it, plain text otherwise, and a textarea +
 * execCommand("copy") fallback for a page served over plain http, where
 * `navigator.clipboard` does not exist at all.
 */
export const copySheet = async ({ tsv, html }) => {
	if (typeof navigator !== "undefined" && navigator.clipboard) {
		try {
			if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
				await navigator.clipboard.write([
					new ClipboardItem({
						"text/plain": new Blob([tsv], { type: "text/plain" }),
						"text/html": new Blob([html], { type: "text/html" }),
					}),
				]);
				return true;
			}
			await navigator.clipboard.writeText(tsv);
			return true;
		} catch {
			/* fall through to the textarea */
		}
	}
	const area = document.createElement("textarea");
	area.value = tsv;
	area.setAttribute("readonly", "");
	area.style.position = "fixed";
	area.style.opacity = "0";
	document.body.appendChild(area);
	area.select();
	let ok = false;
	try {
		ok = document.execCommand("copy");
	} finally {
		document.body.removeChild(area);
	}
	return ok;
};
