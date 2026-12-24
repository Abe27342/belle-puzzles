import * as React from 'react';
import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { PuzzlehuntModel } from '@belle-puzzles/puzzlehunt-model';
import {
	snowflake,
	type DocumentNode,
	type DocumentPuzzle,
	type HuntSnapshot,
} from '@belle-puzzles/puzzlehunt-model/document';
import { HuntTree } from './huntTree';
import { PuzzleFilter } from '../puzzleFilter';
import { useHuntTreeSearch } from './useHuntTreeSearch';
import { projectHuntTree } from './huntTreeProjection';

const id = (n: number) =>
	`00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const guildId = snowflake('123456789012345678');
const discord = { channelId: snowflake('123'), roleId: snowflake('456') };
const base = (n: number, name: string, parent?: number) => ({
	id: id(n),
	name,
	position: n,
	url: `https://hunt.test/${n}`,
	parentId: parent === undefined ? undefined : id(parent),
});
const beta = { ...base(1, 'Beta'), type: 'round' } as const;
const alpha = {
	...base(2, 'Alpha'),
	type: 'round',
	discord: { ...discord, indexChannelId: snowflake('789') },
} as const;
const inner = { ...base(3, 'Inner', 2), type: 'round' } as const;
const puzzle = (n: number, name: string, parent: number): DocumentPuzzle => ({
	...base(n, name, parent),
	type: 'puzzle',
});
const cipher = {
	...puzzle(4, 'Cipher', 3),
	status: 'Need help',
	lastStatusUpdate: 1234,
	sheetId: 'team-sheet',
	discord,
};
const solved = {
	...puzzle(5, 'Anagram', 3),
	status: 'Working',
	lastStatusUpdate: 5678,
	answer: 'BEES',
};
const waiting = puzzle(6, 'Untouched', 2);
const nodes = [beta, alpha, inner, cipher, solved, waiting];

function snapshot(items: readonly DocumentNode[], revision = 0): HuntSnapshot {
	return {
		schemaVersion: 1,
		huntId: id(100),
		guildId,
		revision,
		document: {
			name: 'Test hunt',
			configuration: {},
			nodes: Object.fromEntries(items.map((node) => [node.id, node])),
		},
	};
}

function setup() {
	const read = vi.fn<() => Promise<HuntSnapshot>>();
	const hunt = new PuzzlehuntModel(
		{ read, submit: vi.fn() },
		snapshot(nodes)
	);
	const edit = vi.fn();
	const solve = vi.fn();
	function Search({ view }: { view: 'recent' | 'tree' }) {
		const { filter, ...tree } = useHuntTreeSearch(hunt.view, view);
		return (
			<>
				<PuzzleFilter {...filter} />
				<HuntTree
					{...tree}
					guildId={guildId}
					view={view}
					menus={{ openMenu: edit, openSolve: solve, canEdit: true }}
				/>
			</>
		);
	}
	const tree = (view: 'recent' | 'tree' = 'tree') => (
		<MemoryRouter>
			<Search view={view} />
		</MemoryRouter>
	);
	return { hunt, read, tree, edit };
}

function filterBy(value: string) {
	fireEvent.change(screen.getByRole('searchbox'), { target: { value } });
}

it('projects sorted roots once, retaining model child order and whole matching rounds', () => {
	const view = setup().hunt.view;
	const all = projectHuntTree(view, '  ', 'tree').entries;
	expect(all.map((entry) => entry.node.name)).toEqual(['Alpha', 'Beta']);
	expect(all[0].children.map((entry) => entry.node.name)).toEqual([
		'Inner',
		'Untouched',
	]);
	const filtered = projectHuntTree(view, '  nNE  ', 'tree').entries;
	expect(filtered.map((entry) => entry.node.name)).toEqual(['Alpha']);
	expect(filtered[0].children.map((entry) => entry.node.name)).toEqual([
		'Inner',
	]);
	expect(
		filtered[0].children[0].children.map((entry) => entry.node.name)
	).toEqual(['Cipher', 'Anagram']);
	expect(view.rounds.map((round) => round.name)).toEqual([
		'Beta',
		'Alpha',
		'Inner',
	]);
	expect(view.rounds[1].children).toHaveLength(2);
});

