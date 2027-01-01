import { expect, it } from 'vitest';
import {
	CartesianGridGraph,
	cartesianModel,
	graphModel,
	materializeBoard,
	withBoardTextOutput,
	createCellSceneRenderer,
	createCellValueModel,
	createValueSceneRenderer,
	type GridEdge,
	type GridFace,
	parseGrid,
	materializeRoomBoard,
	RippleEffectPuzzle,
	ShakashakaPuzzle,
	SudokuPuzzle,
} from '../index.js';
import { solve, SolverSession } from '../runtime/index.js';

it.each([SudokuPuzzle, RippleEffectPuzzle])(
	'%s uses the parsed board and its faces for fixed values',
	(Puzzle) => {
		const empty = Array(9).fill('.........').join('\n');
		const props = materializeRoomBoard(
			parseGrid(`${empty}\n\n${empty.replace('.', '3')}`, 'square', 2)
		);
		const puzzle = new Puzzle(props);
		expect(puzzle.board).toBe(props.board);
		expect(
			puzzle.cellGivens.givens?.get(props.board.graph.getFace([0, 0]))
		).toBe(3);
	}
);

it('can render hexagonal bindings without a document or its text layout', async () => {
	const { gridType, graph } = materializeBoard(
		parseGrid('| . .', 'hexagonal')
	);
	const [a, b] = graph.faces();
	const result = await solve({
		build(context, solver) {
			const model = createCellValueModel(
				context,
				solver,
				{ board: { gridType, graph } },
				{
					values: [1, 2],
					fixedValues: [
						[a, 1],
						[b, 2],
					],
					glyphs: { 1: 'A', 2: 'B' },
				}
			);
			return graphModel(
				model,
				(display) => `${display.faces.get(b)}:${display.faces.get(a)}`
			);
		},
	});
	expect(result).toMatchObject({ status: 'sat', output: 'B:A' });
});

it('uses the same fixed values, sparse faces and glyph overrides on a lattice', async () => {
	const board = materializeBoard(parseGrid('| . A .', 'hexagonal'));
	const [fixed, clue, free] = board.graph.faces();
	const session = new SolverSession({
		build: (context, solver) =>
			withBoardTextOutput(
				board,
				createCellValueModel(
					context,
					solver,
					{ board },
					{
						faces: [fixed, free],
						values: [0, 1],
						fixedValues: [[fixed, 0]],
						glyphs: (face) => ({
							0: String(face.address.x),
							1: '#',
						}),
						scene: {
							clues: new Map([
								[clue, [{ kind: 'label', value: 'A' }]],
							]),
							tile: (value) => ({
								kind: 'label',
								value: String(value),
							}),
						},
					}
				)
			),
	});
	const outputs = new Set<string>();
	for (let i = 0; i < 2; i++) {
		const result = await session.nextSolution();
		if (result.status !== 'sat') {
			throw new Error('Expected both assignments of the free cell');
		}
		expect(result.solution.has(clue)).toBe(false);
		expect(result.scene?.marks).toEqual([
			{ kind: 'number', layer: 'given', at: fixed.address, value: 0 },
			{ kind: 'label', layer: 'given', at: clue.address, value: 'A' },
			{
				kind: 'label',
				layer: 'answer',
				at: free.address,
				value: String(result.solution.get(free)),
			},
		]);
		outputs.add(result.output);
	}
	expect(outputs).toEqual(new Set(['| 0 A 2', '| 0 A #']));
	expect(await session.nextSolution()).toEqual({ status: 'unsat' });
});

