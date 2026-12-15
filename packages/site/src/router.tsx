import * as React from 'react';
import {
	createBrowserRouter,
	RouterProvider,
	Route,
	createRoutesFromElements,
	replace,
} from 'react-router-dom';
import {
	About,
	Home,
	Login,
	LoginGate,
	Logout,
	Puzzles,
	Servers,
	NavBar,
} from './components';
import { finishAuthReturn } from './loaders';
import { SolverPageSkeleton } from './solvers/solverSkeleton';
import { WorkspaceRoute } from './components/puzzles/workspace';
import { HuntRoute } from './components/puzzles/huntRoute';
import { Settings } from './components/settings';
import { HuntSetup } from './components/about/huntSetup';

const SolverEntrypoint = React.lazy(() =>
	import('./solvers/solverEntrypoint').then(({ SolverEntrypoint }) => ({
		default: SolverEntrypoint,
	}))
);

const solverPage = (
	<React.Suspense fallback={<SolverPageSkeleton />}>
		<SolverEntrypoint />
	</React.Suspense>
);

export const Router: React.FC = () => {
	// Note: 'router' isn't statically defined to avoid calling its loading functions (and thus potentially redirecting)
	// before persisted redux store state is loaded.
	const router = React.useMemo(
		() =>
			createBrowserRouter(
				createRoutesFromElements([
					<Route path="/logout" element={<Logout />} />,
					<Route path="/" loader={finishAuthReturn} />,
					<Route
						path="/hunt/:guildId"
						element={
							<LoginGate>
								<HuntRoute />
							</LoginGate>
						}
					>
						<Route element={<NavBar />}>
							<Route index element={<Puzzles />} />
						</Route>
						<Route
							path="puzzle/:puzzleId"
							element={<WorkspaceRoute />}
						/>
					</Route>,
					<Route element={<NavBar />}>
						<Route
							path="/solvers/:puzzleType?"
							element={solverPage}
						/>
						<Route
							path="/isolated/solvers/:puzzleType?"
							element={solverPage}
						/>
						<Route path="/home" element={<Home />} />
						<Route path="/about" element={<About />} />
						<Route path="/about/setup" element={<HuntSetup />} />
						<Route path="/settings" element={<Settings />} />
						<Route path="/login" element={<Login />} />
						<Route
							path="/servers"
							element={
								<LoginGate>
									<Servers />
								</LoginGate>
							}
						/>
						{/* Redirect any unknown routes */}
						<Route path="*" loader={redirectToHome} />
					</Route>,
				])
			),
		[]
	);

	return <RouterProvider router={router} />;
};

async function redirectToHome() {
	throw replace('/home');
}