it('excludes answered puzzles even when their round matches, in both overview views', () => {
	const view = setup().hunt.view;
	const tree = projectHuntTree(view, 'Inner', 'tree', false).entries;
	expect(tree[0].children[0].children.map(({ node }) => node.name)).toEqual([
		'Cipher',
	]);
	expect(projectHuntTree(view, 'Anagram', 'tree', false).entries).toEqual([]);
	const recent = projectHuntTree(view, '', 'recent', false).entries;
	expect(recent.map(({ node }) => node.name)).toEqual(['Cipher']);
});

it('uses real FAST arrow-key expansion and restores it even after no matches', async () => {
	const { tree } = setup();
	render(tree());
	const round = () => document.getElementById(`round-obj-${alpha.id}`);
	const nested = () => document.getElementById(`round-obj-${inner.id}`);
	const expectExpanded = (el: HTMLElement, expanded: boolean) =>
		waitFor(() =>
			expect(el).toHaveAttribute('aria-expanded', String(expanded))
		);
	await expectExpanded(round(), false);
	expect(nested().parentElement).toBe(round());
	expect(nested()).toHaveAttribute('slot', 'item');
	fireEvent.keyDown(round(), { key: 'ArrowRight' });
	await expectExpanded(round(), true);
	expect(nested()).toHaveAttribute('aria-expanded', 'false');

	filterBy('  iPh  ');
	await expectExpanded(nested(), true);
	expect(
		document.getElementById(`puzzle-obj-${cipher.id}`).parentElement
	).toBe(nested());
	expect(screen.queryByText('Anagram')).toBeNull();
	expect(screen.queryByText('Untouched')).toBeNull();
	expect(screen.queryByText('Beta')).toBeNull();
	fireEvent.keyDown(round(), { key: 'ArrowLeft' });
	await expectExpanded(round(), false);

	filterBy('absent');
	expect(screen.getByRole('status')).toHaveTextContent(
		'No rounds or puzzles match'
	);
	filterBy('');
	await expectExpanded(round(), true);
	expect(nested()).toHaveAttribute('aria-expanded', 'false');
	fireEvent.keyDown(round(), { key: 'ArrowLeft' });
	await expectExpanded(round(), false);
});

it('shows only the name, status and actions trigger, targeting the same node in both views', async () => {
	const { tree, edit } = setup();
	const { rerender } = render(tree());
	expect(screen.getByText('Cipher')).toHaveAttribute(
		'href',
		`/hunt/${guildId}/puzzle/${cipher.id}`
	);
	expect(screen.queryByText('Google sheet (pending)')).toBeNull();
	expect(screen.queryByText('Discord channel')).toBeNull();
	const rootItem = document.getElementById(`round-obj-${alpha.id}`);
	const nestedItem = document.getElementById(`round-obj-${inner.id}`);
	const roundToggle = screen.getByRole('button', {
		name: 'Alpha',
		expanded: false,
	});
	fireEvent.click(roundToggle);
	await waitFor(() =>
		expect(roundToggle).toHaveAttribute('aria-expanded', 'true')
	);
	fireEvent.click(screen.getByRole('button', { name: 'Actions for Alpha' }));
	expect(roundToggle).toHaveAttribute('aria-expanded', 'true');
	edit.mockClear();
	fireEvent.click(roundToggle);
	await waitFor(() => expect(rootItem).not.toHaveAttribute('expanded'));
	fireEvent.click(roundToggle);
	await waitFor(() => expect(rootItem).toHaveAttribute('expanded'));
	nestedItem.focus();
	expect(nestedItem).toHaveFocus();
	fireEvent.contextMenu(document.activeElement);
	expect(edit.mock.calls.map(([node]) => node.id)).toEqual([inner.id]);

	rerender(tree('recent'));
	expect(screen.getAllByRole('treeitem').map((el) => el.id)).toEqual([
		`puzzle-obj-${solved.id}`,
		`puzzle-obj-${cipher.id}`,
	]);
	expect(screen.getByText('Answer: BEES')).toBeInTheDocument();
	expect(screen.queryByText(/Working/)).toBeNull();
	expect(screen.getByText(/Status: "Need help"/)).toBeInTheDocument();
	const title = screen.getByRole('link', { name: 'Cipher' });
	expect(fireEvent.contextMenu(title)).toBe(false);
	fireEvent.click(screen.getByRole('button', { name: 'Actions for Cipher' }));
	expect(edit.mock.calls.map(([node]) => node.id)).toEqual([
		inner.id,
		cipher.id,
		cipher.id,
	]);
});

