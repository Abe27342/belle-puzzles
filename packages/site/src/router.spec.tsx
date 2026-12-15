import * as React from 'react';
import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { Router } from './router';
import { Provider } from 'react-redux';
import { store } from './store/store';
import { setPostRedirectPath, getPostRedirectPath } from './redirect';
import { isLoggedIn, readDiscordLogin } from './store/auth';
import { createSolverClient, prepareSolverWorker } from './solvers/client';
import { connectSolverFrame } from './solvers/solverFrame';

vi.mock('./store/auth', async (importOriginal) => {
	const auth = await importOriginal<typeof import('./store/auth')>();
	return {
		...auth,
		isLoggedIn: vi.fn(auth.isLoggedIn),
		readDiscordLogin: vi.fn(),
	};
});
vi.mock('./solvers/client', () => ({
	createSolverClient: vi.fn(),
	prepareSolverWorker: vi.fn(),
}));
vi.mock('./solvers/solverFrame', () => ({ connectSolverFrame: vi.fn() }));
vi.mock('./components/puzzles/huntRoute', async () => ({
	HuntRoute: (await import('react-router-dom')).Outlet,
}));
vi.mock('./components', async () => {
	const { Link, Outlet } = await import('react-router-dom');
	const { Login } = await import('./components/login');
	const { LoginGate } = await import('./components/loginGate');
	return {
		NavBar: () => (
			<>
				<Link to="/home">Home</Link>
				<Link to="/servers">Puzzlehunt Viewer</Link>
				<Link to="/solvers">Solvers</Link>
				<Outlet />
			</>
		),
		Home: () => <h1>Home page</h1>,
		About: (await import('./components/about')).About,
		Login,
		Logout: () => <h1>Logout</h1>,
		LoginGate,
		Puzzles: () => <h1>Puzzles</h1>,
		Servers: () => <h1>Servers</h1>,
	};
});

const dispose = vi.fn();
const prepareInFrame = vi.fn<typeof prepareSolverWorker>();
beforeEach(() => {
	vi.clearAllMocks();
	vi.mocked(isLoggedIn).mockReturnValue(false);
	setPostRedirectPath(null);
	vi.mocked(prepareSolverWorker).mockImplementation(() => ({
		start: createSolverClient,
		dispose: vi.fn(),
	}));
	prepareInFrame.mockImplementation(() => ({
		start: createSolverClient,
		dispose: vi.fn(),
	}));
	vi.mocked(connectSolverFrame).mockResolvedValue({
		prepare: prepareInFrame,
	});
	vi.mocked(createSolverClient).mockReturnValue({ next: vi.fn(), dispose });
	window.history.replaceState(null, '', '/solvers/sudoku');
});

it('opens the organizer guide from About without a login', async () => {
	window.history.replaceState(null, '', '/about');
	render(
		<Provider store={store}>
			<Router />
		</Provider>
	);
	fireEvent.click(
		await screen.findByRole('link', { name: 'Set up Belle for your team' })
	);
	await screen.findByRole('heading', {
		name: 'Set up Belle on a new Discord server',
	});
	expect(window.location.pathname).toBe('/about/setup');
	expect(readDiscordLogin).not.toHaveBeenCalled();
});

it('reliably gates repeat viewer visits and replaces the protected history entry', async () => {
	await renderSolverRoute();
	setPostRedirectPath('/about');
	for (let visit = 0; visit < 2; visit++) {
		fireEvent.click(
			screen.getByRole('link', { name: 'Puzzlehunt Viewer' })
		);
		await screen.findByRole('heading', { name: 'Login' });
		expect(window.location.pathname).toBe('/login');
		expect(
			new URLSearchParams(window.location.search).get('postLoginPathname')
		).toBe('/servers');
		expect(getPostRedirectPath()).toBe('/about');
		act(() => window.history.back());
		await screen.findByRole('heading', { name: 'Sudoku' });
	}
});

it('preserves the protected sheet destination at login', async () => {
	const path = '/hunt/123/puzzle/puzzle-a';
	window.history.replaceState(null, '', path);
	render(
		<Provider store={store}>
			<Router />
		</Provider>
	);
	await screen.findByRole('heading', { name: 'Login' });
	expect(
		new URLSearchParams(window.location.search).get('postLoginPathname')
	).toBe(path);
});

it('returns from OAuth to the stored viewer path once, after auth is available', async () => {
	setPostRedirectPath('/servers');
	window.history.replaceState(null, '', '/?code=test&state=test');
	vi.mocked(isLoggedIn).mockReturnValue(true);
	render(
		<Provider store={store}>
			<Router />
		</Provider>
	);
	await screen.findByRole('heading', { name: 'Servers' });
	expect(window.location.pathname + window.location.search).toBe('/servers');
	expect(getPostRedirectPath()).toBeNull();
	expect(readDiscordLogin).toHaveBeenCalledTimes(1);
});

it('leaves Login for the requested hunt when already signed in', async () => {
	window.history.replaceState(
		null,
		'',
		'/login?postLoginPathname=%2Fhunt%2F123'
	);
	vi.mocked(isLoggedIn).mockReturnValue(true);
	render(
		<Provider store={store}>
			<Router />
		</Provider>
	);
	await screen.findByRole('heading', { name: 'Puzzles' });
	expect(window.location.pathname).toBe('/hunt/123');
});

async function renderSolverRoute() {
	const view = render(
		<Provider store={store}>
			<Router />
		</Provider>
	);
	await screen.findByRole('heading', { name: 'Sudoku' }, { timeout: 5000 });
	// The lazy-loaded heading can appear before the preload effect runs.
	await waitFor(() => {
		expect(prepareInFrame).toHaveBeenCalledTimes(1);
	});
	return view;
}

