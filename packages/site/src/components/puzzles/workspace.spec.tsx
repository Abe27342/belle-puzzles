import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { WorkspaceRoute } from './workspace';

vi.mock('./huntSession', () => ({
	useHuntSession: () => ({
		puzzlehunt: {
			puzzles: [
				{
					id: 'a',
					name: 'First puzzle',
					sheetId: 'team-sheet',
					url: 'https://hunt.example/a',
				},
				{
					id: 'b',
					name: 'Second puzzle',
					url: 'https://hunt.example/b',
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

it('opens the editable sheet for the requested puzzle with direct links', () => {
	open('a');
	expect(screen.getByRole('link', { name: 'Back to hunt' })).toHaveAttribute(
		'href',
		'/hunt/team'
	);
	const sheet = 'https://docs.google.com/spreadsheets/d/team-sheet/edit';
	expect(screen.getByTitle('First puzzle spreadsheet')).toHaveAttribute(
		'src',
		sheet
	);
	expect(
		screen.getByRole('link', { name: 'Open sheet in tab' })
	).toHaveAttribute('href', sheet);
	expect(screen.getByRole('link', { name: 'Open puzzle' })).toHaveAttribute(
		'href',
		'https://hunt.example/a'
	);
});

it('keeps the puzzle accessible when there is no associated sheet', () => {
	open('b');
	expect(
		screen.getByText('No spreadsheet associated with this puzzle yet.')
	).toBeInTheDocument();
	expect(screen.getByRole('link', { name: 'Open puzzle' })).toHaveAttribute(
		'href',
		'https://hunt.example/b'
	);
});

it('links back to the hunt if the puzzle no longer exists', () => {
	open('missing');
	expect(screen.getByRole('alert')).toHaveTextContent('Puzzle not found');
	expect(screen.getByRole('link', { name: 'Open hunt' })).toHaveAttribute(
		'href',
		'/hunt/team'
	);
});
