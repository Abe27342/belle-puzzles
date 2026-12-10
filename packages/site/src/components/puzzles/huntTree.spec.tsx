import * as React from 'react';
import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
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
	const tree = (query = '', view: 'recent' | 'tree' = 'tree') => (
		<MemoryRouter>
			<HuntTree
				hunt={hunt.view}
				showPending
				guildId={guildId}
				query={query}
				view={view}
				onContextMenu={edit}
			/>
		</MemoryRouter>
	);
	return { hunt, read, tree, edit };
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

it('uses real FAST arrow-key expansion and restores it even after no matches', async () => {
	const { tree } = setup();
	const { rerender } = render(tree());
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

	rerender(tree('  iPh  '));
	await expectExpanded(nested(), true);
	expect(
		document.getElementById(`puzzle-obj-${cipher.id}`).parentElement
	).toBe(nested());
	expect(screen.queryByText('Anagram')).toBeNull();
	expect(screen.queryByText('Untouched')).toBeNull();
	expect(screen.queryByText('Beta')).toBeNull();
	fireEvent.keyDown(round(), { key: 'ArrowLeft' });
	await expectExpanded(round(), false);

	rerender(tree('absent'));
	expect(screen.getByRole('status')).toHaveTextContent(
		'No rounds or puzzles match'
	);
	rerender(tree());
	await expectExpanded(round(), true);
	expect(nested()).toHaveAttribute('aria-expanded', 'false');
	fireEvent.keyDown(round(), { key: 'ArrowLeft' });
	await expectExpanded(round(), false);
});

it('preserves each resource, pending label, answer and row edit target in both views', async () => {
	const { tree, edit } = setup();
	const { rerender } = render(tree());
	const hrefs = (node: DocumentNode) =>
		Array.from(
			document
				.getElementById(`${node.type}-obj-${node.id}`)
				.querySelectorAll(':scope > .hunt-tree-row fast-anchor'),
			(anchor) => anchor.getAttribute('href')
		);
	await waitFor(() =>
		expect(hrefs(alpha)).toEqual([
			alpha.url,
			`discord://discord.com/channels/${guildId}/789`,
		])
	);
	expect(hrefs(cipher)).toEqual([
		cipher.url,
		`discord://discord.com/channels/${guildId}/123`,
		`/hunt/${guildId}/puzzle/${cipher.id}`,
		'https://docs.google.com/spreadsheets/d/team-sheet',
	]);
	expect(screen.getAllByText('Discord pending')).toHaveLength(4);
	expect(screen.getAllByText('Spreadsheet pending')).toHaveLength(2);
	const rootItem = document.getElementById(`round-obj-${alpha.id}`);
	const nestedItem = document.getElementById(`round-obj-${inner.id}`);
	fireEvent.keyDown(rootItem, { key: 'ArrowRight' });
	await waitFor(() => expect(rootItem).toHaveAttribute('expanded'));
	nestedItem.focus();
	expect(nestedItem).toHaveFocus();
	fireEvent.contextMenu(document.activeElement);
	expect(edit.mock.calls.map(([, node]) => node.id)).toEqual([inner.id]);

	rerender(tree('', 'recent'));
	expect(screen.getAllByRole('treeitem').map((el) => el.id)).toEqual([
		`puzzle-obj-${solved.id}`,
		`puzzle-obj-${cipher.id}`,
	]);
	expect(screen.getByText('Answer: BEES')).toBeInTheDocument();
	expect(screen.queryByText(/Working/)).toBeNull();
	expect(screen.getByText(/Status: "Need help"/)).toBeInTheDocument();
	fireEvent.contextMenu(screen.getByText('Cipher'));
	expect(fireEvent.contextMenu(screen.getByText('Spreadsheet'))).toBe(true);
	expect(edit.mock.calls.map(([, node]) => node.id)).toEqual([
		inner.id,
		cipher.id,
	]);
});

it('updates an active recent filter when the model changes, distinguishing empty states', async () => {
	const { hunt, tree, read } = setup();
	const { rerender } = render(tree('BEES', 'recent'));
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
		rerender(tree('BEES', view));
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
	rerender(tree('BEES'));
	expect(screen.getByText('Alpha')).toBeInTheDocument();
	await refresh([], 'tree');
	expect(screen.getByRole('status')).toHaveTextContent('No puzzles yet!');
});
