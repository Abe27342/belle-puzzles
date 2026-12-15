import * as React from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
	accentColor,
	fillColor,
	neutralForegroundRest,
} from '@microsoft/fast-components';
import { expect, it, vi } from 'vitest';
import { headerTokens } from '@belle-puzzles/ui/theme';

it('restores the Light header on a fresh load and updates it when the theme changes', async () => {
	const query = '(prefers-color-scheme: dark)';
	const media = window.matchMedia(query);
	const changes = new EventTarget();
	let dark = true;
	vi.spyOn(window, 'matchMedia').mockReturnValue({
		...media,
		get matches() {
			return dark;
		},
		addEventListener: changes.addEventListener.bind(changes),
		removeEventListener: changes.removeEventListener.bind(changes),
	});
	const setDevice = (isDark: boolean) => {
		dark = isDark;
		act(() => {
			changes.dispatchEvent(new Event('change'));
		});
	};
	const expectTheme = (scheme: 'light' | 'dark') => {
		expect(document.documentElement.dataset.theme).toBe(scheme);
		const page = fillColor.getValueFor(document.body);
		const header = screen.getByRole('banner');
		const surface = headerTokens.surface.getValueFor(header);
		expect(surface.toColorString()).toBe(
			scheme === 'dark' ? '#252526' : '#243f43'
		);
		for (const background of [
			surface,
			headerTokens.hover.getValueFor(header),
			headerTokens.active.getValueFor(header),
		]) {
			expect(
				headerTokens.foreground.getValueFor(header).contrast(background)
			).toBeGreaterThanOrEqual(4.5);
			expect(
				headerTokens.focus.getValueFor(header).contrast(background)
			).toBeGreaterThanOrEqual(3);
		}
		expect(
			neutralForegroundRest.getValueFor(document.body).contrast(page)
		).toBeGreaterThanOrEqual(4.5);
		expect(accentColor.getValueFor(document.body).toColorString()).toBe(
			scheme === 'dark' ? '#4fa6eb' : '#062d4d'
		);
		expect(page.toColorString()).toBe(
			scheme === 'dark' ? '#1e1e1e' : '#ffffff'
		);
	};
	window.history.replaceState(null, '', '/settings');
	localStorage.setItem(
		'persist:root',
		JSON.stringify({
			_persist: JSON.stringify({ version: 3, rehydrated: true }),
			theme: JSON.stringify('light'),
		})
	);
	const { App } = await import('../app');
	const user = userEvent.setup();
	render(<App />);
	const system = await screen.findByRole('radio', { name: /System/ });
	expect(screen.getByRole('radio', { name: 'Light' })).toBeChecked();
	expectTheme('light');
	await user.click(system);
	expect(window.matchMedia).toHaveBeenCalledWith(query);
	expectTheme('dark');
	setDevice(false);
	expectTheme('light');

	await user.click(screen.getByRole('radio', { name: 'Dark' }));
	setDevice(true);
	setDevice(false);
	expectTheme('dark');
	await user.click(screen.getByRole('radio', { name: 'Light' }));
	setDevice(true);
	expectTheme('light');
	await user.click(system);
	expectTheme('dark');
	setDevice(false);
	expectTheme('light');
});
