import * as React from 'react';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { setTheme } from '../store/theme';

const themes = [
	['system', 'System (follow device setting)'],
	['light', 'Light'],
	['dark', 'Dark'],
] as const;

export function Settings() {
	const theme = useAppSelector((state) => state.theme);
	const dispatch = useAppDispatch();
	return (
		<main className="site-page site-settings">
			<h1>Settings</h1>
			<fieldset className="site-panel">
				<legend>Theme</legend>
				{themes.map(([value, label]) => (
					<label key={value}>
						<input
							type="radio"
							name="theme"
							value={value}
							checked={theme === value}
							onChange={() => dispatch(setTheme(value))}
						/>
						{label}
					</label>
				))}
			</fieldset>
			<p>Your choice is saved in this browser.</p>
		</main>
	);
}
