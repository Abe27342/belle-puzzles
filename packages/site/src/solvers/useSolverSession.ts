import * as React from 'react';
import type { GridType } from '@belle-puzzles/solver';
import { createSolverClient, type SolverClient } from './client';
import { formatSolverError } from './errors';
import { initialSession, isSearching, solverReducer } from './solverSession';

export type Session = ReturnType<typeof useSolverSession>;

export function useSolverSession(
	puzzleType: string,
	createClient = createSolverClient
) {
	const [state, dispatch] = React.useReducer(solverReducer, initialSession);
	const client = React.useRef<SolverClient>();
	const generation = React.useRef(0);
	const stop = React.useCallback(() => {
		generation.current++;
		client.current?.dispose();
		client.current = undefined;
	}, []);

	React.useEffect(() => {
		const onPageHide = () => {
			stop();
			dispatch({ type: 'pagehide' });
		};
		window.addEventListener('pagehide', onPageHide);
		return () => {
			window.removeEventListener('pagehide', onPageHide);
			stop();
		};
	}, [stop]);

	const reset = React.useCallback(() => {
		stop();
		dispatch({ type: 'reset' });
	}, [stop]);

	function solve(text: string, gridType?: GridType) {
		stop();
		const id = generation.current;
		dispatch({ type: 'start' });
		try {
			client.current = createClient(
				puzzleType,
				text,
				(response) => {
					if (
						generation.current !== id ||
						response.type === 'ready' ||
						response.type === 'disposed'
					) {
						return;
					}
					if (response.type !== 'solution') {
						stop();
					}
					dispatch(response);
				},
				gridType
			);
		} catch (error) {
			stop();
			dispatch({
				type: 'error',
				message: formatSolverError(error, 'runtime', puzzleType),
			});
		}
	}

	// Only these transitions need the worker. Revealing a cached solution stays in 'ready'.
	React.useEffect(() => {
		if (state.phase !== 'uniqueness' && state.phase !== 'next') {
			return;
		}
		try {
			client.current.next();
		} catch (error) {
			stop();
			dispatch({
				type: 'error',
				message: formatSolverError(error, 'solve', puzzleType),
			});
		}
	}, [state.phase, stop, puzzleType]);

	function cancel() {
		stop();
		dispatch({ type: 'cancel' });
	}
	const canCancel = isSearching(state.phase);
	const canAdvance = state.phase === 'ready';
	return {
		state,
		solve,
		reset,
		cancel,
		next: () => dispatch({ type: 'next' }),
		busy: canCancel && !canAdvance,
		canCancel,
		canAdvance,
	};
}