it('loads solver routes without running authentication loaders', async () => {
	await renderSolverRoute();
	expect(readDiscordLogin).not.toHaveBeenCalled();
	expect(createSolverClient).not.toHaveBeenCalled();
	expect(connectSolverFrame).toHaveBeenCalledTimes(1);
	expect(prepareSolverWorker).not.toHaveBeenCalled();
});

it('reuses an unused preloaded worker across puzzle types and hands it to the first solve', async () => {
	const idle = { start: createSolverClient, dispose: vi.fn() };
	prepareInFrame.mockReturnValueOnce(idle);
	const view = await renderSolverRoute();
	fireEvent.click(screen.getByRole('link', { name: 'Masyu' }));
	await screen.findByRole('heading', { name: 'Masyu' });
	expect(prepareInFrame).toHaveBeenCalledTimes(1);
	expect(connectSolverFrame).toHaveBeenCalledTimes(1);
	expect(idle.dispose).not.toHaveBeenCalled();
	expect(createSolverClient).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole('button', { name: 'Load example' }));
	fireEvent.click(screen.getByRole('button', { name: 'Solve' }));
	expect(createSolverClient).toHaveBeenCalledTimes(1);
	expect(prepareInFrame).toHaveBeenCalledTimes(1);
	view.unmount();
	expect(dispose).toHaveBeenCalledTimes(1);
	expect(idle.dispose).not.toHaveBeenCalled();
});

it('disposes an unused preloaded worker when leaving solver routes', async () => {
	const idle = { start: createSolverClient, dispose: vi.fn() };
	prepareInFrame.mockReturnValueOnce(idle);
	await renderSolverRoute();
	fireEvent.click(screen.getByRole('link', { name: 'Home' }));
	await screen.findByRole('heading', { name: 'Home page' });
	await waitFor(() => {
		expect(idle.dispose).toHaveBeenCalledTimes(1);
	});
	expect(createSolverClient).not.toHaveBeenCalled();
	expect(vi.mocked(connectSolverFrame).mock.calls[0][0].aborted).toBe(true);
});

it('does not redirect after leaving during the capability probe', async () => {
	let finish!: () => void;
	vi.mocked(connectSolverFrame).mockImplementationOnce(
		() =>
			new Promise((resolve) => {
				finish = () => resolve(null);
			})
	);
	render(
		<Provider store={store}>
			<Router />
		</Provider>
	);
	await waitFor(() => expect(connectSolverFrame).toHaveBeenCalledOnce());
	fireEvent.click(screen.getByRole('link', { name: 'Home' }));
	await screen.findByRole('heading', { name: 'Home page' });
	await act(async () => finish());
	expect(vi.mocked(connectSolverFrame).mock.calls[0][0].aborted).toBe(true);
	expect(prepareInFrame).not.toHaveBeenCalled();
	expect(window.location.pathname).toBe('/home');
});

it.each([true, false])(
	'uses the fallback document without probing or redirecting again (isolated: %s)',
	async (isolated) => {
		window.history.replaceState(null, '', '/isolated/solvers/sudoku');
		vi.stubGlobal('crossOriginIsolated', isolated);
		try {
			render(
				<Provider store={store}>
					<Router />
				</Provider>
			);
			if (isolated) {
				await screen.findByRole(
					'heading',
					{ name: 'Sudoku' },
					{ timeout: 5000 }
				);
				expect(prepareSolverWorker).toHaveBeenCalledOnce();
			} else {
				expect(await screen.findByRole('alert')).toHaveTextContent(
					'shared memory'
				);
				expect(prepareSolverWorker).not.toHaveBeenCalled();
			}
			expect(connectSolverFrame).not.toHaveBeenCalled();
			expect(document.title).toBe('Sudoku solver | Belle Puzzles');
		} finally {
			vi.unstubAllGlobals();
		}
	}
);

it('changes puzzle types through the SPA and disposes the old session', async () => {
	await renderSolverRoute();
	expect(document.title).toBe('Sudoku solver | Belle Puzzles');
	fireEvent.click(screen.getByRole('button', { name: 'Load example' }));
	fireEvent.click(screen.getByRole('button', { name: 'Solve' }));
	fireEvent.click(screen.getByRole('link', { name: 'Masyu' }));
	expect(
		await screen.findByRole('heading', { name: 'Masyu' })
	).toBeInTheDocument();
	await waitFor(() => {
		expect(dispose).toHaveBeenCalledTimes(1);
	});
	expect(readDiscordLogin).not.toHaveBeenCalled();
	expect(window.location.pathname).toBe('/solvers/masyu');
	expect(document.title).toBe('Masyu solver | Belle Puzzles');
});

it('cleans up when leaving a solver without a sign-in round trip', async () => {
	await renderSolverRoute();
	fireEvent.click(screen.getByRole('button', { name: 'Load example' }));
	fireEvent.click(screen.getByRole('button', { name: 'Solve' }));
	fireEvent.click(screen.getByRole('link', { name: 'Home' }));
	expect(
		await screen.findByRole('heading', { name: 'Home page' })
	).toBeInTheDocument();
	expect(document.title).toBe('Belle Puzzles');
	expect(readDiscordLogin).not.toHaveBeenCalled();
	await waitFor(() => {
		expect(dispose).toHaveBeenCalledTimes(1);
	});
	fireEvent.click(screen.getByRole('link', { name: 'Solvers' }));
	expect(
		await screen.findByRole('heading', { name: 'Logic Puzzle Solvers' })
	).toBeInTheDocument();
	expect(document.title).toBe('Solvers | Belle Puzzles');
	expect(readDiscordLogin).not.toHaveBeenCalled();
});
