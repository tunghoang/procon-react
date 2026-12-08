// node src/utils/region-border.test.mjs
import assert from "node:assert/strict";
import {
	edgeCorners,
	hexLayout,
	neighborCell,
	regionBorder,
	rowColOf,
} from "../components/procon26/game-handler.js";

const W = 8;
const H = 6;
const layout = hexLayout(10);
const centerOf = (cell) => {
	const [row, col] = rowColOf(cell, W);
	return layout.center(row, col);
};
const key = ({ x, y }) => `${x.toFixed(3)},${y.toFixed(3)}`;
const edgeOf = (cell, d) => {
	const { x, y } = centerOf(cell);
	return edgeCorners(d)
		.map((i) => key(layout.corner(x, y, i)))
		.sort()
		.join(" ");
};

// The edge a cell draws toward direction d is EXACTLY the edge its neighbour
// draws back toward the opposite direction (d + 3) % 6 -- i.e. the direction
// codes, the corner numbering and the even-row shift all agree.
let checked = 0;
for (let cell = 0; cell < W * H; cell += 1) {
	for (let d = 0; d < 6; d += 1) {
		const nb = neighborCell(W, H, cell, d);
		if (nb === null) continue;
		assert.equal(edgeOf(cell, d), edgeOf(nb, (d + 3) % 6), `cell ${cell} dir ${d}`);
		checked += 1;
	}
}
assert.ok(checked > 200);

// A single cell is outlined on all six sides; two neighbours share no edge.
const single = regionBorder({ map: { width: W, height: H, highlight_cells: [17] } });
assert.deepEqual(single, [{ pos: 17, edges: [0, 1, 2, 3, 4, 5] }]);
const pair = regionBorder({ map: { width: W, height: H, highlight_cells: [17, 18] } });
assert.deepEqual(pair, [
	{ pos: 17, edges: [0, 1, 3, 4, 5] }, // 18 is to its right (R = 2)
	{ pos: 18, edges: [0, 1, 2, 3, 4] }, // 17 is to its left (L = 5)
]);
// Off-board sides count as outside.
assert.deepEqual(regionBorder({ map: { width: W, height: H, highlight_cells: [0] } })[0].edges, [0, 1, 2, 3, 4, 5]);

// A given highlight_border wins and is passed through (bad codes dropped).
assert.deepEqual(
	regionBorder({
		map: { width: W, height: H, highlight_cells: [1], highlight_border: [{ pos: 3, edges: [2, 9] }] },
	}),
	[{ pos: 3, edges: [2] }],
);
// Nothing to draw.
assert.equal(regionBorder({ map: { width: W, height: H, cells: [] } }), null);
assert.equal(regionBorder(null), null);

console.log("region-border: all assertions passed");
