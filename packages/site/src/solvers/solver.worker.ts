import {
	isPuzzleType,
	puzzleInput,
	puzzleTypes,
	renderCartesianGrid,
	type PuzzleDefinition,
} from '@belle-puzzles/solver';
import {
	SolverSession,
	shutdownSolverRuntime,
} from '@belle-puzzles/solver/runtime';
import type { SolverRequest, SolverResponse } from './protocol';
import { errorMessage, type SolverErrorStage } from './errors';

let next: (() => Promise<void>) | undefined;
let busy = false;
let disposing = false;

function send(response: SolverResponse) {
	self.postMessage(response);
}

function startSession<TDisplay>(
	puzzle: PuzzleDefinition<TDisplay, unknown>,
	render: (output: TDisplay) => string
): () => Promise<void> {
	const session = new SolverSession(puzzle);
	return async () => {
		const result = await session.nextSolution();
		if (disposing) {
			return;
		}
		if (result.status !== 'sat') {
			send({ type: 'terminal', status: result.status });
			return;
		}
		try {
			send({
				type: 'solution',
				output: render(result.output),
				...(result.scene && { scene: result.scene }),
			});
		} catch (error) {
			console.log(error);
			send({
				type: 'error',
				stage: 'render',
				message: errorMessage(error),
			});
		}
	};
}

self.onmessage = async ({ data }: MessageEvent<SolverRequest>) => {
	if (data.type === 'dispose') {
		disposing = true;
		try {
			await shutdownSolverRuntime();
			send({ type: 'disposed' });
		} catch (error) {
			send({
				type: 'error',
				message: errorMessage(error),
				stage: 'cleanup',
			});
		}
		return;
	}
	let stage: SolverErrorStage = 'solve';
	try {
		if (disposing || busy) {
			throw new Error('The solver is not available for another request.');
		}
		busy = true;
		if (data.type === 'start') {
			stage = 'parse';
			if (!isPuzzleType(data.puzzleType)) {
				throw new Error(`Unknown puzzle type "${data.puzzleType}".`);
			}
			const puzzle = puzzleInput(
				puzzleTypes[data.puzzleType],
				data.gridType
			).parser.fromText(data.text);
			stage = 'build';
			next =
				'grid' in puzzle
					? startSession(puzzle, (output) =>
							renderCartesianGrid(puzzle.grid, output)
					  )
					: startSession(puzzle, (text) => text);
		}
		if (!next) {
			throw new Error(
				'Start a puzzle before requesting another solution.'
			);
		}
		stage = 'solve';
		await next();
	} catch (error) {
		if (!disposing) {
			if (stage === 'solve') {
				console.log(error);
			}
			send({
				type: 'error',
				message: errorMessage(error),
				stage,
			});
		}
	} finally {
		busy = false;
	}
};
