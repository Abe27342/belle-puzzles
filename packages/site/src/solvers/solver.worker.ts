import {
	isPuzzleType,
	puzzleInput,
	puzzleTypes,
	SolverRenderError,
} from '@belle-puzzles/solver';
import {
	SolverSession,
	shutdownSolverRuntime,
} from '@belle-puzzles/solver/runtime';
import type { SolverRequest, SolverResponse } from './protocol';
import { errorMessage, type SolverErrorStage } from './errors';

let session: SolverSession<unknown> | undefined;
let busy = false;
let disposing = false;

function send(response: SolverResponse) {
	self.postMessage(response);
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
			session = new SolverSession(puzzle);
		}
		if (!session) {
			throw new Error(
				'Start a puzzle before requesting another solution.'
			);
		}
		stage = 'solve';
		const result = await session.nextSolution();
		if (disposing) {
			return;
		}
		if (result.status !== 'sat') {
			send({ type: 'terminal', status: result.status });
			return;
		}
		stage = 'render';
		send({
			type: 'solution',
			output: result.output,
			...(result.scene && { scene: result.scene }),
		});
	} catch (error) {
		if (!disposing) {
			if (error instanceof SolverRenderError) {
				stage = 'render';
				console.log(error.cause);
			} else if (stage === 'solve' || stage === 'render') {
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
