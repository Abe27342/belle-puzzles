import { expect, it } from 'vitest';
import {
	HashiPuzzle,
	HotaruBeamPuzzle,
	MasyuPuzzle,
	NumberlinkPuzzle,
	ShingokiPuzzle,
	YajilinPuzzle,
	renderCartesianGrid,
} from '../index.js';
import { solve } from '../runtime/index.js';

it('keeps the gap between parallel paths without drawing the outer frame', async () => {
	const puzzle = NumberlinkPuzzle.fromText('11\n22');
	const result = await solve(puzzle);
	expect.assert(result.status === 'sat');
	expect(renderCartesianGrid(puzzle.grid, result.output)).toBe(
		'1-1\n   \n2-2\n'
	);
});

it('draws Yajilin clues as numbered arrows in each cardinal direction', async () => {
	const result = await solve(YajilinPuzzle.fromText(YajilinPuzzle.example));
	if (result.status !== 'sat' || !result.scene) {
		throw new Error('No scene');
	}
	const clues = result.scene.marks.filter((mark) => mark.layer === 'given');
	expect(clues).toHaveLength(8);
	expect(clues).toEqual(
		expect.arrayContaining([
			{
				kind: 'arrow',
				x: 11,
				y: 13,
				layer: 'given',
				value: 2,
				direction: 'N',
			},
			{
				kind: 'arrow',
				x: 3,
				y: 13,
				layer: 'given',
				value: 0,
				direction: 'E',
			},
			{
				kind: 'arrow',
				x: 9,
				y: 15,
				layer: 'given',
				value: 2,
				direction: 'W',
			},
			{
				kind: 'arrow',
				x: 13,
				y: 3,
				layer: 'given',
				value: 1,
				direction: 'S',
			},
		])
	);
});

it('draws numbered Hashi islands and only the occupied bridge segments', async () => {
	const result = await solve(HashiPuzzle.fromText('2.3\n..1'));
	if (result.status !== 'sat' || result.scene?.type !== 'square') {
		throw new Error('No scene');
	}
	const { faceWidth, faceHeight, marks } = result.scene;
	expect([faceWidth, faceHeight]).toEqual([3, 2]);
	const island = { kind: 'circle', fill: 'white', layer: 'given' };
	const path = { kind: 'path', layer: 'answer' };
	expect(marks).toHaveLength(6);
	expect(marks).toEqual(
		expect.arrayContaining([
			{ ...island, x: 1, y: 1, value: 2 },
			{ ...island, x: 5, y: 1, value: 3 },
			{ ...island, x: 5, y: 3, value: 1 },
			{ ...path, x: 1, y: 1, side: 'right', double: true },
			{ ...path, x: 3, y: 1, side: 'right', double: true },
			{ ...path, x: 5, y: 1, side: 'bottom' },
		])
	);
});

it('draws each Hotaru heading and distinguishes zero turns from an unknown count', async () => {
	const result = await solve(HotaruBeamPuzzle.fromText('ES\nNW\n\n0.\n.0'));
	if (result.status !== 'sat' || !result.scene) {
		throw new Error('No scene');
	}
	const firefly = { kind: 'circle', fill: 'white', layer: 'given' };
	expect(result.scene.marks.filter((mark) => mark.layer === 'given')).toEqual(
		[
			{ ...firefly, x: 1, y: 1, direction: 'E', value: 0 },
			{ ...firefly, x: 3, y: 1, direction: 'S' },
			{ ...firefly, x: 1, y: 3, direction: 'N' },
			{ ...firefly, x: 3, y: 3, direction: 'W', value: 0 },
		]
	);
});

it.each([
	[
		'Masyu',
		MasyuPuzzle.fromText('BW.\n...\n...'),
		{ kind: 'circle', fill: 'white' },
	],
	[
		'Shingoki',
		ShingokiPuzzle.fromText('.B\n..\n\n.2\n..'),
		{ kind: 'circle', fill: 'black', value: 2 },
	],
	[
		'Numberlink',
		NumberlinkPuzzle.fromText('77'),
		{ kind: 'circle', fill: 'white', value: 7 },
	],
] as const)('preserves the %s clue style', async (_, puzzle, clue) => {
	const result = await solve(puzzle);
	if (result.status !== 'sat' || !result.scene) {
		throw new Error('No scene');
	}
	expect(result.scene.marks).toContainEqual({
		...clue,
		layer: 'given',
		x: 3,
		y: 1,
	});
});
