import { createLocalStorageSetting } from '../useLocalStorage';

export const solveNotificationOptions = [
	['disabled', 'Disabled'],
	['active', 'Enabled for the currently open puzzle'],
	['all', 'Enabled on all puzzles'],
] as const;
type Preference = (typeof solveNotificationOptions)[number][0];

export const {
	useValue: useSolveNotificationPreference,
	set: setSolveNotificationPreference,
} = createLocalStorageSetting<Preference>(
	'belle.solveNotifications',
	(value) => (value === 'disabled' || value === 'all' ? value : 'active'),
	String
);
