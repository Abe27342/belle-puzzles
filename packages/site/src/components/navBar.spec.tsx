import * as React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Provider } from 'react-redux';
import { afterEach, expect, it, vi } from 'vitest';
import * as auth from '../store/auth';
import { store } from '../store/store';
import { NavBar } from './navBar';
import { discordApi } from '../services/discordApi';

afterEach(() => vi.restoreAllMocks());

const microsoftUser = {
	identityProvider: 'aad',
	userId: 'test',
	userDetails: 'long-account-name@example.test',
	userRoles: [],
};

function renderHeader(path: string) {
	return render(
		<Provider store={store}>
			<MemoryRouter initialEntries={[path]}>
				<Routes>
					<Route element={<NavBar />}>
						<Route path="*" element={<main>Page content</main>} />
					</Route>
				</Routes>
			</MemoryRouter>
		</Provider>
	);
}

it.each(['/solvers', '/solvers/sudoku', '/home'])(
	'uses the viewport pane layout only for solver routes: %s',
	(path) => {
		const { container } = renderHeader(path);
		expect(container.querySelector('.solver-site-layout') !== null).toBe(
			path.startsWith('/solvers')
		);
		expect(container.querySelector('header')).not.toBeNull();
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
		store.dispatch(discordApi.util.resetApiState());
		vi.spyOn(auth, 'getMicrosoftUser').mockReturnValue(microsoftUser);
		vi.spyOn(auth, 'isLoggedInToDiscord').mockReturnValue(true);
		vi.mocked(fetch).mockResolvedValueOnce(
			new Response(
				JSON.stringify({
					id: '123',
					username: 'puzzler',
					global_name,
				})
			)
		);
		renderHeader('/solvers');
		await userEvent.click(screen.getByRole('button', { name: 'Account' }));
		expect(
			await screen.findByRole('link', { name: label })
		).toHaveAttribute('href', 'https://discord.com/users/123');
	}
);

it('dismisses outside the header and on navigation, with a login link when signed out', async () => {
	renderHeader('/about');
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
});

it.each(['Microsoft', 'Discord'])(
	'offers to finish sign-in with only %s connected',
	(provider) => {
		vi.spyOn(auth, 'getMicrosoftUser').mockReturnValue(
			provider === 'Microsoft' ? microsoftUser : undefined
		);
		vi.spyOn(auth, 'isLoggedInToDiscord').mockReturnValue(
			provider === 'Discord'
		);
		renderHeader('/home');
		expect(
			screen.getByRole('link', { name: 'Finish sign-in' })
		).toHaveAttribute('href', '/login');
		expect(screen.queryByRole('button', { name: 'Account' })).toBeNull();
	}
);

it('keeps account access and keyboard dismissal when the Discord profile is unavailable', async () => {
	store.dispatch(discordApi.util.resetApiState());
	vi.spyOn(auth, 'getMicrosoftUser').mockReturnValue(microsoftUser);
	vi.spyOn(auth, 'isLoggedInToDiscord').mockReturnValue(true);
	vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 404 }));
	renderHeader('/solvers');
	const user = userEvent.setup();
	const trigger = screen.getByRole('button', { name: 'Account' });
	await user.click(trigger);
	expect(
		await screen.findByText('Connected (profile unavailable)')
	).toBeVisible();
	expect(screen.getByText(microsoftUser.userDetails)).toBeVisible();
	const signOut = screen.getByRole('link', { name: 'Sign out' });
	expect(signOut).toHaveAttribute('href', '/logout');
	await user.tab();
	expect(signOut).toHaveFocus();
	await user.keyboard('{Escape}');
	expect(trigger).toHaveAttribute('aria-expanded', 'false');
	expect(trigger).toHaveFocus();
});
