import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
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
	render(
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
		'Open original puzzle',
		'Open in Google Sheets',
		'Open Discord channel',
		'Solve',
	]);
	expect(screen.getByRole('separator').nextElementSibling).toBe(items[3]);
	expect(items.slice(0, 3).map((item) => item.getAttribute('href'))).toEqual([
		'https://hunt.example/a',
		sheet.replace('/edit', ''),
		'discord://discord.com/channels/team/chat',
	]);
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
		'Spreadsheet pending',
		'Discord pending',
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
