import { fastAnchor, anchorStyles } from '@microsoft/fast-components';
import { css } from '@microsoft/fast-element';

export const anchor = fastAnchor({
	styles: (ctx, def) => css`
		${anchorStyles(ctx, def)}
		.control {
			align-items: center !important;
		}
	`,
});
