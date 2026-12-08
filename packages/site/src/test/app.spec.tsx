import * as React from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
	baseLayerLuminance,
	StandardLuminance,
} from '@microsoft/fast-components';
import { expect, it, vi } from 'vitest';
import { App } from '../app';

it('follows the device theme live unless Settings explicitly selects light or dark', async () => {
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
		expect(document.documentElement.style.colorScheme).toBe(scheme);
		expect(baseLayerLuminance.getValueFor(document.body)).toBe(
			scheme === 'dark'
				? StandardLuminance.DarkMode
				: StandardLuminance.LightMode
		);
	};
	window.history.replaceState(null, '', '/settings');
	const user = userEvent.setup();
	render(<App />);
	const system = await screen.findByRole('radio', { name: /System/ });
	expect(system).toBeChecked();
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
