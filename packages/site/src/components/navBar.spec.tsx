import * as React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
	MemoryRouter,
	Route,
	Routes,
	useNavigationType,
} from 'react-router-dom';
import { Provider } from 'react-redux';
import { afterEach, expect, it, vi } from 'vitest';
import * as auth from '../store/auth';
import * as session from '../store/logout';
import { store } from '../store/store';
import { Login } from './login';
import { Logout } from './logout';
import { NavBar } from './navBar';

afterEach(() => vi.restoreAllMocks());

function Home() {
	return <main>Home via {useNavigationType()}</main>;
}

function renderHeader(path: string) {
	return render(
		<Provider store={store}>
			<MemoryRouter initialEntries={[path]}>
				<Routes>
					<Route path="/logout" element={<Logout />} />
					<Route element={<NavBar />}>
						<Route path="/login" element={<Login />} />
						<Route path="/home" element={<Home />} />
						<Route path="*" element={<main>Page content</main>} />
					</Route>
				</Routes>
			</MemoryRouter>
		</Provider>
	);
}

it.each([
	['/solvers', true],
	['/solvers/sudoku', true],
	['/isolated/solvers/', true],
	['/isolated/solvers/sudoku', true],
	['/isolated/solvers-extra', false],
	['/home', false],
] as const)(
	'uses the viewport pane layout only for solver routes: %s',
	(path, solverLayout) => {
		const { container } = renderHeader(path);
		expect(container.querySelector('.solver-site-layout') !== null).toBe(
			solverLayout
		);
		expect(container.querySelector('header')).not.toBeNull();
	}
);

it('enters and leaves the canonical solver via SPA navigation', () => {
	renderHeader('/home');
	const solvers = screen.getByRole('link', { name: 'Logic Puzzle Solvers' });
	expect(solvers).toHaveAttribute('href', '/solvers');
	fireEvent.click(solvers);
	expect(screen.getByRole('main')).toHaveTextContent('Page content');
	fireEvent.click(screen.getByRole('link', { name: 'Home' }));
	expect(screen.getByRole('main')).toHaveTextContent('Home via PUSH');
});

function clickWouldReload(link: HTMLElement): boolean {
	let wouldReload = false;
	document.addEventListener(
		'click',
		(event) => {
			// Check whether React Router intercepted the click, then keep jsdom
			// from attempting a real document navigation.
			wouldReload = !event.defaultPrevented;
			event.preventDefault();
		},
		{ once: true }
	);
	fireEvent.click(link);
	return wouldReload;
}

it.each([true, false])(
	'stays isolated for solver home, but reloads every site exit (signed in: %s)',
	(signedIn) => {
		vi.spyOn(auth, 'isLoggedIn').mockReturnValue(signedIn);
		renderHeader('/isolated/solvers/sudoku');
		const solvers = screen.getByRole('link', {
			name: 'Logic Puzzle Solvers',
			current: 'page',
		});
		expect(solvers).toHaveAttribute('href', '/isolated/solvers');
		expect(clickWouldReload(solvers)).toBe(false);
		if (signedIn) {
			fireEvent.click(screen.getByRole('button', { name: 'Account' }));
		}
		for (const name of [
			'Belle Puzzles',
			'Home',
			'About',
			'Puzzlehunt Viewer',
			...(signedIn ? ['Settings', 'Sign out'] : ['Sign in']),
		]) {
			expect(clickWouldReload(screen.getByRole('link', { name }))).toBe(
				true
			);
		}
	}
);

it('opens from the keyboard, tabs into the links, and restores focus on Escape', async () => {
	renderHeader('/solvers/sudoku');
	const user = userEvent.setup();
	const trigger = screen.getByRole('button', {
		name: 'Main navigation',
	});
	trigger.focus();
	await user.keyboard('{Enter}');
	expect(trigger).toHaveAttribute('aria-expanded', 'true');
	await user.tab();
	const nav = within(screen.getByRole('navigation', { name: 'Primary' }));
	expect(nav.getByRole('link', { name: 'Home' })).toHaveFocus();
	expect(nav.getByRole('link', { current: 'page' })).toHaveTextContent(
		'Logic Puzzle Solvers'
	);
	await user.keyboard('{Escape}');
	expect(trigger).toHaveAttribute('aria-expanded', 'false');
	expect(trigger).toHaveFocus();
});

