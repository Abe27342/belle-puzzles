import { expect, it } from 'vitest';
import { documentChildren } from '../../document.js';
import { convertFluidSnapshot } from '../../migration/fluid-snapshot.js';

const a = 'aaaaaaaa-0000-4000-8000-000000000001';
const b = 'aaaaaaaa-0000-4000-8000-000000000002';
const c = 'aaaaaaaa-0000-4000-8000-000000000003';
const p = 'aaaaaaaa-0000-4000-8000-000000000004';
const q = 'aaaaaaaa-0000-4000-8000-000000000005';
const round = { type: 'round', id: a, name: 'Round A', url: '', childIds: [p] };
const puzzle = {
	type: 'puzzle',
	id: p,
	parentId: a,
	name: 'Puzzle',
	url: 'https://example.invalid/puzzle',
};
const metadata = {
	name: '  Synthetic hunt  ',
	fluidFileId: 'source-document',
	googleFolderId: 'folder',
	indexId: '120',
	allPuzzlesRoleId: '121',
};

function snapshot(nodes: unknown[] = [round, puzzle], rootIds = [a]) {
	return { metadata, state: { guildId: '123', nodes, rootIds } };
}

it('preserves ordered roots and mixed siblings, nested rounds, puzzle values and configuration', () => {
	const loggingChannelIds = {
		puzzleAdd: '10',
		puzzleSolve: '11',
		puzzleStatusUpdate: '12',
	};
	const roundDiscord = {
		channelId: '20',
		roleId: '21',
		indexChannelId: '22',
	};
	const puzzleDiscord = { channelId: '30', roleId: '31' };
	const solved = {
		...puzzle,
		discordInfo: puzzleDiscord,
		sheetId: 'sheet',
		answer: 'An SwEr',
		status: 'Ready to submit',
		lastStatusUpdate: 1735689600001,
	};
	const value = snapshot(
		[
			solved,
			{ ...round, childIds: [c, p], discordInfo: roundDiscord },
			{ ...round, id: b, childIds: [] },
			{ ...puzzle, id: q, parentId: c },
			{ ...round, id: c, parentId: a, childIds: [q] },
		],
		[b, a]
	);
	const input = { ...value, state: { ...value.state, loggingChannelIds } };
	const before = structuredClone(input);
	const doc = convertFluidSnapshot(input);
	expect(input).toStrictEqual(before);
	expect(doc.name).toBe(metadata.name);
	expect(doc.configuration).toStrictEqual({
		googleFolderId: 'folder',
		indexId: '120',
		allPuzzlesRoleId: '121',
		loggingChannelIds,
	});
	expect(documentChildren(doc, undefined).map((n) => n.id)).toEqual([b, a]);
	expect(documentChildren(doc, a).map((n) => n.id)).toEqual([c, p]);
	expect(documentChildren(doc, c).map((n) => n.id)).toEqual([q]);
	expect(doc.nodes[a]).toStrictEqual({
		type: 'round',
		id: a,
		name: round.name,
		url: '',
		position: 1,
		discord: roundDiscord,
	});
	const { discordInfo, ...puzzleFields } = solved;
	expect(doc.nodes[p]).toStrictEqual({
		...puzzleFields,
		position: 1,
		discord: discordInfo,
	});
	expect(doc.nodes[q]).toStrictEqual({
		...puzzle,
		id: q,
		parentId: c,
		position: 0,
	});
});

it('distinguishes absent fields from empty puzzle text and a zero timestamp', () => {
	const fields = { answer: '', sheetId: '', status: '', lastStatusUpdate: 0 };
	const doc = convertFluidSnapshot(
		snapshot([round, { ...puzzle, ...fields }])
	);
	expect(doc.nodes[p]).toStrictEqual({ ...puzzle, ...fields, position: 0 });
	expect(doc.configuration).not.toHaveProperty('loggingChannelIds');
	expect(convertFluidSnapshot(snapshot([], [])).nodes).toStrictEqual({});
});

it.each([
	['duplicate ID', snapshot([round, puzzle, puzzle]), /Duplicate node ID/],
	['duplicate root', snapshot([round, puzzle], [a, a]), /Repeated/],
	[
		'duplicate child',
		snapshot([{ ...round, childIds: [p, p] }, puzzle]),
		/Repeated/,
	],
	['unknown child', snapshot([round]), /unknown/],
	['unknown root', snapshot([], [a]), /unknown/],
	[
		'mismatched parent',
		snapshot([round, { ...puzzle, parentId: b }]),
		/parentId/,
	],
	[
		'root with parent',
		snapshot([{ ...round, parentId: b }, puzzle]),
		/parentId/,
	],
	['root puzzle', snapshot([puzzle], [p]), /parentId/],
	[
		'missing child edge',
		snapshot([{ ...round, childIds: [] }, puzzle]),
		/unreachable/,
	],
	[
		'multiple parents',
		snapshot([round, { ...round, id: b }, puzzle], [a, b]),
		/Repeated/,
	],
	[
		'disconnected cycle',
		snapshot([
			round,
			puzzle,
			{ ...round, id: b, parentId: c, childIds: [c] },
			{ ...round, id: c, parentId: b, childIds: [b] },
		]),
		/unreachable/,
	],
] as const)('rejects %s', (_label, input, reason) => {
	expect(() => convertFluidSnapshot(input)).toThrow(reason);
});