it('separates unequal values in both square text and diagrams', async () => {
	const board = materializeBoard(parseGrid('...', 'square'));
	const [a, b, c] = board.cells.keys();
	const result = await solve({
		build: (context, solver) =>
			withBoardTextOutput(
				board,
				createCellValueModel(
					context,
					solver,
					{ board },
					{
						values: [1, 2],
						fixedValues: [
							[a, 1],
							[b, 1],
							[c, 2],
						],
						separateRegions: true,
					}
				)
			),
	});
	if (result.status !== 'sat') {
		throw new Error('Expected a solved board');
	}
	expect(result.output).toContain('|1 1|2|');
	expect(
		result.scene?.marks.filter((mark) => mark.kind === 'border')
	).toEqual([{ kind: 'border', layer: 'answer', side: 'right', x: 3, y: 1 }]);
});

it('fixes a zero and renders it as a numeric given without scene options', async () => {
	const grid = CartesianGridGraph.rectangle({ faceWidth: 1, faceHeight: 1 });
	const face = grid.getFace([0, 0]);
	const session = new SolverSession({
		build: (context, solver) =>
			cartesianModel(
				grid,
				createCellValueModel(
					context,
					solver,
					{ board: { gridType: 'square', graph: grid } },
					{
						values: [0, 1],
						fixedValues: new Map([[face, 0]]),
					}
				)
			),
	});
	const result = await session.nextSolution();
	expect(result).toMatchObject({
		status: 'sat',
		scene: {
			marks: [{ x: 1, y: 1, kind: 'number', value: 0, layer: 'given' }],
		},
	});
	expect(await session.nextSolution()).toEqual({ status: 'unsat' });
});

it('honors explicit given tiles without changing the fixed value or fixing other clues', async () => {
	const grid = CartesianGridGraph.rectangle({ faceWidth: 2, faceHeight: 1 });
	const [fixed, clue] = grid.faces();
	const session = new SolverSession({
		build: (context, solver) =>
			cartesianModel(
				grid,
				createCellValueModel(
					context,
					solver,
					{ board: { gridType: 'square', graph: grid } },
					{
						values: [0, 1],
						fixedValues: [[fixed, 1]],
						scene: {
							givens: new Map([
								[fixed, [{ kind: 'shade' }]],
								[clue, [{ kind: 'corner-number', value: 5 }]],
							]),
						},
					}
				)
			),
	});
	const freeValues = new Set<number>();
	for (let i = 0; i < 2; i++) {
		const result = await session.nextSolution();
		if (result.status !== 'sat') {
			throw new Error('Expected a solution');
		}
		expect(result.solution.get(fixed)).toBe(1);
		freeValues.add(result.solution.get(clue)!);
		expect(result.scene?.marks).toEqual([
			{ x: 1, y: 1, kind: 'shade', layer: 'given' },
			{ x: 3, y: 1, kind: 'corner-number', value: 5, layer: 'given' },
		]);
	}
	expect(freeValues).toEqual(new Set([0, 1]));
});

it.each([[0, 1], [2]])(
	'does not silently ignore conflicting or out-of-domain fixed values (%s)',
	async (...values) => {
		const grid = CartesianGridGraph.rectangle({
			faceWidth: 1,
			faceHeight: 1,
		});
		const face = grid.getFace([0, 0]);
		const result = await solve({
			build: (context, solver) =>
				cartesianModel(
					grid,
					createCellValueModel(
						context,
						solver,
						{ board: { gridType: 'square', graph: grid } },
						{
							values: [0, 1],
							fixedValues: values.map((value) => [face, value]),
						}
					)
				),
		});
		expect(result.status).toBe('unsat');
	}
);

it('keeps sparse square cells and doubled marks in the same translated frame', () => {
	const cells = [
		{ x: -2, y: 3 },
		{ x: 0, y: 3 },
	];
	const graph = new CartesianGridGraph(cells);
	const render = createCellSceneRenderer(
		{ gridType: 'square', graph },
		{
			tiles: () => [{ layer: 'given', tile: { kind: 'shade' } }],
		}
	);
	expect(render(undefined)).toEqual({
		type: 'square',
		cells,
		marks: [
			{ kind: 'shade', layer: 'given', x: -3, y: 7 },
			{ kind: 'shade', layer: 'given', x: 1, y: 7 },
		],
	});
});