it.each([
	['Puzzle Fan', 'Puzzle Fan @puzzler'],
	['puzzler', '@puzzler'],
	[null, '@puzzler'],
])(
	'links the Discord identity with display name %s',
	async (global_name, label) => {
		vi.spyOn(auth, 'isLoggedIn').mockReturnValue(true);
		vi.spyOn(auth, 'getDiscordUser').mockReturnValue({
			id: '123',
			username: 'puzzler',
			avatar: 'portrait',
			global_name,
		});
		vi.mocked(fetch).mockClear();
		renderHeader('/solvers');
		const user = userEvent.setup();
		const trigger = screen.getByRole('button', { name: 'Account' });
		expect(trigger.querySelector('img')).toHaveAttribute(
			'src',
			'https://cdn.discordapp.com/avatars/123/portrait.png?size=64'
		);
		expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull();
		trigger.focus();
		await user.keyboard('{Enter}');
		expect(trigger).toHaveAttribute('aria-expanded', 'true');
		const panel = document.getElementById(
			trigger.getAttribute('aria-controls')!
		)!;
		const profile = within(panel).getByRole('link', { name: label });
		expect(profile).toHaveAttribute(
			'href',
			'https://discord.com/users/123'
		);
		await user.tab();
		expect(profile).toHaveFocus();
		await user.tab();
		const settings = within(panel).getByRole('link', { name: 'Settings' });
		expect(settings).toHaveFocus();
		expect(settings).toHaveAttribute('href', '/settings');
		await user.tab();
		expect(
			within(panel).getByRole('link', { name: 'Sign out' })
		).toHaveFocus();
		await user.keyboard('{Escape}');
		expect(trigger).toHaveAttribute('aria-expanded', 'false');
		expect(trigger).toHaveFocus();
		expect(fetch).not.toHaveBeenCalled();
	}
);

it('dismisses outside the header and on navigation, with a login link when signed out', async () => {
	renderHeader('/about');
	expect(screen.queryByRole('button', { name: 'Account' })).toBeNull();
	const user = userEvent.setup();
	const trigger = screen.getByRole('button', {
		name: 'Main navigation',
	});
	await user.click(trigger);
	await user.click(screen.getByRole('main'));
	expect(trigger).toHaveAttribute('aria-expanded', 'false');
	await user.click(trigger);
	await user.click(screen.getByRole('link', { name: 'Sign in' }));
	expect(trigger).toHaveAttribute('aria-expanded', 'false');
	expect(screen.getByRole('link', { current: 'page' })).toHaveAttribute(
		'href',
		'/login'
	);
	expect(screen.queryByRole('alert')).toBeNull();
});

it('announces a failed Discord callback and retries with the requested destination', async () => {
	const authorize = vi.spyOn(auth, 'authorizeToDiscord').mockResolvedValue();
	const destination = '/hunt/123?view=grid#puzzle';
	const params = new URLSearchParams({
		error: 'discord',
		postLoginPathname: destination,
	});
	renderHeader(`/login?${params}`);
	expect(screen.getByRole('alert')).toHaveTextContent(
		'Discord sign-in failed. Please try again.'
	);
	await userEvent.click(screen.getByText('Sign in with Discord'));
	expect(authorize).toHaveBeenCalledOnce();
	expect(authorize).toHaveBeenCalledWith(destination);
});

it('keeps account access and keyboard dismissal when the Discord profile is unavailable', async () => {
	vi.spyOn(auth, 'isLoggedIn').mockReturnValue(true);
	vi.spyOn(auth, 'getDiscordUser').mockReturnValue(undefined);
	renderHeader('/solvers');
	const user = userEvent.setup();
	const trigger = screen.getByRole('button', { name: 'Account' });
	await user.click(trigger);
	expect(screen.getByText('Connected (profile unavailable)')).toBeVisible();
	const signOut = screen.getByRole('link', { name: 'Sign out' });
	expect(signOut).toHaveAttribute('href', '/logout');
	await user.tab();
	expect(screen.getByRole('link', { name: 'Settings' })).toHaveFocus();
	await user.tab();
	expect(signOut).toHaveFocus();
	await user.keyboard('{Escape}');
	expect(trigger).toHaveAttribute('aria-expanded', 'false');
	expect(trigger).toHaveFocus();
});

it('replaces the logout route with home once session cleanup finishes', async () => {
	let finish!: () => void;
	const cleanup = new Promise<void>((resolve) => {
		finish = resolve;
	});
	const logout = vi.spyOn(session, 'logout').mockReturnValue(() => cleanup);
	renderHeader('/logout');
	expect(logout).toHaveBeenCalledOnce();
	expect(screen.queryByRole('main')).toBeNull();
	finish();
	expect(await screen.findByRole('main')).toHaveTextContent(
		'Home via REPLACE'
	);
});
