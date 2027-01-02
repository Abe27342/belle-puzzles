import { expect, it } from 'vitest';
import {
	materializeBoard,
	parseGrid,
	puzzleInput,
	puzzleTypes,
	sightLines,
	type BoardFace,
} from '../index.js';
import { solve } from '../runtime/index.js';
import { LatticePatch, PeriodicTiling } from '../lib/graph/index.js';

it('follows the actual basis even when the hexagon starts at a different corner', () => {
	const tiling = new PeriodicTiling({
		basis: [
			[1, 3],
			[-1, 3],
		],
		representativeKey: () => 'hexagon',
		fundamentalDomain: [
			{
				center: [0, 0],
				corners: [
					[1, 1],
					[0, 2],
					[-1, 1],
					[-1, -1],
					[0, -2],
					[1, -1],
				],
			},
		],
	});
	const graph = new LatticePatch(tiling, [
		{ x: 0, y: 0 },
		{ x: 1, y: 0 },
		{ x: 0, y: 1 },
	]);
	const [origin, a, b] = graph.faces();
	const { axes } = sightLines({ gridType: 'hexagonal', graph });
	expect(axes).toEqual([
		[[origin, a], [b]],
		[[origin, b], [a]],
		[[origin], [a, b]],
	]);
});

it.each([
	[
		'square',
		'12\n34',
		[
			['12', '34'],
			['13', '24'],
		],
	],
	[
		'hexagonal',
		'|12\n<345\n>67',
		[
			['12', '345', '67'],
			['147', '25', '36'],
			['13', '246', '57'],
		],
	],
	[
		'triangular',
		'*-*-*\n12345\n6789A\nBCDEF',
		[
			['12345', '6789A', 'BCDEF'],
			['167CD', '2389EF', '45A', 'B'],
			['216', '4387CB', '5A9ED', 'F'],
		],
	],
] as const)(
	'partitions %s faces into ordered lines and reversible rays',
	(geometry, text, expected) => {
		const board = materializeBoard(parseGrid(text, geometry));
		const lines = sightLines(board);
		const label = (face: BoardFace) => board.cells.get(face)![0].value;
		expect(
			lines.axes.map((axis) =>
				axis.map((line) => line.map(label).join(''))
			)
		).toEqual(expected);
		expect([...lines.lines()]).toEqual(lines.axes.flat());
		for (const face of board.cells.keys()) {
			const rays = [...lines.rays(face)].map((ray) =>
				Array.from(ray, label).join('')
			);
			expect(rays).toEqual(
				expected.flatMap((axis) => {
					const line = axis.find((line) =>
						line.includes(label(face))
					)!;
					const [before, after] = line.split(label(face));
					return [after, [...before].reverse().join('')];
				})
			);
		}
	}
);

it('splits a triangular line at a missing intermediate triangle', () => {
	const board = materializeBoard(parseGrid('*-*-*\n12~34', 'triangular'));
	const [a, b, c, d] = board.cells.keys();
	expect(sightLines(board).axes[0]).toEqual([
		[a, b],
		[c, d],
	]);
});

it.each([
	['Kuromasu', 'triangular', '*-\n22', 'sat'],
	['Kuromasu', 'triangular', '*-\n3.', 'unsat'],
	['Kuromasu', 'hexagonal', '| 2 . 2', 'unsat'],
	['Kuromasu', 'square', '2.1', 'unsat'],
	['Kuromasu', 'square', '1', 'sat'],
	['Canal View', 'square', '1.', 'sat'],
	['Canal View', 'square', '0.1', 'unsat'],
	['Canal View', 'square', '1..2', 'unsat'],
	['Canal View', 'square', '1~.', 'unsat'],
	['Light Up', 'triangular', '*-*\n.2.', 'sat'],
	['Light Up', 'triangular', '*-*\n2..', 'unsat'],
	['Light Up', 'hexagonal', '| . # .', 'sat'],
	['Hitori', 'triangular', '*-*\n111', 'sat'],
	['Hitori', 'hexagonal', '| 1 1 1 1', 'unsat'],
] as const)('%s on %s: %s is %s', async (name, geometry, input, status) => {
	const { parser } = puzzleInput(puzzleTypes[name], geometry);
	expect((await solve(parser.fromText(input))).status).toBe(status);
});

it('counts neither blocked nor missing cells as Light Up sources', async () => {
	const { parser } = puzzleInput(puzzleTypes.Akari, 'hexagonal');
	const result = await solve(parser.fromText('| . 2 . ~ .'));
	expect.assert(result.status === 'sat');
	expect(result.output).toMatch(/o\s+2\s+o\s+~\s+o/);
});

it('checks wall ranges and invalid clues at their source locations', () => {
	const triangle = puzzleInput(puzzleTypes.Akari, 'triangular').parser;
	expect(() => triangle.fromText('*-\n.4')).toThrow(
		/Line 2, column 2: .*0-3/
	);
	const hex = puzzleInput(puzzleTypes.Akari, 'hexagonal').parser;
	expect(() => hex.fromText('| 6')).not.toThrow();
	expect(() => hex.fromText('| 7')).toThrow(/0-6/);
	expect(() =>
		puzzleInput(puzzleTypes.Hitori, 'hexagonal').parser.fromText('| .')
	).toThrow(/Line 1, column 3: Expected a number/);
	expect(() =>
		puzzleInput(puzzleTypes.Kuromasu, 'triangular').parser.fromText('*\n0')
	).toThrow(/Line 2, column 1: Expected a positive/);
});
