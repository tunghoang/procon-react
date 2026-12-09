/**
 * Place map labels (city names under spots) so that none overlaps another
 * label or another spot's marker. Greedy and deterministic: labels are placed
 * top-to-bottom, left-to-right; each tries a fixed list of positions around
 * its marker (below first -- where it always used to be -- then above, right,
 * left, then shifted below/above) and takes the first one that is free and
 * inside the board. A label with no free position is HIDDEN; the board shows
 * it on hover instead.
 *
 * Pure: the text width comes from `measure(text)`, so the browser can pass a
 * canvas measurer and the tests a fixed-width one.
 */

/** Axis-aligned boxes {x0, y0, x1, y1} overlap (touching edges do not). */
const overlaps = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/**
 * The candidate positions of one label, best first.
 * Each: {x, y (baseline), anchor ("start" | "middle" | "end"), box}.
 */
export const labelCandidates = ({ x, y, width, fontSize, markerRadius }) => {
	const gap = fontSize * 0.15;
	const ascent = fontSize * 0.85;
	const descent = fontSize * 0.25;
	const boxOf = (tx, baseline, anchor) => {
		const x0 = anchor === "start" ? tx : anchor === "end" ? tx - width : tx - width / 2;
		return { x0, y0: baseline - ascent, x1: x0 + width, y1: baseline + descent };
	};
	const below = y + markerRadius + gap + ascent;
	const above = y - markerRadius - gap - descent;
	const middle = y + (ascent - descent) / 2;
	const shift = markerRadius * 0.6;
	return [
		["below", x, below, "middle"],
		["above", x, above, "middle"],
		["right", x + markerRadius + gap, middle, "start"],
		["left", x - markerRadius - gap, middle, "end"],
		["below-right", x - shift, below, "start"],
		["below-left", x + shift, below, "end"],
		["above-right", x - shift, above, "start"],
		["above-left", x + shift, above, "end"],
	].map(([side, tx, baseline, anchor]) => ({
		side,
		x: tx,
		y: baseline,
		anchor,
		box: boxOf(tx, baseline, anchor),
	}));
};

/**
 * @param {Array<{key, x, y, text}>} items  marker centres and label texts
 * @param {object} opts
 * @param {number} opts.fontSize
 * @param {number} opts.markerRadius        radius of every marker (spot circle)
 * @param {(text: string) => number} opts.measure  text width at fontSize
 * @param {{width: number, height: number}} [opts.bounds]  labels stay inside
 * @param {number} [opts.pad]               extra space kept around each label
 * @returns {Map<key, {x, y, anchor, side} | null>}  null = hidden
 */
export const placeLabels = (items, { fontSize, markerRadius, measure, bounds, pad = 1 }) => {
	const markers = items.map((it) => ({
		key: it.key,
		box: {
			x0: it.x - markerRadius,
			y0: it.y - markerRadius,
			x1: it.x + markerRadius,
			y1: it.y + markerRadius,
		},
	}));
	const placed = [];
	const out = new Map();
	const order = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
	for (const it of order) {
		const width = measure(String(it.text)) + 2 * pad;
		const candidates = labelCandidates({ x: it.x, y: it.y, width, fontSize, markerRadius });
		const fits = (c) => {
			const box = { x0: c.box.x0 - pad, y0: c.box.y0 - pad, x1: c.box.x1 + pad, y1: c.box.y1 + pad };
			if (
				bounds &&
				(box.x0 < 0 || box.y0 < 0 || box.x1 > bounds.width || box.y1 > bounds.height)
			) {
				return false;
			}
			if (placed.some((p) => overlaps(box, p))) return false;
			return !markers.some((m) => m.key !== it.key && overlaps(box, m.box));
		};
		const pick = candidates.find(fits);
		if (pick) {
			placed.push(pick.box);
			out.set(it.key, { x: pick.x, y: pick.y, anchor: pick.anchor, side: pick.side });
		} else {
			out.set(it.key, null);
		}
	}
	return out;
};
