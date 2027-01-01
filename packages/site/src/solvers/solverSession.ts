import type { SolverResponse, SolverSolution } from './protocol';

export type SolverDiagnostic = { message: string; invalidInput?: boolean };

export type SolverSession = {
	solutions: SolverSolution[];
	uniqueness:
		| 'unchecked'
		| 'checking'
		| 'unique'
		| 'multiple'
		| 'unknown'
		| 'cancelled';
} & (
	| { phase: 'idle' | 'first' | 'uniqueness' | 'next' }
	| { phase: 'ready'; cachedSecond?: SolverSolution }
	| {
			phase: 'done';
			outcome:
				| 'unsatisfiable'
				| 'unique'
				| 'exhausted'
				| 'unknown'
				| 'cancelled';
	  }
	| { phase: 'failed'; error: SolverDiagnostic }
);

type Action =
	| { type: 'start' | 'next' | 'cancel' | 'pagehide' | 'reset' }
	| Extract<SolverResponse, { type: 'solution' | 'terminal' | 'error' }>;

export const initialSession: SolverSession = {
	phase: 'idle',
	solutions: [],
	uniqueness: 'unchecked',
};

export function solverReducer(
	state: SolverSession,
	action: Action
): SolverSession {
	const { solutions, uniqueness, phase } = state;
	switch (action.type) {
		case 'reset':
			return initialSession;
		case 'start':
			return { ...initialSession, phase: 'first' };
		case 'solution':
			if (phase === 'first') {
				return {
					phase: 'uniqueness',
					solutions: [action],
					uniqueness: 'checking',
				};
			}
			if (phase === 'uniqueness') {
				return {
					phase: 'ready',
					solutions,
					uniqueness: 'multiple',
					cachedSecond: action,
				};
			}
			return phase === 'next'
				? {
						phase: 'ready',
						solutions: [...solutions, action],
						uniqueness,
				  }
				: state;
		case 'next':
			if (state.phase !== 'ready') {
				return state;
			}
			return state.cachedSecond
				? {
						phase: 'ready',
						solutions: [...solutions, state.cachedSecond],
						uniqueness,
				  }
				: { phase: 'next', solutions, uniqueness };
		case 'terminal':
			if (action.status === 'unknown') {
				return {
					phase: 'done',
					outcome: 'unknown',
					solutions,
					uniqueness: phase === 'uniqueness' ? 'unknown' : uniqueness,
				};
			}
			if (phase === 'uniqueness') {
				return {
					phase: 'done',
					outcome: 'unique',
					solutions,
					uniqueness: 'unique',
				};
			}
			return {
				phase: 'done',
				outcome: solutions.length ? 'exhausted' : 'unsatisfiable',
				solutions,
				uniqueness,
			};
		case 'error':
			return {
				phase: 'failed',
				error: {
					message: action.message,
					invalidInput: action.stage === 'parse',
				},
				solutions,
				uniqueness: phase === 'uniqueness' ? 'unknown' : uniqueness,
			};
		case 'pagehide':
		case 'cancel': {
			if (phase === 'done' || phase === 'failed' || phase === 'idle') {
				return state;
			}
			const preserved = {
				solutions,
				uniqueness:
					phase === 'uniqueness'
						? ('cancelled' as const)
						: uniqueness,
			};
			return action.type === 'pagehide'
				? { ...preserved, phase: 'idle' }
				: { ...preserved, phase: 'done', outcome: 'cancelled' };
		}
	}
}
