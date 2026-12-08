import {
	baseLayerLuminance,
	provideFASTDesignSystem,
	StandardLuminance,
	typeRampBaseFontSize,
} from '@microsoft/fast-components';
import * as unwrappedComponents from './unwrapped';
import { DesignToken } from '@microsoft/fast-foundation';
import {
	neutralColor,
	accentColor,
	PaletteRGB,
	SwatchRGB,
	controlCornerRadius,
	fillColor,
} from '@microsoft/fast-components';

/**
 * Some other useful design tokens provided by @microsoft/fast-components:
 *   baseHeightMultiplier,
 *   bodyFont,
 *   density,
 *   designUnit,
 *   disabledOpacity,
 *   focusStrokeOuter,
 *   focusStrokeWidth,
 *   neutralFillActive,
 *   neutralFillHover,
 *   neutralFillRecipe,
 *   neutralFillRest,
 *   neutralFillStealthActive,
 *   neutralFillStealthHover,
 *   neutralFillStealthRecipe,
 *   neutralFillStealthRest,
 *   neutralForegroundRest,
 *   strokeWidth,
 *   typeRampBaseFontSize,
 *   typeRampBaseLineHeight,
 *   neutralFillRecipe
 *   neutralPalette
 */

// https://github.com/microsoft/fast/blob/df9a22c9ffb2d97eeeb3e37ebd98a57b3f892144/examples/design-system-tutorial/src/main.ts
// neutralPalette.withDefault(PaletteRGB.from({ r: 139, g: 137, b: 137 }));
// accentPalette.withDefault(PaletteRGB.from({ r: 0, g: 120, b: 212 }));
// Useful website: https://color.fast.design/
// Eucalyptus green #6cc38f .
neutralColor.withDefault(SwatchRGB.create(108 / 255, 195 / 255, 143 / 255));

typeRampBaseFontSize.withDefault('16px');
controlCornerRadius.withDefault(5);
accentColor.withDefault(
	SwatchRGB.from({ r: 6 / 256, g: 45 / 256, b: 77 / 256 })
);

export function applyColorScheme(scheme: 'light' | 'dark') {
	baseLayerLuminance.withDefault(
		scheme === 'dark'
			? StandardLuminance.DarkMode
			: StandardLuminance.LightMode
	);
	document.documentElement.style.colorScheme = scheme;
}

// Ink teal #243f43 .
export const headerPalette = PaletteRGB.from(
	SwatchRGB.create(36 / 255, 63 / 255, 67 / 255)
);

const errorPalette = PaletteRGB.from(
	SwatchRGB.create(157 / 255, 22 / 255, 22 / 255)
);
DesignToken.create<SwatchRGB>('solver-error-foreground').withDefault(
	(element) => errorPalette.colorContrast(fillColor.getValueFor(element), 7)
);

export const designSystem = provideFASTDesignSystem();
designSystem.register(...Object.keys(unwrappedComponents));