it.each([
	['uppercase node ID', { ...puzzle, id: p.toUpperCase() }, /lowercase UUID/],
	['session-local ID', { ...puzzle, id: 42 }, /nodes\.1\.id/],
	['malformed parent ID', { ...puzzle, parentId: '0' }, /lowercase UUID/],
	['puzzle children', { ...puzzle, childIds: [] }, /Unexpected field/],
	[
		'missing role',
		{ ...puzzle, discordInfo: { channelId: '20' } },
		/discordInfo\.roleId/,
	],
	[
		'puzzle index channel',
		{
			...puzzle,
			discordInfo: {
				roleId: '21',
				channelId: '20',
				indexChannelId: '22',
			},
		},
		/Unexpected field/,
	],
	['empty association', { ...puzzle, discordInfo: {} }, /discordInfo/],
	['null association', { ...puzzle, discordInfo: null }, /discordInfo/],
	['invalid answer', { ...puzzle, answer: false }, /answer/],
	['invalid sheet ID', { ...puzzle, sheetId: 123 }, /sheetId/],
	['status only', { ...puzzle, status: '' }, /status.*timestamp/i],
	[
		'timestamp only',
		{ ...puzzle, lastStatusUpdate: 0 },
		/status.*timestamp/i,
	],
	[
		'fractional timestamp',
		{ ...puzzle, status: '', lastStatusUpdate: 0.5 },
		/timestamp/i,
	],
	[
		'negative timestamp',
		{ ...puzzle, status: '', lastStatusUpdate: -1 },
		/timestamp/i,
	],
	[
		'unsafe timestamp',
		{ ...puzzle, status: '', lastStatusUpdate: 2 ** 53 },
		/timestamp/i,
	],
] as const)('rejects %s', (_label, entry, reason) => {
	expect(() => convertFluidSnapshot(snapshot([round, entry]))).toThrow(
		reason
	);
});

it.each([
	['puzzle fields on a round', { ...round, sheetId: '' }, /Unexpected field/],
	[
		'round missing an index channel',
		{ ...round, discordInfo: { roleId: '21', channelId: '20' } },
		/indexChannelId/,
	],
	['malformed child ID', { ...round, childIds: ['bad'] }, /lowercase UUID/],
	['missing child list', { ...round, childIds: undefined }, /childIds/],
] as const)('rejects %s', (_label, entry, reason) => {
	expect(() => convertFluidSnapshot(snapshot([entry, puzzle]))).toThrow(
		reason
	);
});

it.each([
	['name', ' '],
	['fluidFileId', null],
	['googleFolderId', ''],
	['indexId', 'channel'],
	['allPuzzlesRoleId', undefined],
] as const)('requires valid metadata.%s', (key, value) => {
	expect(() =>
		convertFluidSnapshot({
			...snapshot(),
			metadata: { ...metadata, [key]: value },
		})
	).toThrow(`metadata.${key}`);
});

it.each([
	['guildId', ''],
	['rootIds', [a.toUpperCase()]],
	['nodes', {}],
	['loggingChannelIds', null],
	['loggingChannelIds', {}],
	['loggingChannelIds', { puzzleAdd: '10', puzzleSolve: '11' }],
	[
		'loggingChannelIds',
		{ puzzleAdd: '', puzzleSolve: '11', puzzleStatusUpdate: '12' },
	],
] as const)('rejects invalid state.%s', (key, value) => {
	expect(() =>
		convertFluidSnapshot({
			metadata,
			state: { ...snapshot().state, [key]: value },
		})
	).toThrow(`state.${key}`);
});

it('does not echo unexpected keys or field values in failures', () => {
	const secret = 'PRIVATE-PUZZLE-ANSWER';
	const entries = [
		{ ...puzzle, [secret]: true },
		{ ...puzzle, id: puzzle.url },
		{ ...puzzle, status: secret },
		{ ...puzzle, answer: { [secret]: puzzle.url } },
	];
	for (const entry of entries) {
		const convert = () => convertFluidSnapshot(snapshot([round, entry]));
		expect(convert).toThrow();
		expect(convert).not.toThrow(new RegExp(`${secret}|https:`));
	}
});
