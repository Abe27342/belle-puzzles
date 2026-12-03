import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { WorkspaceRoute } from './workspace';

const first = {
	id: 'a',
	name: 'First puzzle',
	sheetId: 'team-sheet',
	url: 'https://hunt.example/puzzle?part=1',
};
const second = {
	id: 'b',
	name: 'Second puzzle',
	url: 'https://hunt.example/puzzle?part=2',
};
vi.mock('./puzzles', () => ({
	useHuntSession: () => ({ puzzlehunt: { puzzles: [first, second] } }),
}));

afterEach(() => vi.unstubAllGlobals());

function open(path: string) {
	render(
		<MemoryRouter initialEntries={[path]}>
			<Routes>
				<Route
					path="/workspace/:guildId/:puzzleId?"
					element={<WorkspaceRoute />}
				/>
			</Routes>
		</MemoryRouter>
	);
}

function installExtension(sourceUrl: string) {
	const commands: { type: string; url?: string }[] = [];
	vi.stubGlobal('chrome', {
		runtime: {
			sendMessage(
				_id: string,
				command: (typeof commands)[number],
				reply: (value: object) => void
			) {
				commands.push(command);
				reply({ ok: true, sourceUrl, canSplit: true });
			},
		},
	});
	return commands;
}

it('opens an editable sheet with a direct puzzle link and no extension', () => {
	open('/workspace/team/a');
	expect(screen.getByTitle('First puzzle spreadsheet')).toHaveAttribute(
		'src',
		'https://docs.google.com/spreadsheets/d/team-sheet/edit'
	);
	expect(screen.getByRole('link', { name: 'Open puzzle' })).toHaveAttribute(
		'href',
		first.url
	);
	expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('pairs the unique full URL, not another puzzle on the same path, and switches layout without remounting the sheet', async () => {
	const commands = installExtension(first.url);
	open('/workspace/team');
	const split = await screen.findByRole('button', {
		name: 'Toggle split view',
	});
	expect(commands.filter((c) => c.type === 'pair')).toEqual([
		{ type: 'pair', url: first.url },
	]);
	const frame = screen.getByTitle('First puzzle spreadsheet');
	expect(
		screen.queryByRole('link', { name: 'Open puzzle' })
	).not.toBeInTheDocument();
	expect(
		screen.getByText('chrome://extensions/shortcuts')
	).toBeInTheDocument();
	fireEvent.click(screen.getByRole('button', { name: 'Switch to puzzle' }));
	await waitFor(() => expect(commands.at(-1)?.type).toBe('switch'));
	fireEvent.click(split);
	await waitFor(() => expect(commands.at(-1)?.type).toBe('layout'));
	expect(screen.getByTitle('First puzzle spreadsheet')).toBe(frame);
});

it('leaves a picker rather than guessing an unmatched source URL', async () => {
	const commands = installExtension('https://hunt.example/redirected');
	open('/workspace/team');
	await screen.findByText(/No puzzle matches/);
	expect(screen.getByRole('link', { name: second.name })).toHaveAttribute(
		'href',
		'/workspace/team/b'
	);
	expect(commands.some((c) => c.type === 'pair')).toBe(false);
});
