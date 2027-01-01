import { expect, it } from 'vitest';
import {
	HotaruBeamPuzzle,
	MasyuPuzzle,
	NumberlinkPuzzle,
	ShikakuPuzzle,
	ShingokiPuzzle,
	SlitherlinkPuzzle,
	TatamibariPuzzle,
} from '../index.js';
import { solve } from '../runtime/index.js';

it.each([
	[MasyuPuzzle, 'B..\n.~.\n...'],
	[ShingokiPuzzle, 'B..\n.~.\n...\n\n4..\n.~.\n...'],
	[HotaruBeamPuzzle, 'E.\n..\n.~\n\n3.\n..\n.~'],
	[NumberlinkPuzzle, '1.\n~1'],
	[SlitherlinkPuzzle, '3~\n.3'],
	[ShikakuPuzzle, '~~~\n~2.\n~1~'],
	[TatamibariPuzzle, '~~~\n~-.\n~+~'],
] as const)(
	'%s preserves missing squares in both diagrams and text',
	async (Puzzle, input) => {
		const puzzle = Puzzle.fromText(input);
		const preview = puzzle.preview();
		const rows = input.split('\n\n')[0].split('\n');
		expect(preview.cells).toEqual(
			rows.flatMap((row, y) =>
				[...row].flatMap((token, x) =>
					token === '~' ? [] : [{ x, y }]
				)
			)
		);
		const result = await solve<unknown>(puzzle);
		expect.assert(result.status === 'sat' && result.scene);
		expect(result.output).toContain('~');
		expect({
			...result.scene,
			marks: result.scene.marks.filter((mark) => mark.layer === 'given'),
		}).toEqual(preview);
	}
);

it.each([
	[NumberlinkPuzzle, '1~1'],
	[MasyuPuzzle, 'B~.\n...\n...'],
	[HotaruBeamPuzzle, 'E~\n..\n\n3~\n..'],
	[ShikakuPuzzle, '4.\n.~'],
	[TatamibariPuzzle, '+.\n.~'],
] as const)(
	'%s cannot extend a path or rectangle through a hole',
	async (Puzzle, input) => {
		expect((await solve<unknown>(Puzzle.fromText(input))).status).toBe(
			'unsat'
		);
	}
);
