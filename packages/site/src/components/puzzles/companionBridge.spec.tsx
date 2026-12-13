import { configureStore } from '@reduxjs/toolkit';
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import { Provider } from 'react-redux';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import {
	companionReadyEvent,
	companionRequestEvent,
	companionResultEvent,
	isCompanionDirectory,
	isCompanionResult,
	type CompanionResult,
} from '@belle-puzzles/extension/protocol';
import {
	applyHuntCommand,
	snowflake,
	type HuntSnapshot,
} from '@belle-puzzles/puzzlehunt-model/document';
import { HttpHuntDocumentClient } from '@belle-puzzles/puzzlehunt-model/http';
import { login, loggedOut } from '../../store/auth';
import { rootReducer } from '../../store/reducer';
import { PostgresHuntProvider } from './postgresHuntProvider';
import { Puzzles } from './puzzles';
import { WorkspaceRoute } from './workspace';

vi.mock('../../services/huntEndpoints', () => ({
	readHuntEndpoints: () => ({ documentBaseUrl: 'http://localhost:3001' }),
}));

const owner = 'first-user';
const guildId = snowflake('guild');
const huntId = '00000000-0000-4000-8000-000000000001';
const roundId = '00000000-0000-4000-8000-000000000002';
const puzzleId = '00000000-0000-4000-8000-000000000003';
const round = { id: roundId, name: 'Root', url: 'https://hunt.test/r' };
const puzzle = {
	id: puzzleId,
	name: 'First puzzle',
	url: 'https://hunt.test/p',
	sheetId: 'sheet',
};
const snapshot: HuntSnapshot = {
	guildId,
	huntId,
	revision: 3,
	schemaVersion: 1,
	document: {
		name: 'Test hunt',
		configuration: { googleFolderId: 'folder' },
		nodes: {
			[roundId]: { ...round, type: 'round', position: 0 },
			[puzzleId]: {
				...puzzle,
				type: 'puzzle',
				position: 0,
				parentId: roundId,
				answer: 'SECRET',
			},
		},
	},
};
const draft = {
	createType: 'puzzle',
	name: 'From the tab',
	url: 'https://other.test/p?team=1#step',
};
const request = { type: 'draft', owner, guildId, huntId, draft };
const directory = {
	owner,
	guildId,
	huntId,
	name: snapshot.document.name,
	revision: 3,
	puzzles: [{ ...puzzle, solved: true }],
	rounds: [round],
};

// Model the isolated world: unregister even if no site handler is listening.
function send(detail: unknown): CompanionResult | undefined {
	let result: CompanionResult;
	function receive(event: CustomEvent<string>) {
		const parsed: unknown = JSON.parse(event.detail);
		expect(isCompanionResult(parsed)).toBe(true);
		if (isCompanionResult(parsed)) {
			result = parsed;
		}
	}
	document.addEventListener(companionResultEvent, receive);
	try {
		document.dispatchEvent(
			new CustomEvent(companionRequestEvent, { detail })
		);
	} finally {
		document.removeEventListener(companionResultEvent, receive);
	}
	return result;
}

function open(workspace = false) {
	const store = configureStore({ reducer: rootReducer });
	store.dispatch(
		login({
			user: {
				id: owner,
				username: 'test',
				avatar: null,
				global_name: null,
			},
			context: {
				scopes: [],
				token: {
					value: 'secret-token',
					expiry: new Date(Date.now() + 60000).toISOString(),
				},
			},
		})
	);
	const client = HttpHuntDocumentClient.prototype;
	vi.spyOn(client, 'read').mockResolvedValue(snapshot);
	vi.spyOn(client, 'syncModel').mockReturnValue({
		done: Promise.resolve(),
		close: vi.fn(),
		reconnect: vi.fn(),
	});
	let acknowledge: () => void;
	const submit = vi
		.spyOn(client, 'submit')
		.mockImplementation(async (_scope, command) => {
			await new Promise<void>((resolve) => {
				acknowledge = resolve;
			});
			const revision = snapshot.revision + 1;
			return {
				snapshot: {
					...snapshot,
					revision,
					document: applyHuntCommand(
						snapshot.document,
						command.command,
						1000
					).document,
				},
				replayed: false,
				receipt: {
					commandId: command.commandId,
					committedRevision: revision,
				},
			};
		});
	const descriptor = {
		backend: 'postgres' as const,
		guildId,
		huntId,
		name: 'Metadata name',
		configuration: {
			googleFolderId: 'folder',
			indexId: 'index',
			allPuzzlesRoleId: 'role',
		},
	};
	const router = createMemoryRouter(
		[
			{
				path: '/hunt/:guildId',
				element: (
					<PostgresHuntProvider
						descriptor={descriptor}
						userId={owner}
					/>
				),
				children: [
					{ index: true, element: <Puzzles /> },
					{ path: 'puzzle/:puzzleId', element: <WorkspaceRoute /> },
				],
			},
		],
		{
			initialEntries: [
				`/hunt/${guildId}${workspace ? `/puzzle/${puzzleId}` : ''}`,
			],
		}
	);
	const ready = vi.fn(() => send('{"type":"directory"}'));
	document.addEventListener(companionReadyEvent, ready, { once: true });
	const view = render(
		<Provider store={store}>
			<RouterProvider router={router} />
		</Provider>
	);
	return { ...view, ready, store, submit, acknowledge: () => acknowledge() };
}

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

