import { fastButton, buttonStyles } from '@microsoft/fast-components';
import { css } from '@microsoft/fast-element';
import { provideReactWrapper } from '@microsoft/fast-react-wrapper';
import * as React from 'react';
import { designSystem } from './theme';

const button = fastButton({
	styles: (ctx, def) => css`
		${buttonStyles(ctx, def)}
		.control {
			align-items: center !important;
		}
	`,
});

export const Button = provideReactWrapper(React, designSystem).wrap(button);
