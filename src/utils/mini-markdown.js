/**
 * A deliberately small Markdown subset for the /tutorials page (no dependency,
 * no innerHTML: the page renders the returned tree as React elements).
 *
 * Blocks: `#`..`###` headings, paragraphs, `-` / `*` lists, `1.` lists (a line
 * indented under an item continues it), fenced ``` code, `>` notes.
 * Inline: `code`, **bold**, [text](url).
 */

/** Inline text -> [{t: "text"|"code"|"b"|"a", text, href?}]. */
export const parseInline = (src) => {
	const out = [];
	const re = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
	let last = 0;
	let m;
	while ((m = re.exec(src)) !== null) {
		if (m.index > last) out.push({ t: "text", text: src.slice(last, m.index) });
		if (m[1] !== undefined) out.push({ t: "code", text: m[1] });
		else if (m[2] !== undefined) out.push({ t: "b", text: m[2] });
		else out.push({ t: "a", text: m[3], href: m[4] });
		last = re.lastIndex;
	}
	if (last < src.length) out.push({ t: "text", text: src.slice(last) });
	return out;
};

/** Only http(s), mailto and site-relative links are rendered as links. */
export const safeHref = (href) =>
	/^(https?:\/\/|mailto:|\/(?!\/)|#)/i.test(href) ? href : null;

/** Markdown -> blocks: {type: "h", level, text} | {type: "p"|"quote", text} |
 *  {type: "ul"|"ol", items: [text]} | {type: "code", lang, text}. */
export const parseMarkdown = (src) => {
	const lines = String(src ?? "").replace(/\r\n?/g, "\n").split("\n");
	const blocks = [];
	let para = null; // open paragraph / quote / list
	const close = () => {
		para = null;
	};
	for (let i = 0; i < lines.length; i += 1) {
		const line = lines[i];
		const fence = line.match(/^```\s*(\S*)\s*$/);
		if (fence) {
			close();
			const body = [];
			i += 1;
			while (i < lines.length && !/^```\s*$/.test(lines[i])) {
				body.push(lines[i]);
				i += 1;
			}
			blocks.push({ type: "code", lang: fence[1] || "", text: body.join("\n") });
			continue;
		}
		if (/^\s*$/.test(line)) {
			close();
			continue;
		}
		const h = line.match(/^(#{1,3})\s+(.*)$/);
		if (h) {
			close();
			blocks.push({ type: "h", level: h[1].length, text: h[2].trim() });
			continue;
		}
		const ul = line.match(/^[-*]\s+(.*)$/);
		const ol = line.match(/^\d+[.)]\s+(.*)$/);
		if (ul || ol) {
			const type = ul ? "ul" : "ol";
			if (!para || para.type !== type) {
				para = { type, items: [] };
				blocks.push(para);
			}
			para.items.push((ul || ol)[1].trim());
			continue;
		}
		const q = line.match(/^>\s?(.*)$/);
		if (q) {
			if (!para || para.type !== "quote") {
				para = { type: "quote", text: q[1].trim() };
				blocks.push(para);
			} else para.text += " " + q[1].trim();
			continue;
		}
		// Continuation: an indented line under a list item, or more paragraph text.
		if (para && (para.type === "ul" || para.type === "ol") && /^\s+\S/.test(line)) {
			para.items[para.items.length - 1] += " " + line.trim();
			continue;
		}
		if (para && (para.type === "p" || para.type === "quote")) {
			para.text += " " + line.trim();
			continue;
		}
		para = { type: "p", text: line.trim() };
		blocks.push(para);
	}
	return blocks;
};
