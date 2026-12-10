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
import * as unwrappedComponents from './unwrapped';
import { DesignToken } from '@microsoft/fast-foundation';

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

export const headerPalette = DesignToken.create<PaletteRGB>({
	name: 'site-header-palette',
	cssCustomPropertyName: null,
}).withDefault(palettes.light.header);

typeRampBaseFontSize.withDefault('16px');
controlCornerRadius.withDefault(5);

export function applyColorScheme(scheme: keyof typeof palettes) {
	const palette = palettes[scheme];
	baseLayerLuminance.withDefault(palette.base);
	neutralColor.withDefault(palette.neutral);
	accentColor.withDefault(palette.accent);
	headerPalette.withDefault(palette.header);
	neutralForegroundRest.withDefault((el) =>
		scheme === 'dark' &&
		editorText.contrast(fillColor.getValueFor(el)) >= 4.5
			? editorText
			: neutralForegroundRecipe.getValueFor(el).evaluate(el)
	);
	document.documentElement.dataset.theme = scheme;
}

const errorPalette = PaletteRGB.from(rgb(157, 22, 22));
DesignToken.create<SwatchRGB>('solver-error-foreground').withDefault(
	(element) => errorPalette.colorContrast(fillColor.getValueFor(element), 7)
);

export const designSystem = provideFASTDesignSystem();
designSystem.register(...Object.keys(unwrappedComponents));
