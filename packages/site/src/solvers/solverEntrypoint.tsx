import * as React from 'react';
import { matchPath, useLocation, useParams } from 'react-router-dom';
import { puzzleTypes } from '@belle-puzzles/solver';
import { useDocumentTitle } from '../useDocumentTitle';
import { ErrorMessage } from '../components/errorMessage';
import { puzzleTypeFromRouteParam } from './routes';
import { connectSolverFrame } from './solverFrame';
import { SolverPageSkeleton } from './solverSkeleton';
import { SolverRoute } from './solverPage';
import {
	isolatedSolverPath,
	isIsolatedSolverPath,
	solverHomePath,
} from './solverPaths';

/**
 * Gives the Z3 worker access to shared memory without isolating the whole site.
 * On canonical solver routes (e.g. /solvers/sudoku), it tries an isolated frame so navigation stays
 * in the same document. If the frame cannot provide shared memory, it navigates
 * to `/isolated/solvers`, where the page can launch the worker directly.
 *
 * As of 12/9/26, iframes with cross-origin isolation are not *widely* supported,
 * but common enough to worth optimizing the experience for those users (notably,
 * they are supported in Chromium browsers but not firefox & safari).
 */
export function SolverEntrypoint() {
	const { pathname } = useLocation();
	const puzzleType = puzzleTypeFromRouteParam(useParams().puzzleType);
	useDocumentTitle(
		puzzleType ? `${puzzleTypes[puzzleType].name} solver` : 'Solvers'
	);
	if (!isIsolatedSolverPath(pathname)) return <FramedSolver />;
	if (
		window.crossOriginIsolated &&
		typeof SharedArrayBuffer !== 'undefined'
	) {
		return <SolverRoute />;
	}
	return (
		<main className="site-page">
			<h1>Logic Puzzle Solvers</h1>
			<ErrorMessage>
				The solver requires cross-origin isolation and shared memory,
				but this browser or host did not make them available. Try a
				current browser or ask the site administrator to check the isolation headers.
			</ErrorMessage>
		</main>
	);
}

function FramedSolver() {
	const [frame, setFrame] =
		React.useState<Awaited<ReturnType<typeof connectSolverFrame>>>(null);
	React.useEffect(() => {
		const controller = new AbortController();
		void connectSolverFrame(controller.signal).then((connected) => {
			if (controller.signal.aborted) return;
			if (connected) {
				setFrame(connected);
			} else {
				// The probe is shared across puzzle navigation. Use the current URL,
				// not the puzzle that happened to start it, and keep shared grids intact.
				const { pathname, search, hash } = window.location;
				if (matchPath(`${solverHomePath}/*`, pathname)) {
					window.location.replace(
						isolatedSolverPath(pathname) + search + hash
					);
				}
			}
		});
		const onPageHide = (event: PageTransitionEvent) => {
			if (!event.persisted) controller.abort();
		};
		window.addEventListener('pagehide', onPageHide);
		return () => {
			window.removeEventListener('pagehide', onPageHide);
			controller.abort();
		};
	}, []);
	return frame ? (
		<SolverRoute prepareWorker={frame.prepare} />
	) : (
		<SolverPageSkeleton />
	);
}
