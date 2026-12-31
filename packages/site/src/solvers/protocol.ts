// Messages exchanged via postMessage between the main-page solver client and
// its dedicated Web Worker: requests go to the worker, responses return to the page.
import type { SolverErrorStage } from './errors';
import type { GridType, PuzzleScene } from '@belle-puzzles/solver';

export type SolverRequest =
	| { type: 'start'; puzzleType: string; text: string; gridType?: GridType }
	| { type: 'next' }
	| { type: 'dispose' };

export type SolverSolution = {
	type: 'solution';
	output: string;
	scene?: PuzzleScene;
};

export type SolverResponse =
	| { type: 'ready' }
	| SolverSolution
	| { type: 'terminal'; status: 'unsat' | 'unknown' }
	| { type: 'error'; message: string; stage?: SolverErrorStage }
	| { type: 'disposed' };
