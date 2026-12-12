import {
	accentPalette,
	fillColor,
	isDark,
	neutralLayer1,
	neutralLayerFloating,
	PaletteRGB,
	type Swatch,
	SwatchRGB,
} from '@microsoft/fast-components';
import { DesignToken } from '@microsoft/fast-foundation';

// Keep working surfaces quiet without replacing the brand palette on FAST controls.
const sage = PaletteRGB.from(SwatchRGB.create(108 / 255, 148 / 255, 125 / 255));
const slate = PaletteRGB.from(SwatchRGB.create(0.49, 0.52, 0.54));
function surface(name: string, base: typeof neutralLayer1, contrast: number) {
	return DesignToken.create<SwatchRGB>(`site-${name}`).withDefault((el) => {
		const background = base.getValueFor(el);
		return (isDark(background) ? slate : sage).colorContrast(
			background,
			contrast
		);
	});
}

export const canvas = surface('canvas', neutralLayer1, 1.06);
export const panel = surface('panel', canvas, 1.08);
export const popup = surface('popup', neutralLayerFloating, 1.04);
export const placeholder = surface('placeholder', panel, 1.17);
export const rowHover = surface('row-hover', panel, 1.11);
export const popupHover = surface('popup-hover', popup, 1.11);
export const selection = surface('selection', panel, 1.2);
export const actionHover = surface('action-hover', selection, 1.18);
export const divider = surface('divider', panel, 1.35);
export const fieldStroke = surface('field-stroke', selection, 3);
export const focusStroke = DesignToken.create<Swatch>(
	'site-focus-stroke'
).withDefault((el) =>
	accentPalette
		.getValueFor(el)
		.colorContrast(actionHover.getValueFor(el), 4.5)
);

const errors = PaletteRGB.from(SwatchRGB.create(157 / 255, 22 / 255, 22 / 255));
export const errorForeground = DesignToken.create<SwatchRGB>(
	'site-error-foreground'
).withDefault((el) => errors.colorContrast(fillColor.getValueFor(el), 7));
