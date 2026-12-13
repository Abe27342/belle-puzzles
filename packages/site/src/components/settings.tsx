import * as React from 'react';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { setTheme } from '../store/theme';
import {
	setSolveNotificationPreference,
	solveNotificationOptions,
	useSolveNotificationPreference,
} from '../store/solveNotifications';

const themes = [
	['system', 'System (follow device setting)'],
	['light', 'Light'],
	['dark', 'Dark'],
] as const;

export function Settings() {
	const theme = useAppSelector((state) => state.theme);
	const solveNotifications = useSolveNotificationPreference();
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
			<fieldset className="site-panel">
				<legend>Solve notifications</legend>
				<p>
					The active puzzle is the one open in this tab. Choose
					“Enabled on all puzzles” to also see solves on the hunt
					overview.
				</p>
				{solveNotificationOptions.map(([value, label]) => (
					<label key={value}>
						<input
							type="radio"
							name="solve-notifications"
							value={value}
							checked={solveNotifications === value}
							onChange={() =>
								setSolveNotificationPreference(value)
							}
						/>
						{label}
					</label>
				))}
			</fieldset>
			<p>Your choices are saved in this browser.</p>
		</main>
	);
}
