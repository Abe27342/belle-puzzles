import { fastButton, buttonStyles } from '@microsoft/fast-components';
import { css } from '@microsoft/fast-element';

export const button = fastButton({
	styles: (ctx, def) => css`
		${buttonStyles(ctx, def)}
		.control {
			align-items: center !important;
		}
	`,
});
