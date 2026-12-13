import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import siteHtml from '../../../index.html?raw';
import { WorkspaceRoute } from './workspace';

vi.mock('./huntSession', () => ({
	useHuntSession: () => ({
		puzzlehunt: {
			puzzles: [
				{
					id: 'a',
					type: 'puzzle',
					name: 'First puzzle',
					sheetId: 'team-sheet',
					answer: 'BINGO',
					discord: { channelId: 'chat' },
					url: 'https://hunt.example/a',
				},
				{
					id: 'b',
					type: 'puzzle',
					name: 'Second puzzle',
					url: 'https://hunt.example/b',
				},
				{
					id: 'c',
					type: 'puzzle',
					name: 'Third puzzle',
					url: 'http://example.test/unsafe',
				},
			],
		},
	}),
}));

function open(id: string) {
	return render(
		<MemoryRouter initialEntries={[`/hunt/team/puzzle/${id}`]}>
			<Routes>
				<Route
					path="/hunt/:guildId/puzzle/:puzzleId"
					element={<WorkspaceRoute />}
				/>
			</Routes>
		</MemoryRouter>
	);
}

it('swaps both tab icons on a workspace and restores the original icons on exit', () => {
	const head = new DOMParser().parseFromString(siteHtml, 'text/html').head;
	const links = [
		...head.querySelectorAll<HTMLLinkElement>('link[rel$="icon"]'),
	];
	const tabs = links.filter((link) => link.rel === 'icon');
	document.head.append(...links);
	const originals = links.map((link) => link.href);
	try {
		const page = open('b'); // A workspace does not need a provisioned sheet.
		expect(tabs.map((link) => new URL(link.href).pathname)).toEqual([
			'/workspace-favicon-32x32.png',
			'/workspace-favicon-16x16.png',
		]);
		links.forEach((link, index) => {
			if (link.rel !== 'icon') {
				expect(link.href).toBe(originals[index]);
			}
		});
		page.unmount();
		expect(links.map((link) => link.href)).toEqual(originals);
	} finally {
		links.forEach((link) => link.remove());
	}
});

it('keeps the sheet mounted while showing and dismissing its controls', async () => {
	const user = userEvent.setup();
	open('a');
	const handle = screen.getByLabelText('Belle workspace controls');
	const frame = screen.getByTitle('First puzzle spreadsheet');
	const back = screen.getByLabelText('Back to hunt');
	expect(handle).toBeVisible();
	expect(back).not.toBeVisible();
	await user.click(handle);
	expect(back).toBeVisible();
	expect(screen.getByRole('link', { name: 'Back to hunt' })).toHaveAttribute(
		'href',
		'/hunt/team'
	);
	const sheet = 'https://docs.google.com/spreadsheets/d/team-sheet/edit';
	expect(screen.getByTitle('First puzzle spreadsheet')).toHaveAttribute(
		'src',
		sheet
	);
	expect(screen.getByRole('link', { name: 'First puzzle' })).toHaveAttribute(
		'href',
		'https://hunt.example/a'
	);
	expect(screen.getByRole('status')).toHaveTextContent('Answer: BINGO');
	const more = screen.getByRole('button', { name: 'Puzzle actions' });
	await user.click(more);
	const items = screen.getAllByRole('menuitem');
	expect(items.map((item) => item.textContent)).toEqual([
		'Puzzle page',
		'Google sheet',
		'Discord channel',
		'Solve',
	]);
	expect(screen.getByText('Open...')).toBeVisible();
	expect(
		screen.getByRole('separator', { name: 'Actions' }).nextElementSibling
	).toBe(items[3]);
	expect(items.slice(0, 3).map((item) => item.getAttribute('href'))).toEqual([
		'https://hunt.example/a',
		sheet.replace('/edit', ''),
		'discord://discord.com/channels/team/chat',
	]);
	expect(items[0]).toHaveFocus();
	await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
	expect(items[3]).toHaveFocus();
	await user.keyboard('{Home}');
	expect(items[0]).toHaveFocus();
	await user.keyboard('{Escape}');
	expect(more).toHaveFocus();
	expect(screen.queryByRole('menu')).toBeNull();
	expect(back).toBeVisible();
	back.focus();
	await user.keyboard('{Escape}');
	expect(handle).toHaveFocus();
	expect(back).not.toBeVisible();
	await user.click(handle);
	expect(back).toBeVisible();
	fireEvent.focus(frame);
	expect(back).not.toBeVisible();
	expect(screen.getByTitle('First puzzle spreadsheet')).toBe(frame);
});

