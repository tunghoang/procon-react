import assert from "node:assert/strict";
import { parseInline, parseMarkdown, safeHref } from "./mini-markdown.js";

assert.deepEqual(parseInline("run `a b` then **now** see [docs](/docs)."), [
	{ t: "text", text: "run " },
	{ t: "code", text: "a b" },
	{ t: "text", text: " then " },
	{ t: "b", text: "now" },
	{ t: "text", text: " see " },
	{ t: "a", text: "docs", href: "/docs" },
	{ t: "text", text: "." },
]);
assert.deepEqual(parseInline("plain"), [{ t: "text", text: "plain" }]);

assert.equal(safeHref("https://x.y/z"), "https://x.y/z");
assert.equal(safeHref("/timesync.cmd"), "/timesync.cmd");
assert.equal(safeHref("javascript:alert(1)"), null);
assert.equal(safeHref("//evil.example"), null);

const md = [
	"# Title",
	"",
	"Intro line one",
	"continues here.",
	"",
	"## Steps",
	"1. First",
	"2. Second",
	"   wraps.",
	"- a",
	"- b, or:",
	"  - Win: `x`",
	"  - Linux: `y`",
	"    more",
	"- c",
	"",
	"> Note one",
	"> more.",
	"",
	"```bash",
	"curl -k https://x",
	"",
	"echo ok",
	"```",
	"After code.",
].join("\r\n");
assert.deepEqual(parseMarkdown(md), [
	{ type: "h", level: 1, text: "Title" },
	{ type: "p", text: "Intro line one continues here." },
	{ type: "h", level: 2, text: "Steps" },
	{ type: "ol", items: [{ text: "First" }, { text: "Second wraps." }] },
	{
		type: "ul",
		items: [
			{ text: "a" },
			{ text: "b, or:", sub: { type: "ul", items: [{ text: "Win: `x`" }, { text: "Linux: `y` more" }] } },
			{ text: "c" },
		],
	},
	{ type: "quote", text: "Note one more." },
	{ type: "code", lang: "bash", text: "curl -k https://x\n\necho ok" },
	{ type: "p", text: "After code." },
]);
assert.deepEqual(parseMarkdown(""), []);

console.log("mini-markdown: ok");
