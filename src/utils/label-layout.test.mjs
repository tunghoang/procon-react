// node src/utils/label-layout.test.mjs
import assert from "node:assert/strict";
import { labelCandidates, placeLabels } from "./label-layout.js";

const measure = (text) => text.length * 6; // 6 px per character
const opts = { fontSize: 10, markerRadius: 7, measure, pad: 1 };
const boxes = (layout, items) =>
	items
		.filter((it) => layout.get(it.key))
		.map((it) => {
			const p = layout.get(it.key);
			const c = labelCandidates({ x: it.x, y: it.y, width: measure(it.text) + 2, fontSize: 10, markerRadius: 7 })
				.find((k) => k.side === p.side);
			return c.box;
		});
const overlap = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

// Alone: the label goes below its marker, centred.
{
	const layout = placeLabels([{ key: 1, x: 100, y: 100, text: "Huế" }], opts);
	assert.deepEqual(layout.get(1), { x: 100, y: layout.get(1).y, anchor: "middle", side: "below" });
	assert.ok(layout.get(1).y > 107);
}

// Two close spots side by side ("Sơn La" / "Điện Biên Phủ"): the second label
// moves instead of overlapping, and no label covers the other marker.
{
	const items = [
		{ key: "a", x: 100, y: 100, text: "Điện Biên Phủ" },
		{ key: "b", x: 130, y: 100, text: "Sơn La" },
	];
	const layout = placeLabels(items, opts);
	assert.ok(layout.get("a") && layout.get("b"));
	const [ba, bb] = boxes(layout, items);
	assert.ok(!overlap(ba, bb));
	assert.notEqual(layout.get("a").side === "below" && layout.get("b").side === "below", true);
}

// A crowded cluster: every shown label is overlap-free; the rest are hidden.
{
	const items = [];
	for (let i = 0; i < 9; i++) {
		items.push({ key: i, x: 100 + (i % 3) * 18, y: 100 + Math.floor(i / 3) * 16, text: "Nam Định" });
	}
	const layout = placeLabels(items, opts);
	const shown = boxes(layout, items);
	for (let i = 0; i < shown.length; i++) {
		for (let j = i + 1; j < shown.length; j++) assert.ok(!overlap(shown[i], shown[j]));
	}
	assert.ok([...layout.values()].some((v) => v === null), "some labels must be hidden");
	assert.ok([...layout.values()].some((v) => v !== null), "some labels must be shown");
	// Deterministic.
	assert.deepEqual([...placeLabels(items, opts)], [...layout]);
}

// Bounds: a label that would leave the board is moved (or hidden), never cut.
{
	const layout = placeLabels([{ key: 1, x: 20, y: 100, text: "TP. Hồ Chí Minh" }], {
		...opts,
		bounds: { width: 300, height: 300 },
	});
	const p = layout.get(1);
	assert.ok(p && p.anchor === "start", "near the left edge it goes right");
}

console.log("label-layout.test.mjs: OK");
