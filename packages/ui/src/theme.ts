import {
	accentColor,
	baseLayerLuminance,
	controlCornerRadius,
	fillColor,
	neutralColor,
	neutralForegroundRecipe,
	neutralForegroundRest,
	PaletteRGB,
	provideFASTDesignSystem,
	StandardLuminance,
	SwatchRGB,
	typeRampBaseFontSize,
} from '@microsoft/fast-components';
import { DesignToken } from '@microsoft/fast-foundation';
import './surfaceTokens';

/*
 * Other useful design tokens provided by @microsoft/fast-components:
 * - Layout and type: baseHeightMultiplier, bodyFont, density, designUnit,
 *   typeRampBaseFontSize, typeRampBaseLineHeight.
 * - Fills: neutralFillRecipe, neutralFillRest, neutralFillHover, neutralFillActive,
 *   neutralFillStealthRecipe, neutralFillStealthRest, neutralFillStealthHover,
 *   neutralFillStealthActive.
 * - Text, focus and borders: neutralForegroundRest, disabledOpacity,
 *   focusStrokeOuter, focusStrokeWidth, strokeWidth.
 * - Palettes: neutralPalette, accentPalette.
 *
 * Preview palettes and contrast: https://color.fast.design/
 * FAST design system tutorial:
 * https://github.com/microsoft/fast/blob/df9a22c9ffb2d97eeeb3e37ebd98a57b3f892144/examples/design-system-tutorial/src/main.ts
 */

function rgb(r: number, g: number, b: number) {
	return SwatchRGB.create(r / 255, g / 255, b / 255);
}

const palettes = {
	light: {
		base: StandardLuminance.LightMode,
		neutral: rgb(108, 195, 143),
		header: PaletteRGB.from(rgb(36, 63, 67)),
		accent: rgb(6, 45, 77),
	},
	dark: {
		base: 0x1e / 255,
		neutral: rgb(128, 128, 128),
		header: PaletteRGB.from(rgb(37, 37, 38)),
		accent: rgb(79, 166, 235),
	},
};
const editorText = rgb(212, 212, 212);

// The header is a distinct surface, not a scoped override of the page's fill.
export const headerTokens = {
	surface: DesignToken.create<SwatchRGB>('site-header-surface'),
	foreground: DesignToken.create<SwatchRGB>('site-header-foreground'),
	hover: DesignToken.create<SwatchRGB>('site-header-hover'),
	active: DesignToken.create<SwatchRGB>('site-header-active'),
	divider: DesignToken.create<SwatchRGB>('site-header-divider'),
	focus: DesignToken.create<SwatchRGB>('site-header-focus'),
};

typeRampBaseFontSize.withDefault('16px');
controlCornerRadius.withDefault(5);

export function applyColorScheme(scheme: keyof typeof palettes) {
	const palette = palettes[scheme];
	baseLayerLuminance.withDefault(palette.base);
	neutralColor.withDefault(palette.neutral);
	accentColor.withDefault(palette.accent);
	const { header } = palette;
	headerTokens.surface.withDefault(header.source);
	headerTokens.foreground.withDefault(
		scheme === 'dark' ? editorText : rgb(255, 255, 255)
	);
	headerTokens.hover.withDefault(header.colorContrast(header.source, 1.4));
	headerTokens.active.withDefault(header.colorContrast(header.source, 1.8));
	headerTokens.divider.withDefault(header.colorContrast(header.source, 1.6));
	headerTokens.focus.withDefault(header.colorContrast(header.source, 7));
	neutralForegroundRest.withDefault((el) =>
		scheme === 'dark' &&
		editorText.contrast(fillColor.getValueFor(el)) >= 4.5
			? editorText
			: neutralForegroundRecipe.getValueFor(el).evaluate(el)
	);
	document.documentElement.dataset.theme = scheme;
	document
		.querySelector('meta[name="theme-color"]')
		?.setAttribute('content', header.source.toColorString());
}

export const designSystem = provideFASTDesignSystem();

export function followSystemColorScheme() {
	const media = window.matchMedia('(prefers-color-scheme: dark)');
	const sync = () => applyColorScheme(media.matches ? 'dark' : 'light');
	sync();
	media.addEventListener('change', sync);
	return () => media.removeEventListener('change', sync);
}