it('places arbitrary cell tiles and visits each shared square edge once', () => {
	const grid = CartesianGridGraph.rectangle({ faceWidth: 2, faceHeight: 2 });
	const edges = new Set<GridEdge>();
	const render = createCellSceneRenderer(
		{ gridType: 'square', graph: grid },
		{
			tiles(face, selected: GridFace) {
				return face === selected
					? [
							{
								tile: { kind: 'triangle', corner: 'NW' },
								layer: 'answer',
							},
					  ]
					: [];
			},
			border(a, b) {
				const edge =
					b === a.right ? a.namedEdges.right : a.namedEdges.bottom;
				expect(edges.has(edge)).toBe(false);
				edges.add(edge);
				return 'given';
			},
		}
	);
	const scene = render(grid.getFace([1, 0]));
	expect(edges.size).toBe(4);
	expect(scene.marks).toContainEqual({
		kind: 'triangle',
		corner: 'NW',
		layer: 'answer',
		x: 3,
		y: 1,
	});
});

it('draws the complete given instead of the solved tile for that face', () => {
	const grid = CartesianGridGraph.rectangle({ faceWidth: 1, faceHeight: 1 });
	const face = grid.getFace([0, 0]);
	const render = createValueSceneRenderer(
		{ gridType: 'square', graph: grid },
		{
			tile: () => ({ kind: 'triangle', corner: 'NW' }),
			givens: new Map([
				[face, [{ kind: 'shade' }, { kind: 'number', value: 0 }]],
			]),
		}
	);
	expect(render(new Map([[face, 1]])).marks).toEqual([
		{ x: 1, y: 1, kind: 'shade', layer: 'given' },
		{ x: 1, y: 1, kind: 'number', value: 0, layer: 'given' },
	]);
});

it('draws Sudoku givens, answers and the shared edges separating its nine rooms', async () => {
	const result = await solve(SudokuPuzzle.fromText(SudokuPuzzle.example));
	if (result.status !== 'sat' || result.scene?.type !== 'square') {
		throw new Error('Expected Sudoku diagram');
	}
	const { cells, marks } = structuredClone(result.scene);
	expect(cells).toHaveLength(81);
	expect(cells).toContainEqual({ x: 8, y: 8 });
	expect(marks.filter((mark) => mark.kind === 'number')).toHaveLength(81);
	expect(marks).toContainEqual({
		kind: 'number',
		x: 1,
		y: 1,
		layer: 'given',
		value: 5,
	});
	expect(marks).toContainEqual({
		kind: 'number',
		x: 5,
		y: 1,
		layer: 'answer',
		value: 4,
	});
	const borders = marks.filter((mark) => mark.kind === 'border');
	expect(borders).toHaveLength(36);
	expect(
		borders.every((b) => [5, 11].includes(b.side === 'right' ? b.x : b.y))
	).toBe(true);
});

it('preserves Shakashaka clue overlays and all four shaded triangle corners', async () => {
	const result = await solve(
		ShakashakaPuzzle.fromText(ShakashakaPuzzle.example)
	);
	if (result.status !== 'sat' || !result.scene) {
		throw new Error('Expected Shakashaka diagram');
	}
	const { marks } = result.scene;
	expect(marks).toContainEqual({ kind: 'shade', x: 3, y: 5, layer: 'given' });
	expect(marks).toContainEqual({
		kind: 'number',
		x: 3,
		y: 5,
		layer: 'given',
		value: 1,
	});
	for (const [x, y, corner] of [
		[3, 1, 'NW'],
		[5, 1, 'NE'],
		[3, 3, 'SW'],
		[5, 3, 'SE'],
	] as const) {
		expect(marks).toContainEqual({
			kind: 'triangle',
			x,
			y,
			corner,
			layer: 'answer',
		});
	}
});