it('keeps the puzzle accessible when there is no associated sheet', () => {
	open('b');
	expect(screen.queryByLabelText('Belle workspace controls')).toBeNull();
	expect(
		screen.getByText('No spreadsheet associated with this puzzle yet.')
	).toBeInTheDocument();
	expect(screen.getByRole('link', { name: 'Second puzzle' })).toHaveAttribute(
		'href',
		'https://hunt.example/b'
	);
});

it('keeps an unlinked title readable and shows unavailable destinations in the menu', async () => {
	open('c');
	expect(screen.getByText('Third puzzle')).toBeVisible();
	expect(screen.queryByRole('link', { name: 'Third puzzle' })).toBeNull();
	expect(screen.queryByRole('status')).toBeNull();
	await userEvent.click(
		screen.getByRole('button', { name: 'Puzzle actions' })
	);
	for (const name of [
		'No HTTPS puzzle link',
		'Google sheet (pending)',
		'Discord channel (pending)',
	]) {
		expect(screen.getByRole('menuitem', { name })).toHaveAttribute(
			'aria-disabled',
			'true'
		);
	}
});

it('links back to the hunt if the puzzle no longer exists', () => {
	open('missing');
	expect(screen.getByRole('alert')).toHaveTextContent('Puzzle not found');
	expect(screen.getByRole('link', { name: 'Open hunt' })).toHaveAttribute(
		'href',
		'/hunt/team'
	);
});

it('drags the Belle tab without toggling, remembers its relative position, and still accepts taps', () => {
	const key = 'belle.workspace.tabPosition';
	localStorage.removeItem(key);
	try {
		const page = open('a');
		const tab = screen.getByLabelText('Belle workspace controls');
		const rail = tab.closest('header');
		const details = tab.closest('details');
		const position = () =>
			Number(rail.style.getPropertyValue('--tab-position'));
		const capture = vi.fn();
		Object.defineProperty(tab, 'setPointerCapture', { value: capture });
		for (const [el, width] of [
			[rail, 880],
			[tab, 80],
		] as const) {
			vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
				...el.getBoundingClientRect(),
				width,
			});
		}
		const pointer = (kind: string, clientX: number) => {
			const event = new MouseEvent(kind, {
				bubbles: true,
				clientX,
				button: 0,
			});
			Object.defineProperties(event, {
				pointerId: { value: 1 },
				isPrimary: { value: true },
			});
			fireEvent(tab, event);
		};
		expect(position()).toBe(0.5);
		pointer('pointerdown', 440);
		expect(capture).toHaveBeenCalledWith(1);
		pointer('pointermove', 640);
		expect(position()).toBe(0.75);
		expect(localStorage.getItem(key)).toBeNull();
		pointer('pointerup', 640);
		fireEvent.click(tab, { detail: 1 });
		expect(details.open).toBe(false);
		expect(localStorage.getItem(key)).toBe('0.75');

		pointer('pointerdown', 640);
		pointer('pointerup', 642);
		fireEvent.click(tab, { detail: 1 });
		expect(details.open).toBe(true);
		pointer('pointerdown', 640);
		pointer('pointermove', -1000);
		expect(position()).toBe(0);
		pointer('pointercancel', -1000);
		expect(position()).toBe(0.75);
		expect(details.open).toBe(true);

		page.unmount();
		open('a');
		const restored = screen.getByLabelText('Belle workspace controls');
		expect(
			restored.closest('header').style.getPropertyValue('--tab-position')
		).toBe('0.75');
		fireEvent.keyDown(restored, { key: 'ArrowLeft' });
		expect(localStorage.getItem(key)).toBe('0.7');
	} finally {
		localStorage.removeItem(key);
	}
});
