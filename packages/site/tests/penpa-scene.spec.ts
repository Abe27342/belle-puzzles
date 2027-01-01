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
		marks: cells.map((at, value) => ({
			kind: 'number',
			layer: 'given',
			at,
			value,
		})),
	});
	const holes = Object.keys(puzzle.pu_q.surface).map(Number);
	expect(holes).toHaveLength(1);
	expect(new Set(puzzle.point[holes[0]].adjacent)).toEqual(
		new Set(Object.keys(puzzle.pu_q.number).map(Number))
	);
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