it('updates an active recent filter when the model changes, distinguishing empty states', async () => {
	const { hunt, tree, read } = setup();
	const { rerender } = render(tree('recent'));
	filterBy('BEES');
	expect(screen.getByRole('status')).toHaveTextContent(
		'No puzzles with status updates match'
	);

	async function refresh(
		items: DocumentNode[],
		view: 'recent' | 'tree' = 'recent'
	) {
		read.mockResolvedValueOnce(
			snapshot(items, hunt.committedSnapshot.revision + 1)
		);
		await act(() => hunt.refresh());
		rerender(tree(view));
	}
	await refresh([alpha, { ...waiting, name: 'Hidden bees' }]);
	expect(screen.getByRole('status')).toHaveTextContent(
		'No puzzles have status updates yet.'
	);
	await refresh([
		alpha,
		{
			...waiting,
			name: 'Hidden bees',
			status: 'Found',
			lastStatusUpdate: 10,
		},
	]);
	expect(screen.getByText('Hidden bees')).toBeInTheDocument();
	expect(screen.queryByText('Alpha')).toBeNull();
	rerender(tree());
	expect(screen.getByText('Alpha')).toBeInTheDocument();
	await refresh([], 'tree');
	expect(screen.getByRole('status')).toHaveTextContent('No puzzles yet!');
});

it('keeps focus in search and selects only visible puzzles in tree or recent order', async () => {
	const { tree } = setup();
	const { rerender } = render(tree());
	const input = screen.getByRole('searchbox');
	act(() => input.focus());
	const press = (key: string) => fireEvent.keyDown(input, { key });
	function expectActive(puzzle: DocumentPuzzle) {
		expect(input).toHaveFocus();
		expect(input).toHaveAttribute(
			'aria-activedescendant',
			`puzzle-obj-${puzzle.id}`
		);
		expect(
			screen.getByText(puzzle.name).closest('.hunt-tree-row')
		).toHaveAttribute('data-search-active');
	}
	// A round match shows all of its descendants in tree order.
	filterBy('Alpha');
	expectActive(cipher);
	press('ArrowDown');
	expectActive(solved);
	press('ArrowDown');
	press('ArrowDown');
	expectActive(waiting);
	press('ArrowUp');
	expectActive(solved);
	filterBy('Inner');
	expectActive(solved);
	fireEvent.click(screen.getByText('Inner'));
	expect(input).not.toHaveAttribute('aria-activedescendant');
	expect(press('Enter')).toBe(true);

	filterBy('a');
	rerender(tree('recent'));
	expectActive(solved);
	filterBy('');
	expectActive(solved);
	press('ArrowDown');
	expectActive(cipher);
	filterBy('not present');
	expect(input).not.toHaveAttribute('aria-activedescendant');
	expect(press('ArrowDown')).toBe(true);
	expect(press('Enter')).toBe(true);
	expect(press('Tab')).toBe(true);
});

it('tabs from search to the highlighted puzzle link, then to that row’s actions', async () => {
	const user = userEvent.setup();
	render(setup().tree());
	const input = screen.getByRole('searchbox');
	act(() => input.focus());
	filterBy('Inner');
	await user.keyboard('{ArrowDown}');
	expect(input).toHaveAttribute(
		'aria-activedescendant',
		`puzzle-obj-${solved.id}`
	);
	expect(fireEvent.keyDown(input, { key: 'Tab', shiftKey: true })).toBe(true);

	const link = screen.getByRole('link', { name: solved.name });
	const click = vi.fn();
	link.addEventListener('click', click);
	await user.tab();
	expect(link).toHaveFocus();
	expect(click).not.toHaveBeenCalled();
	await user.tab();
	expect(
		screen.getByRole('button', { name: `Actions for ${solved.name}` })
	).toHaveFocus();
});

it('keeps the highlighted puzzle across edits and does not resurrect a filtered-out selection', () => {
	const { tree } = setup();
	render(tree());
	const input = screen.getByRole('searchbox');
	act(() => input.focus());
	const expectActive = (puzzle: DocumentPuzzle) =>
		expect(input).toHaveAttribute(
			'aria-activedescendant',
			`puzzle-obj-${puzzle.id}`
		);

	filterBy('a'); // Alpha includes Cipher, Anagram and Untouched.
	fireEvent.keyDown(input, { key: 'ArrowDown' });
	expectActive(solved);
	filterBy('an'); // Anagram moves to the first position.
	expectActive(solved);
	filterBy('a');
	expectActive(solved);

	filterBy('cipher');
	expectActive(cipher);
	filterBy('a');
	expectActive(cipher);
	filterBy('no match');
	expect(input).not.toHaveAttribute('aria-activedescendant');
});
