// @vitest-environment node
import { createContext, runInContext } from 'node:vm';
import { build } from 'vite';
import { beforeAll, expect, it } from 'vitest';
import type { CartesianScene, PuzzleScene } from '@belle-puzzles/solver';
import type { Puzzle } from '../src/solvers/penpa/penpa';
import type { DrawScene } from '../src/solvers/penpaRenderer';
import { penpaAssets } from '../penpa-assets';

let vendor: string;
let bridge: string;

beforeAll(async () => {
	const result = await build({
		configFile: false,
		publicDir: false,
		logLevel: 'silent',
		plugins: [penpaAssets()],
		build: { write: false, rolldownOptions: { input: [] } },
	});
	if (Array.isArray(result) || !('output' in result)) {
		throw new Error('Expected one Vite build output');
	}
	const base = 'solver-assets/penpa/';
	const scripts = result.output.find((entry) =>
		entry.fileName.startsWith(`${base}vendor/`)
	);
	const entry = result.output.find(
		(entry) => entry.fileName === `${base}bridge.js`
	);
	const host = result.output.find(
		(entry) => entry.fileName === `${base}host.html`
	);
	if (
		scripts?.type !== 'asset' ||
		entry?.type !== 'chunk' ||
		host?.type !== 'asset'
	) {
		throw new Error('Missing Penpa assets');
	}
	expect(host.source).toContain(`src="/${scripts.fileName}"`);
	expect(host.source).toContain('src="bridge.js" type="module"');
	vendor = String(scripts.source);
	bridge = entry.code;
});

// Use Penpa's actual point tables, frame construction and layer storage.
// Only the DOM and rasterization need stand-ins.
async function renderBoard(scene: PuzzleScene) {
	const host: { Penpa?: Window['Penpa']; renderScene?: DrawScene } = {};
	const context = createContext({
		window: host,
		CanvasRenderingContext2D: class {},
		document: {
			getElementById: () => ({
				value: '0',
				style: {},
				getContext: () => ({ scale() {} }),
				toBlob: (callback: BlobCallback) => callback(new Blob()),
			}),
		},
	});
	runInContext(vendor, context);
	runInContext(bridge, context);
	if (!host.Penpa || !host.renderScene) {
		throw new Error('Penpa did not initialize');
	}
	let board: Puzzle | undefined;
	const { setPuzzle } = host.Penpa;
	host.Penpa.setPuzzle = (puzzle) => {
		setPuzzle(puzzle);
		board = puzzle;
		puzzle.flushcanvas = () => {};
		puzzle.draw = () => {};
	};
	await host.renderScene(scene, 1);
	if (!board) {
		throw new Error('No board was rendered');
	}
	return board;
}

async function render(marks: CartesianScene['marks']) {
	const { pu_q } = await renderBoard({
		type: 'square',
		cells: [
			{ x: 0, y: 0 },
			{ x: 1, y: 0 },
		],
		marks,
	});
	return { numbers: pu_q.number, symbols: pu_q.symbol, line: pu_q.line };
}

it('masks a tall square grid and shades the hole but not the open notch', async () => {
	const cells = ['#.#', '#.#', '###', '#.#', '###'].flatMap((row, j) =>
		[...row].flatMap((cell, i) =>
			cell === '#' ? [{ x: i - 3, y: j - 5 }] : []
		)
	);
	const puzzle = await renderBoard({
		type: 'square',
		cells: cells.reverse(),
		marks: [],
	});
	// Seven slots per row including padding. The two open slots are 17 and 24.
	expect(puzzle.centerlist).toEqual([
		16, 18, 23, 25, 30, 31, 32, 37, 39, 44, 45, 46,
	]);
	expect(Object.entries(puzzle.pu_q.surface)).toEqual([['38', 4]]);
});

it('translates square marks and segment endpoints through the outer frame', async () => {
	const puzzle = await renderBoard({
		type: 'square',
		cells: [
			{ x: -2, y: -3 },
			{ x: -1, y: -3 },
		],
		marks: [
			{ kind: 'number', x: -3, y: -5, value: 1, layer: 'given' },
			{ kind: 'vertex-number', x: 0, y: -4, value: 2, layer: 'given' },
			{ kind: 'bar', x: -1, y: -5, vertical: true, layer: 'given' },
			{ kind: 'bar', x: -1, y: -5, vertical: false, layer: 'given' },
			{ kind: 'path', x: -3, y: -5, side: 'right', layer: 'answer' },
			{ kind: 'border', x: -3, y: -5, side: 'right', layer: 'given' },
			{
				kind: 'vertex-line',
				x: -2,
				y: -6,
				direction: 'down-right',
				layer: 'answer',
			},
		],
	});
	const [left, right] = puzzle.centerlist;
	const [nw, , se, sw] = puzzle.point[right].surround;
	const [top, bottom, west, east] = puzzle.point[right].neighbor;
	expect(Object.keys(puzzle.pu_q.number)).toEqual([`${left}`, `${se}`]);
	expect(Object.keys(puzzle.pu_q.line)).toEqual([
		`${top},${bottom}`,
		`${west},${east}`,
	]);
	expect(Object.keys(puzzle.pu_a.line)).toEqual([`${left},${right}`]);
	expect(Object.keys(puzzle.pu_q.lineE)).toEqual([`${nw},${sw}`]);
	expect(Object.keys(puzzle.pu_a.lineE)).toEqual([`${nw},${se}`]);
});

