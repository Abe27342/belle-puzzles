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
import { fetchLoginInfo } from './loaders';
import { setPostRedirectPath, getPostRedirectPath } from './redirect';
import { isLoggedIn } from './store/auth';
import { createSolverClient, prepareSolverWorker } from './solvers/client';

vi.mock('./loaders', async (importOriginal) => ({
	...(await importOriginal<typeof import('./loaders')>()),
	fetchLoginInfo: vi.fn(async () => null),
}));
vi.mock('./store/auth', async (importOriginal) => {
	const auth = await importOriginal<typeof import('./store/auth')>();
	return { ...auth, isLoggedIn: vi.fn(auth.isLoggedIn) };
});
vi.mock('./solvers/client', () => ({
	createSolverClient: vi.fn(),
	prepareSolverWorker: vi.fn(),
}));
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
		About: () => <h1>About</h1>,
		Login,
		Logout: () => <h1>Logout</h1>,
		LoginGate,
		Puzzles: () => <h1>Puzzles</h1>,
		Servers: () => <h1>Servers</h1>,
	};
});

const dispose = vi.fn();
beforeEach(() => {
	vi.clearAllMocks();
	vi.mocked(isLoggedIn).mockReturnValue(false);
	setPostRedirectPath(null);
	vi.mocked(prepareSolverWorker).mockImplementation(() => ({
		start: createSolverClient,
		dispose: vi.fn(),
	}));
	vi.mocked(createSolverClient).mockReturnValue({ next: vi.fn(), dispose });
	window.history.replaceState(null, '', '/solvers/sudoku');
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
	vi.mocked(fetch).mockResolvedValueOnce(
		new Response(JSON.stringify({ clientPrincipal: null }))
	);
	vi.mocked(isLoggedIn).mockReturnValue(true);
	render(
		<Provider store={store}>
			<Router />
		</Provider>
	);
	await screen.findByRole('heading', { name: 'Servers' });
	expect(window.location.pathname + window.location.search).toBe('/servers');
	expect(getPostRedirectPath()).toBeNull();
});

it('leaves Login for the requested hunt when the auth loader completes signed in', async () => {
	window.history.replaceState(
		null,
		'',
		'/login?postLoginPathname=%2Fhunt%2F123'
	);
	vi.mocked(fetchLoginInfo).mockImplementationOnce(async () => {
		vi.mocked(isLoggedIn).mockReturnValue(true);
		return null;
	});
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
		expect(prepareSolverWorker).toHaveBeenCalledTimes(1);
	});
	return view;
}

it('loads solver routes without running authentication loaders', async () => {
	await renderSolverRoute();
	expect(fetchLoginInfo).not.toHaveBeenCalled();
	expect(createSolverClient).not.toHaveBeenCalled();
	expect(prepareSolverWorker).toHaveBeenCalledTimes(1);
});

it('reuses an unused preloaded worker across puzzle types and hands it to the first solve', async () => {
	const idle = { start: createSolverClient, dispose: vi.fn() };
	vi.mocked(prepareSolverWorker).mockReturnValueOnce(idle);
	const view = await renderSolverRoute();
	fireEvent.click(screen.getByRole('link', { name: 'Masyu' }));
	await screen.findByRole('heading', { name: 'Masyu' });
	expect(prepareSolverWorker).toHaveBeenCalledTimes(1);
	expect(idle.dispose).not.toHaveBeenCalled();
	expect(createSolverClient).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole('button', { name: 'Load example' }));
	fireEvent.click(screen.getByRole('button', { name: 'Solve' }));
	expect(createSolverClient).toHaveBeenCalledTimes(1);
	expect(prepareSolverWorker).toHaveBeenCalledTimes(1);
	view.unmount();
	expect(dispose).toHaveBeenCalledTimes(1);
	expect(idle.dispose).not.toHaveBeenCalled();
});

it('disposes an unused preloaded worker when leaving solver routes', async () => {
	const idle = { start: createSolverClient, dispose: vi.fn() };
	vi.mocked(prepareSolverWorker).mockReturnValueOnce(idle);
	await renderSolverRoute();
	fireEvent.click(screen.getByRole('link', { name: 'Home' }));
	await screen.findByRole('heading', { name: 'Home page' });
	await waitFor(() => {
		expect(idle.dispose).toHaveBeenCalledTimes(1);
	});
	expect(createSolverClient).not.toHaveBeenCalled();
});

it('changes puzzle types through the SPA and disposes the old session', async () => {
	await renderSolverRoute();
	fireEvent.click(screen.getByRole('button', { name: 'Load example' }));
	fireEvent.click(screen.getByRole('button', { name: 'Solve' }));
	fireEvent.click(screen.getByRole('link', { name: 'Masyu' }));
	expect(
		await screen.findByRole('heading', { name: 'Masyu' })
	).toBeInTheDocument();
	await waitFor(() => {
		expect(dispose).toHaveBeenCalledTimes(1);
	});
	expect(fetchLoginInfo).not.toHaveBeenCalled();
	expect(window.location.pathname).toBe('/solvers/masyu');
});

it('preserves authentication loading on existing pages and cleans up when leaving a solver', async () => {
	await renderSolverRoute();
	fireEvent.click(screen.getByRole('button', { name: 'Load example' }));
	fireEvent.click(screen.getByRole('button', { name: 'Solve' }));
	fireEvent.click(screen.getByRole('link', { name: 'Home' }));
	expect(
		await screen.findByRole('heading', { name: 'Home page' })
	).toBeInTheDocument();
	expect(fetchLoginInfo).toHaveBeenCalledTimes(1);
	await waitFor(() => {
		expect(dispose).toHaveBeenCalledTimes(1);
	});
	fireEvent.click(screen.getByRole('link', { name: 'Solvers' }));
	expect(
		await screen.findByRole('heading', { name: 'Logic Puzzle Solvers' })
	).toBeInTheDocument();
	expect(fetchLoginInfo).toHaveBeenCalledTimes(1);
});
