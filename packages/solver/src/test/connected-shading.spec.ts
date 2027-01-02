import { expect, it } from 'vitest';
import { AqrePuzzle } from '../puzzles/aqre.js';
import { CanalViewPuzzle } from '../puzzles/canal-view.js';
import { CreekPuzzle } from '../puzzles/creek.js';
import { TapaPuzzle } from '../puzzles/tapa.js';
import { SolverSession } from '../runtime/index.js';
import { describeSuiteFromTestData } from './utils.js';

describeSuiteFromTestData(TapaPuzzle, [
	['full ring', '...\n.8.\n...'],
	['corner run', '3.\n..'],
	['split edge runs', '...\n.[1,1].'],
	['no square', '3..3\n....'],
	['zero beside a white separator', '01.'],
]);
describeSuiteFromTestData(CreekPuzzle, [
	['impossible corner', '2.\n..'],
	['disconnected whites', '01.0\n....'],
	['zero', '0.\n..'],
]);
describeSuiteFromTestData(CanalViewPuzzle, [
	['blocked view', '1.1.'],
	['no square', '2..\n2..'],
	['disconnected shading', '.2.'],
]);
describeSuiteFromTestData(AqrePuzzle, [
	['four black across borders', 'ABCD\n\n1111'],
	['four white vertically', 'A\nB\nC\nD\nE\n\n0\n0\n0\n0\n1'],
	['diagonal only', 'AB\nCD\n\n10\n01'],
]);

for (const [name, parser, kind] of [
	['Tapa', TapaPuzzle.registration.inputs[0].parser, 'label'],
	['Creek', CreekPuzzle, 'vertex-number'],
	['Canal View', CanalViewPuzzle.registration.inputs[0].parser, 'number'],
	['Aqre', AqrePuzzle.registration.inputs[0].parser, 'corner-number'],
] as const) {
	it(`${name} has a unique example and a givens-only Penpa preview`, async () => {
		const preview = parser.preview(parser.example);
		expect(preview.marks.some((mark) => mark.kind === kind)).toBe(true);
		expect(preview.marks.every((mark) => mark.layer === 'given')).toBe(
			true
		);
		const session = new SolverSession(parser.fromText(parser.example));
		const first = await session.nextSolution();
		expect.assert(first.status === 'sat');
		expect(
			first.scene?.marks.some(
				(mark) => mark.kind === 'shade' && mark.layer === 'answer'
			)
		).toBe(true);
		expect((await session.nextSolution()).status).toBe('unsat');
	});
}