it('rejects invalid square cells, extents and out-of-bounds endpoints', async () => {
	for (const cells of [
		[],
		[{ x: 0.5, y: 0 }],
		[
			{ x: -100, y: 0 },
			{ x: 0, y: 0 },
		],
	]) {
		await expect(
			renderBoard({ type: 'square', cells, marks: [] })
		).rejects.toThrow(/Invalid square address|100 × 100/);
	}
	await expect(
		renderBoard({
			type: 'square',
			cells: [{ x: -1, y: 0 }],
			marks: [
				{ kind: 'path', x: -1, y: 1, side: 'right', layer: 'answer' },
			],
		})
	).rejects.toThrow('Mark outside Penpa grid.');
});

function sideAngle(puzzle: Puzzle) {
	const [key] = Object.keys(puzzle.pu_a.lineE);
	expect(puzzle.pu_a.lineE).toEqual({ [key]: 2 });
	expect(puzzle.pu_a_col.lineE[key]).toBeTruthy();
	const center = puzzle.point[puzzle.centerlist[0]];
	const [a, b] = key.split(',').map((id) => {
		expect(center.surround).toContain(Number(id));
		return puzzle.point[Number(id)];
	});
	const dx = (a.x + b.x) / 2 - center.x;
	const dy = (a.y + b.y) / 2 - center.y;
	return (Math.round((Math.atan2(dy, dx) * 180) / Math.PI) + 360) % 360;
}

// Angles of side midpoints clockwise from east, independent of Penpa's ID order.
it.each([...[300, 0, 60, 120, 180, 240].entries()])(
	'draws exterior hex side %i at %i degrees',
	async (side, angle) => {
		const at = { x: -2, y: -1 };
		const puzzle = await renderBoard({
			type: 'hexagonal',
			cells: [at],
			marks: [{ kind: 'cell-side', at, side, layer: 'answer' }],
		});
		expect(sideAngle(puzzle)).toBe(angle);
	}
);

it.each([
	[true, 0, 330],
	[true, 1, 90],
	[true, 2, 210],
	[false, 0, 270],
	[false, 1, 30],
	[false, 2, 150],
] as const)(
	'draws triangle up=%s side %i at %i degrees',
	async (up, side, angle) => {
		const at = { x: -1, y: -1, representative: { up } };
		const puzzle = await renderBoard({
			type: 'triangular',
			cells: [at],
			marks: [{ kind: 'cell-side', at, side, layer: 'answer' }],
		});
		expect(sideAngle(puzzle)).toBe(angle);
	}
);

it('draws a horizontal side along an enclosed missing up triangle', async () => {
	const cells = [
		[0, 0],
		[-1, 0],
		[-1, 1],
	].map(([x, y]) => ({ x, y, representative: { up: false } }));
	const puzzle = await renderBoard({
		type: 'triangular',
		cells,
		marks: [{ kind: 'cell-side', at: cells[2], side: 0, layer: 'answer' }],
	});
	const holes = Object.keys(puzzle.pu_q.surface).map(Number);
	expect(holes).toHaveLength(1);
	const edge = puzzle.point[holes[0]].surround.filter((id) =>
		puzzle.point[puzzle.centerlist[2]].surround.includes(id)
	);
	expect(Object.keys(puzzle.pu_a.lineE)).toEqual([
		edge.sort((a, b) => a - b).join(','),
	]);
});

it('shades only the enclosed gap in a ring of hexagons', async () => {
	const cells = [
		[1, 0],
		[0, 1],
		[-1, 1],
		[-1, 0],
		[0, -1],
		[1, -1],
	].map(([x, y]) => ({ x, y }));
	const puzzle = await renderBoard({
		type: 'hexagonal',
		cells,
		marks: [
			...cells.map((at, value) => ({
				kind: 'number' as const,
				layer: 'given' as const,
				at,
				value,
			})),
			{ kind: 'cell-side', at: cells[0], side: 4, layer: 'answer' },
		],
	});
	const holes = Object.keys(puzzle.pu_q.surface).map(Number);
	expect(holes).toHaveLength(1);
	expect(new Set(puzzle.point[holes[0]].adjacent)).toEqual(
		new Set(Object.keys(puzzle.pu_q.number).map(Number))
	);
	const edge = puzzle.point[holes[0]].surround.filter((id) =>
		puzzle.point[puzzle.centerlist[0]].surround.includes(id)
	);
	expect(Object.keys(puzzle.pu_a.lineE)).toEqual([
		edge.sort((a, b) => a - b).join(','),
	]);
});

