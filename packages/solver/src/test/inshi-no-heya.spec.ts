import { expect, it } from 'vitest';
import { InshiNoHeyaPuzzle } from '../puzzles/inshi-no-heya.js';
import { solve } from '../runtime/index.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(InshiNoHeyaPuzzle);

it('allows repeated room factors but requires their product', async () => {
	const room = 'AA\nAA\n\n4.\n..';
	expect((await solve(InshiNoHeyaPuzzle.fromText(room))).status).toBe('sat');
	expect(
		(await solve(InshiNoHeyaPuzzle.fromText(room.replace('4', '2')))).status
	).toBe('unsat');
});
