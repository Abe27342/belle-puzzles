import { expect, it } from 'vitest';
import {
	HashiPuzzle,
	HotaruBeamPuzzle,
	MasyuPuzzle,
	NumberlinkPuzzle,
	ShingokiPuzzle,
} from '../index.js';
import { solve } from '../runtime/index.js';

it('draws numbered Hashi islands and only the occupied bridge segments', async () => {
	const result = await solve(HashiPuzzle.fromText('2.3\n..1'));
	if (result.status !== 'sat' || !result.scene) {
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
			{ ...firefly, x: 1, y: 1, direction: 'right', value: 0 },
			{ ...firefly, x: 3, y: 1, direction: 'down' },
			{ ...firefly, x: 1, y: 3, direction: 'up' },
			{ ...firefly, x: 3, y: 3, direction: 'left', value: 0 },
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