it('draws one shared hex side and keeps numbered endpoints above paths', async () => {
	const left = { x: 0, y: 0 };
	const right = { x: 1, y: 0 };
	const puzzle = await renderBoard({
		type: 'hexagonal',
		cells: [right, left],
		marks: [
			{ kind: 'cell-side', at: left, side: 1, layer: 'answer' },
			{ kind: 'cell-side', at: right, side: 4, layer: 'answer' },
			{
				kind: 'circle',
				at: left,
				fill: 'white',
				value: 12,
				layer: 'given',
			},
			{ kind: 'corner-number', at: right, value: 3, layer: 'given' },
			{
				kind: 'cell-path',
				from: right,
				to: { ...left },
				layer: 'answer',
			},
		],
	});
	const [b, a] = puzzle.centerlist;
	expect(sideAngle(puzzle)).toBe(180);
	expect(puzzle.pu_a.line).toEqual({ [`${a},${b}`]: 2 });
	expect(puzzle.pu_a_col.line[`${a},${b}`]).toBeTruthy();
	expect(puzzle.pu_q.symbol[a]).toEqual([1, 'circle_L', 2]);
	expect(puzzle.pu_q.number[a]).toEqual(['12', 1, '6']);
	const corner = puzzle.corner_table[b][puzzle.point[b].surround[0]];
	expect(puzzle.pu_q.numberS[corner]).toEqual(['3', 1]);
});

it('matches both triangle sides to a room border and offsets clues from the path', async () => {
	const up = { x: 0, y: 0, representative: { up: true } };
	const down = { x: 0, y: 0, representative: { up: false } };
	const puzzle = await renderBoard({
		type: 'triangular',
		cells: [up, down],
		marks: [
			{ kind: 'cell-border', from: up, to: down, layer: 'given' },
			{ kind: 'cell-side', at: up, side: 0, layer: 'answer' },
			{ kind: 'cell-side', at: down, side: 2, layer: 'answer' },
			{ kind: 'cell-path', from: down, to: up, layer: 'answer' },
			{ kind: 'corner-number', at: up, value: 4, layer: 'given' },
			{ kind: 'corner-number', at: down, value: 2, layer: 'given' },
			{
				kind: 'circle',
				at: down,
				fill: 'black',
				value: 7,
				layer: 'given',
			},
		],
	});
	const [a, b] = puzzle.centerlist;
	expect(puzzle.pu_a.lineE).toEqual(puzzle.pu_q.lineE);
	expect(puzzle.pu_a.line).toEqual({ [`${a},${b}`]: 2 });
	expect(puzzle.pu_q.symbol[b]).toEqual([2, 'circle_L', 2]);
	expect(puzzle.pu_q.number[b]).toEqual(['7', 4, '6']);
	for (const id of [a, b]) {
		const center = puzzle.point[id];
		const corner = puzzle.corner_table[id][center.surround[0]];
		expect(puzzle.point[corner].y).toBeLessThan(center.y);
		expect(puzzle.pu_q.numberS[corner]).toEqual([id === a ? '4' : '2', 1]);
	}
});

it('distinguishes opposite triangles at the same coordinates and resolves borders by value', async () => {
	const [up, down] = [true, false].map((up) => ({
		x: -1,
		y: -1,
		representative: { up },
	}));
	const puzzle = await renderBoard({
		type: 'triangular',
		cells: [down, up],
		marks: [
			{ kind: 'number', layer: 'given', at: up, value: 1 },
			{ kind: 'number', layer: 'given', at: down, value: 2 },
			{
				kind: 'cell-border',
				layer: 'answer',
				from: structuredClone(up),
				to: structuredClone(down),
			},
		],
	});
	const [a, b] = Object.keys(puzzle.pu_q.number).map(Number);
	const edge = puzzle.point[a].surround.filter((id) =>
		puzzle.point[b].surround.includes(id)
	);
	expect(edge).toHaveLength(2);
	expect(Object.keys(puzzle.pu_a.lineE)).toEqual([
		edge.sort((x, y) => x - y).join(','),
	]);
});

it('ends vertical bars at the bottom frame, not in the padding row', async () => {
	const { line } = await render([
		{ kind: 'bar', x: 1, y: 1, vertical: true, layer: 'given' },
	]);
	expect(Object.keys(line)).toEqual(['68,74']);
});

it.each([
	['N', 0, 0, 4],
	['W', 1, 12, 3],
	['E', 2, 1, 1],
	['S', 3, undefined, 2],
] as const)(
	'uses native Penpa symbols for %s arrows and fireflies',
	async (direction, code, value, fireflyCode) => {
		const { numbers, symbols } = await render([
			{
				kind: 'arrow',
				x: 1,
				y: 1,
				layer: 'given',
				value,
				direction,
			},
			{
				kind: 'circle',
				x: 3,
				y: 1,
				layer: 'given',
				fill: 'white',
				direction,
			},
		]);
		expect(Object.values(numbers)).toEqual([
			[`${value ?? ''}_${code}`, 1, '2'],
		]);
		expect(Object.values(symbols)).toEqual([[fireflyCode, 'firefly', 2]]);
	}
);
