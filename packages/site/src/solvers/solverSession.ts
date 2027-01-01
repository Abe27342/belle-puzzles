import type { SolverResponse, SolverSolution } from './protocol';

export type SolverDiagnostic = { message: string; invalidInput?: boolean };

type Search = 'first' | 'uniqueness' | 'ready' | 'next';
export function isSearching(phase: SolverSession['phase']): phase is Search {
	return (
		phase === 'first' ||
		phase === 'uniqueness' ||
		phase === 'ready' ||
		phase === 'next'
	);
}
export type SolverSession = { solutions: SolverSolution[] } & (
	| { phase: 'idle' | 'first' | 'uniqueness' | 'next' }
	| { phase: 'ready'; cachedSecond?: SolverSolution }
	| { phase: 'unsatisfiable' | 'unique' | 'exhausted' }
	| { phase: 'unknown' | 'cancelled' | 'hidden'; interrupted: Search }
	| { phase: 'failed'; interrupted: Search; error: SolverDiagnostic }
);

type Action =
	| { type: 'start' | 'next' | 'cancel' | 'pagehide' | 'reset' }
	| Extract<SolverResponse, { type: 'solution' | 'terminal' | 'error' }>;

export const initialSession: SolverSession = { phase: 'idle', solutions: [] };

export function solverReducer(
	state: SolverSession,
	action: Action
): SolverSession {
	const { phase, solutions } = state;
	if (action.type === 'reset') {
		return initialSession;
	}
	if (action.type === 'start') {
		return { phase: 'first', solutions: [] };
	}
	if (!isSearching(phase)) {
		return state;
	}
	switch (action.type) {
		case 'solution':
			if (phase === 'ready') {
				return state;
			}
			if (phase === 'uniqueness') {
				return { phase: 'ready', solutions, cachedSecond: action };
			}
			return phase === 'first'
				? { phase: 'uniqueness', solutions: [action] }
				: { phase: 'ready', solutions: [...solutions, action] };
		case 'next':
			if (state.phase !== 'ready') {
				return state;
			}
			return state.cachedSecond
				? {
						phase: 'ready',
						solutions: [...solutions, state.cachedSecond],
				  }
				: { phase: 'next', solutions };
		case 'terminal':
			if (action.status === 'unknown') {
				return { phase: 'unknown', solutions, interrupted: phase };
			}
			if (phase === 'uniqueness') {
				return { phase: 'unique', solutions };
			}
			return {
				phase: solutions.length ? 'exhausted' : 'unsatisfiable',
				solutions,
			};
		case 'error':
			return {
				phase: 'failed',
				solutions,
				interrupted: phase,
				error: {
					message: action.message,
					invalidInput: action.stage === 'parse',
				},
			};
		case 'pagehide':
		case 'cancel':
			return {
				phase: action.type === 'pagehide' ? 'hidden' : 'cancelled',
				solutions,
				interrupted: phase,
			};
	}
}
