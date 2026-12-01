import * as React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Provider } from 'react-redux';
import { expect, it } from 'vitest';
import { store } from '../store/store';
import { NavBar } from './navBar';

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
	await user.click(screen.getByRole('link', { name: 'Login' }));
	expect(trigger).toHaveAttribute('aria-expanded', 'false');
	expect(screen.getByRole('link', { current: 'page' })).toHaveAttribute(
		'href',
		'/login'
	);
});
