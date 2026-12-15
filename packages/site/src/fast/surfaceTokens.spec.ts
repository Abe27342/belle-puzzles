import { neutralForegroundRest } from '@microsoft/fast-components';
import { afterEach, expect, it } from 'vitest';
import { applyColorScheme } from '@belle-puzzles/ui/theme';
import {
	actionHover,
	canvas,
	errorForeground,
	fieldStroke,
	focusStroke,
	panel,
	popup,
	popupHover,
	rowHover,
	selection,
} from '@belle-puzzles/ui/surfaceTokens';

afterEach(() => applyColorScheme('light'));

it.each(['light', 'dark'] as const)(
	'keeps working surfaces readable and focus distinct in %s mode',
	(scheme) => {
		applyColorScheme(scheme);
		const el = document.body;
		for (const surface of [
			canvas,
			panel,
			popup,
			rowHover,
			popupHover,
			selection,
			actionHover,
		]) {
			const background = surface.getValueFor(el);
			expect(
				neutralForegroundRest.getValueFor(el).contrast(background)
			).toBeGreaterThanOrEqual(4.5);
			expect(
				focusStroke.getValueFor(el).contrast(background)
			).toBeGreaterThanOrEqual(3);
		}
		for (const surface of [canvas, panel, popup]) {
			expect(
				errorForeground
					.getValueFor(el)
					.contrast(surface.getValueFor(el))
			).toBeGreaterThanOrEqual(4.5);
			expect(
				fieldStroke.getValueFor(el).contrast(surface.getValueFor(el))
			).toBeGreaterThanOrEqual(3);
		}
	}
);
