import * as React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { DOM } from '@microsoft/fast-element';
import { Anchor, Button, Dialog } from './reactComponents';

function Location() {
	return <output>{useLocation().pathname}</output>;
}

it('navigates to solvers without reloading the document', () => {
	render(
		<MemoryRouter initialEntries={['/home']}>
			<Anchor href="/solvers">Solvers</Anchor>
			<Location />
		</MemoryRouter>
	);
	const defaultAllowed = fireEvent.click(screen.getByText('Solvers'));
	expect(defaultAllowed).toBe(false);
	expect(screen.getByRole('status')).toHaveTextContent('/solvers');
});

it.each(['button', 'link'])(
	'includes a styled %s in the FAST dialog tab order',
	(kind) => {
		render(
			<MemoryRouter>
				<Dialog modal>
					<input aria-label="Name" />
					<input aria-label="URL" />
					{kind === 'button' ? (
						<Button>Next</Button>
					) : (
						<Anchor href="/solvers">Next</Anchor>
					)}
					<Button disabled>Unavailable</Button>
				</Dialog>
			</MemoryRouter>
		);
		DOM.processUpdates();
		const name = screen.getByRole('textbox', { name: 'Name' });
		const url = screen.getByRole('textbox', { name: 'URL' });
		const next = screen.getByText('Next');
		const control = next.shadowRoot.querySelector(
			kind === 'button' ? 'button' : 'a'
		);
		const disabled = screen
			.getByText('Unavailable')
			.shadowRoot.querySelector('button');
		// jsdom has no layout. Give the visible controls a box, not FAST's hidden form proxies.
		const rect = document.body.getBoundingClientRect();
		for (const el of [name, url, control, disabled]) {
			vi.spyOn(el, 'getClientRects').mockReturnValue(
				Object.assign([rect], {
					item: (i: number) => (i === 0 ? rect : null),
				})
			);
		}
		url.focus();
		// URL is not the last tab stop: allow the browser to advance to Next.
		expect(fireEvent.keyDown(url, { key: 'Tab' })).toBe(true);
		name.focus();
		fireEvent.keyDown(name, { key: 'Tab', shiftKey: true });
		expect(next).toHaveFocus();
		expect(next.shadowRoot.activeElement).toBe(control);
		fireEvent.keyDown(control, { key: 'Tab', composed: true });
		expect(name).toHaveFocus();
	}
);