it('serves a minimal committed directory on demand; opens one editable puzzle draft without submitting', async () => {
	const page = open();
	expect(send('{"type":"directory"}')).toBeUndefined(); // Initial load.
	await waitFor(() => expect(page.ready).toHaveBeenCalledOnce());
	expect(page.ready.mock.results[0].value).toEqual({ ok: true, directory });
	act(() => {
		expect(send(JSON.stringify(request))).toEqual({ ok: true });
		expect(
			send(
				JSON.stringify({
					...request,
					draft: { ...draft, name: 'Do not overwrite' },
				})
			)
		).toMatchObject({ ok: false });
	});
	expect(screen.getByLabelText('puzzle 1 name')).toHaveValue(draft.name);
	expect(screen.getByLabelText('puzzle 1 URL')).toHaveValue(draft.url);
	expect(page.submit).not.toHaveBeenCalled();
	fireEvent.change(screen.getByLabelText('Parent round'), {
		target: { value: roundId },
	});
	fireEvent.change(screen.getByLabelText('puzzle 1 name'), {
		target: { value: 'Reviewed' },
	});
	const add = screen.getByText('Add puzzle', { exact: true });
	act(() => {
		fireEvent.click(add);
		fireEvent.click(add);
	});
	await waitFor(() => expect(page.submit).toHaveBeenCalledOnce());
	expect(send('{"type":"directory"}')).toEqual({ ok: true, directory });
	expect(send(JSON.stringify(request))).toMatchObject({
		ok: false,
		error: expect.stringMatching(/pending/i),
	});
	await act(async () => page.acknowledge());
	expect(send('{"type":"directory"}')).toMatchObject({
		ok: true,
		directory: {
			revision: 4,
			puzzles: [
				directory.puzzles[0],
				{ name: 'Reviewed', url: draft.url, solved: false },
			],
		},
	});
	page.unmount();
	expect(send('{"type":"directory"}')).toBeUndefined();
});

it('reuses the workspace editor, respecting scope, malformed inputs, cancellation, and session loss', async () => {
	const page = open(true);
	await waitFor(() => expect(page.ready).toHaveBeenCalledOnce());
	expect(page.ready.mock.results[0].value).toEqual({ ok: true, directory });
	for (const invalid of [
		'{',
		request,
		JSON.stringify({ type: 'submit' }),
		...['owner', 'guildId', 'huntId'].map((key) =>
			JSON.stringify({ ...request, [key]: 'different' })
		),
		...[
			'javascript:alert(1)',
			'http://hunt.test/p',
			'https://user:pass@hunt.test/p',
			'/relative',
		].map((url) =>
			JSON.stringify({ ...request, draft: { ...draft, url } })
		),
	]) {
		expect(send(invalid)).toMatchObject({ ok: false });
	}
	act(() => {
		expect(
			send(
				JSON.stringify({
					...request,
					draft: { ...draft, createType: 'round' },
				})
			)
		).toEqual({ ok: true });
	});
	expect(screen.getByLabelText('round 1 name')).toHaveValue(draft.name);
	fireEvent.click(screen.getByText('Cancel', { exact: true }));
	expect(screen.queryByLabelText('round 1 name')).toBeNull();
	expect(page.submit).not.toHaveBeenCalled();
	act(() => {
		page.store.dispatch(loggedOut());
		expect(send('{"type":"directory"}')).toMatchObject({ ok: false });
		expect(send(JSON.stringify(request))).toMatchObject({ ok: false });
	});
});

it('preserves ordinary Add forms when the companion asks to open another editor', async () => {
	const page = open();
	await waitFor(() => expect(page.ready).toHaveBeenCalledOnce());
	fireEvent.click(screen.getByText('Add top-level round'));
	fireEvent.change(screen.getByLabelText('round 1 name'), {
		target: { value: 'My unsaved edit' },
	});
	expect(send(JSON.stringify(request))).toMatchObject({ ok: false });
	expect(screen.getByLabelText('round 1 name')).toHaveValue(
		'My unsaved edit'
	);
	expect(page.submit).not.toHaveBeenCalled();
});

it('rejects invalid directory entries, revisions, and result envelopes', () => {
	expect(isCompanionDirectory(directory)).toBe(true);
	for (const value of [
		{ ...directory, rounds: [{}] },
		{ ...directory, puzzles: [puzzle] },
		{ ...directory, revision: -1 },
		{ ...directory, owner: '' },
	]) {
		expect(isCompanionResult({ ok: true, directory: value })).toBe(false);
	}
	expect(isCompanionResult({ ok: false })).toBe(false);
});
