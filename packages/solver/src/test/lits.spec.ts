import { expect, it } from 'vitest';
import { LitsPuzzle } from '../puzzles/lits.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(LitsPuzzle);

it('splits disconnected uses of the same room label', () => {
	const puzzle = LitsPuzzle.fromText('ABBA\nABBA');
	expect(puzzle.partition.rooms.map((room) => room.length)).toEqual([
		2, 4, 2,
	]);
});
