import * as React from 'react';
import { matchPath, useLocation } from 'react-router-dom';
import { connectSolverFrame } from './solverFrame';
import { SolverPageSkeleton } from './solverSkeleton';
import { SolverRoute } from './solverPage';
import {
	isolatedSolverPath,
	isIsolatedSolverPath,
	solverHomePath,
} from './solverPaths';

/** Only the fallback document needs isolation; keep the canonical UI in the SPA. */
export function SolverEntry() {
	const { pathname } = useLocation();
	if (!isIsolatedSolverPath(pathname)) return <FramedSolver />;
	if (
		window.crossOriginIsolated &&
		typeof SharedArrayBuffer !== 'undefined'
	) {
		return <SolverRoute />;
	}
	return (
		<main className="page-body">
			<h1>Logic Puzzle Solvers</h1>
			<p role="alert">
				The solver requires cross-origin isolation and shared memory,
				but this browser or host did not make them available.
			</p>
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
