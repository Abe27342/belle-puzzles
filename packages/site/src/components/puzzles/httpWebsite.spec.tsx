import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { persistReducer } from 'redux-persist';
import storage from 'redux-persist/lib/storage';
import { createMemoryRouter, Link, RouterProvider } from 'react-router-dom';
import type { IPuzzlehuntSession } from '@belle-puzzles/puzzlehunt-model/model';
import { PuzzlehuntModel } from '@belle-puzzles/puzzlehunt-model/model';
import { loadExistingPuzzlehunt } from '@belle-puzzles/puzzlehunt-model/fluid';
import {
	applyHuntCommand,
	snowflake,
	type HuntCommandRequest,
	type HuntSnapshot,
} from '@belle-puzzles/puzzlehunt-model/document';
import type { PuzzlehuntDescriptor } from '@belle-puzzles/puzzlehunt-model/http';
import { Router } from '../../router';
import { readHuntEndpoints } from '../../services/huntEndpoints';
import {
	belleBotApi,
	parsePuzzlehuntContext,
} from '../../services/belleBotApi';
import { discordApi } from '../../services/discordApi';
import { swaApi } from '../../services/swaApi';
import { rootReducer } from '../../store/reducer';
import { clientPrincipalReceived, login, logout } from '../../store/auth';
import type { AppStore } from '../../store/store';
import { Puzzles } from './puzzles';
import { HuntRoute } from './huntRoute';
import { WorkspaceRoute } from './workspace';

vi.hoisted(() => {
	vi.stubEnv('VITE_BELLE_BOT_BASE_URL', 'http://localhost:3000');
});

vi.mock('./connection', () => ({ createClient: vi.fn(async () => ({})) }));
vi.mock('../../loaders', () => ({
	fetchLoginInfo: async () => null,
	finishAuthReturn: async () => null,
}));
vi.mock('@belle-puzzles/puzzlehunt-model/fluid', () => ({
	loadExistingPuzzlehunt: vi.fn(),
}));
vi.mock('../../fast', () => ({
	Anchor: (props: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
		<a {...props} />
	),
	Button: ({ appearance, ...props }) => <button {...props} />,
	Card: (props: React.HTMLAttributes<HTMLDivElement>) => <div {...props} />,
	Dialog: ({ modal, ...props }) => <div role="dialog" {...props} />,
	Menu: (props: React.HTMLAttributes<HTMLDivElement>) => <div {...props} />,
	MenuItem: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
		<button {...props} />
	),
	TextField: ({ autofocus, value = '', ...props }) => (
		<input value={value} {...props} />
	),
	TreeItem: (props: React.HTMLAttributes<HTMLDivElement>) => (
		<div {...props} />
	),
	TreeView: (props: React.HTMLAttributes<HTMLDivElement>) => (
		<div {...props} />
	),
	Toolbar: (props: React.HTMLAttributes<HTMLDivElement>) => (
		<div {...props} />
	),
	Skeleton: () => <div>Loading hunt</div>,
}));

const id = (n: number) =>
	`00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const guildId = '123456789012345678';
const rootId = id(2);
const puzzleId = id(3);
const configuration = {
	googleFolderId: 'folder',
	indexId: 'index',
	allPuzzlesRoleId: 'role',
	loggingChannelIds: {
		puzzleAdd: 'add',
		puzzleSolve: 'solve',
		puzzleStatusUpdate: 'status',
	},
};
const postgres: PuzzlehuntDescriptor = {
	backend: 'postgres',
	guildId,
	huntId: id(1),
	name: 'HTTP Hunt',
	configuration,
};
const fluid: PuzzlehuntDescriptor = {
	backend: 'fluid',
	fluidFileId: 'fluid-file',
	name: 'Fluid Hunt',
	googleFolderId: 'folder',
	indexId: 'index',
	allPuzzlesRoleId: 'role',
};
const localEnv = {
	PROD: false,
	MODE: 'local-postgres',
	VITE_BELLE_BOT_BASE_URL: 'http://localhost:3000',
	VITE_BELLE_BOT_CLIENT_ID: '123456789012345678',
	VITE_PUZZLEHUNT_SERVICE_BASE_URL: 'http://localhost:3001',
};
const page = { hostname: 'localhost', protocol: 'http:' };
const json = (value: unknown, status = 200) =>
	new Response(JSON.stringify(value), {
		status,
		headers: { 'Content-Type': 'application/json' },
	});

function snapshot(): HuntSnapshot {
	return {
		huntId: id(1),
		guildId: snowflake(guildId),
		revision: 0,
		schemaVersion: 1,
		document: {
			name: 'HTTP Hunt',
			configuration: { googleFolderId: 'folder' },
			nodes: {
				[rootId]: {
					id: rootId,
					type: 'round',
					name: 'Root',
					url: 'https://hunt.test/round',
					position: 0,
				},
				[puzzleId]: {
					id: puzzleId,
					type: 'puzzle',
					name: 'Puzzle',
					url: 'https://hunt.test/puzzle',
					parentId: rootId,
					position: 0,
				},
			},
		},
	};
}

function deferred<T>() {
	let resolve: (value: T) => void;
	let reject: (error: unknown) => void;
	const promise = new Promise<T>((yes, no) => {
		resolve = yes;
		reject = no;
	});
	return { promise, resolve, reject };
}

function makeStore(): AppStore {
	const store = configureStore({
		reducer: persistReducer({ key: 'http-test', storage }, rootReducer),
		middleware: (getDefault) =>
			getDefault({ serializableCheck: false }).concat(
				discordApi.middleware,
				swaApi.middleware,
				belleBotApi.middleware
			),
	});
	store.dispatch(
		clientPrincipalReceived({
			identityProvider: 'aad',
			userId: 'user',
			userDetails: 'User',
			userRoles: [],
		})
	);
	setToken(store, 'first-token');
	return store;
}

function setToken(store: AppStore, value: string) {
	store.dispatch(
		login({
			service: 'discord',
			context: { token: { value, expiry: '2999-01-01' }, scopes: [] },
		})
	);
}

function fluidSession(): IPuzzlehuntSession {
	return {
		puzzlehunt: new PuzzlehuntModel(
			{
				read: async () => snapshot(),
				submit: async () => {
					throw new Error('Unexpected Fluid transport call');
				},
			},
			snapshot()
		),
		state: { status: 'open' },
		close: vi.fn(),
		subscribeLifecycle: vi.fn(() => () => {}),
	};
}

function backend(
	botOrigin = localEnv.VITE_BELLE_BOT_BASE_URL,
	documentBase = localEnv.VITE_PUZZLEHUNT_SERVICE_BASE_URL
) {
	const metadata = vi.fn(async () => json(postgres));
	let state = snapshot();
	const receipts = new Map<string, number>();
	const commands: HuntCommandRequest[] = [];
	let commandOverride:
		| ((request: HuntCommandRequest) => Promise<Response>)
		| undefined;
	let readOverride: (() => Promise<Response>) | undefined;
	let stream: ReadableStreamDefaultController<Uint8Array>;
	const commit = (request: HuntCommandRequest) => {
		const replayed = receipts.has(request.commandId);
		if (!replayed) {
			state = {
				...state,
				revision: state.revision + 1,
				document: applyHuntCommand(
					state.document,
					request.command,
					1234
				).document,
			};
			receipts.set(request.commandId, state.revision);
		}
		return json({
			receipt: {
				commandId: request.commandId,
				committedRevision: receipts.get(request.commandId),
			},
			replayed,
			update: { type: 'snapshot', snapshot: state },
		});
	};
	const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
		const url = new URL(
			typeof input === 'string'
				? input
				: input instanceof URL
				? input.href
				: input.url
		);
		if (
			url.origin === botOrigin &&
			/^\/guilds\/\d+\/puzzlehunt$/.test(url.pathname)
		)
			return metadata();
		const huntUrl = `${documentBase}/guilds/${state.guildId}/hunts/${state.huntId}`;
		if (url.href === `${huntUrl}/changes`) {
			return new Response(
				new ReadableStream<Uint8Array>({
					start(controller) {
						stream = controller;
					},
				}),
				{ headers: { 'Content-Type': 'text/event-stream' } }
			);
		}
		if (url.origin + url.pathname === `${huntUrl}/commands`) {
			const request: HuntCommandRequest = JSON.parse(String(init.body));
			commands.push(request);
			return commandOverride ? commandOverride(request) : commit(request);
		}
		if (url.origin + url.pathname !== huntUrl) {
			throw new Error(`Unexpected request: ${url}`);
		}
		if (readOverride) return readOverride();
		return json(url.search ? { type: 'snapshot', snapshot: state } : state);
	});
	vi.stubGlobal('fetch', fetch);
	return {
		fetch,
		metadata,
		streams: () =>
			fetch.mock.calls.filter(([url]) =>
				String(url).endsWith('/changes')
			),
		commands,
		commit,
		notify() {
			const data = JSON.stringify({
				huntId: state.huntId,
				revision: state.revision,
			});
			stream.enqueue(
				new TextEncoder().encode(`event: revision\ndata: ${data}\n\n`)
			);
		},
		get state() {
			return state;
		},
		set state(value: HuntSnapshot) {
			state = value;
		},
		onCommand(value?: (request: HuntCommandRequest) => Promise<Response>) {
			commandOverride = value;
		},
		onRead(value?: () => Promise<Response>) {
			readOverride = value;
		},
	};
}

function showSite(store: AppStore) {
	const router = createMemoryRouter(
		[
			{
				path: '/hunt/:guildId',
				element: <HuntRoute />,
				children: [
					{
						index: true,
						element: (
							<>
								<Link to="/logout">Leave hunt</Link>
								<Puzzles />
							</>
						),
					},
					{ path: 'puzzle/:puzzleId', element: <WorkspaceRoute /> },
				],
			},
			{ path: '/logout', element: <div>Logged out page</div> },
		],
		{ initialEntries: [`/hunt/${guildId}`] }
	);
	return {
		...render(
			<Provider store={store}>
				<RouterProvider router={router} />
			</Provider>
		),
		router,
	};
}

function edit(menu: string, placeholder?: string, value?: string) {
	fireEvent.contextMenu(document.getElementById(`puzzle-obj-${puzzleId}`));
	fireEvent.click(screen.getByText(menu));
	if (placeholder)
		fireEvent.change(screen.getByPlaceholderText(placeholder), {
			target: { value },
		});
}

let store: AppStore;
beforeEach(() => {
	vi.stubEnv('MODE', 'local-postgres');
	vi.stubEnv('PROD', false);
	vi.stubEnv('VITE_BELLE_BOT_BASE_URL', localEnv.VITE_BELLE_BOT_BASE_URL);
	vi.stubEnv('VITE_BELLE_BOT_CLIENT_ID', localEnv.VITE_BELLE_BOT_CLIENT_ID);
	vi.stubEnv(
		'VITE_PUZZLEHUNT_SERVICE_BASE_URL',
		localEnv.VITE_PUZZLEHUNT_SERVICE_BASE_URL
	);
	store = makeStore();
});
afterEach(() => {
	cleanup();
	store.dispatch(belleBotApi.util.resetApiState());
	store.dispatch(discordApi.util.resetApiState());
	store.dispatch(swaApi.util.resetApiState());
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

describe('Local website configuration and metadata', () => {
	it('accepts a legacy Fluid response and discards untrusted destination fields', () => {
		const { backend: _, ...legacy } = fluid;
		expect(parsePuzzlehuntContext(legacy)).toEqual(fluid);
		expect(
			parsePuzzlehuntContext({
				...postgres,
				serviceUrl: 'https://untrusted.test',
				token: 'untrusted',
			})
		).toEqual(postgres);
		expect(readHuntEndpoints(localEnv, page).documentBaseUrl).toBe(
			'http://localhost:3001'
		);
	});

	it('accepts PostgreSQL metadata without log channels', () => {
		const { loggingChannelIds: _, ...required } = configuration;
		const withoutLogs = { ...postgres, configuration: required };
		expect(parsePuzzlehuntContext(withoutLogs)).toStrictEqual(withoutLogs);
	});

	it.each([
		{ PROD: true },
		{ VITE_PUZZLEHUNT_SERVICE_BASE_URL: 'https://localhost:3001' },
		{ VITE_PUZZLEHUNT_SERVICE_BASE_URL: 'http://untrusted.test' },
		{ VITE_PUZZLEHUNT_SERVICE_BASE_URL: 'http://user:pass@localhost:3001' },
		{ VITE_PUZZLEHUNT_SERVICE_BASE_URL: 'http://localhost:3001/api' },
		{ VITE_PUZZLEHUNT_SERVICE_BASE_URL: 'http://localhost:3001/?token=x' },
		{ VITE_BELLE_BOT_BASE_URL: 'https://deployed.test' },
		{ VITE_BELLE_BOT_CLIENT_ID: '' },
	])('rejects unsafe or non-opt-in configuration %j', (overrides) => {
		expect(() =>
			readHuntEndpoints({ ...localEnv, ...overrides }, page)
		).toThrow();
	});

	it('does not enable HTTP on a deployed page even with local build variables', () => {
		expect(() =>
			readHuntEndpoints(localEnv, {
				hostname: 'deployed.test',
				protocol: 'http:',
			})
		).toThrow();
	});
});

describe('Combined host website configuration', () => {
	const origin = 'https://combined.example.test';
	const env = {
		...localEnv,
		PROD: true,
		MODE: 'combined-host',
		VITE_COMBINED_HOST_ORIGIN: origin,
	};
	it.each(['production', 'remote-bot', 'local-bot'])(
		'keeps %s Fluid-only even if a combined origin is set',
		(MODE) => {
			expect(readHuntEndpoints({ ...env, MODE }, page)).toEqual({
				botBaseUrl: localEnv.VITE_BELLE_BOT_BASE_URL,
			});
		}
	);
	it.each([
		'',
		'http://combined.example.test',
		`${origin}/puzzlehunt`,
		`${origin}/?query`,
		`${origin}/#fragment`,
		'https://user@combined.example.test',
	])('rejects an invalid hosted origin (%s)', (value) => {
		expect(() =>
			readHuntEndpoints(
				{ ...env, VITE_COMBINED_HOST_ORIGIN: value },
				page
			)
		).toThrow('VITE_COMBINED_HOST_ORIGIN');
	});
	it('requires a public Discord application ID', () => {
		expect(() =>
			readHuntEndpoints({ ...env, VITE_BELLE_BOT_CLIENT_ID: '' }, page)
		).toThrow('VITE_BELLE_BOT_CLIENT_ID');
	});
	it('uses the configured HTTPS document service for snapshots, streams, and edits from cached metadata', async () => {
		vi.stubEnv('PROD', true);
		vi.stubEnv('MODE', 'combined-host');
		vi.stubEnv('VITE_COMBINED_HOST_ORIGIN', origin);
		const service = backend(origin, `${origin}/puzzlehunt`);
		await store.dispatch(
			belleBotApi.util.upsertQueryData(
				'getPuzzlehuntContext',
				{ guildId },
				postgres
			)
		);
		showSite(store);
		await screen.findByText('Puzzle');
		await waitFor(() => expect(service.streams()).toHaveLength(1));
		expect(service.metadata).not.toHaveBeenCalled();
		const huntUrl = `${origin}/puzzlehunt/guilds/${guildId}/hunts/${postgres.huntId}`;
		edit('Change name', 'new puzzle name', 'Hosted rename');
		fireEvent.click(screen.getByRole('button', { name: 'Change Name' }));
		await waitFor(() => expect(service.commands).toHaveLength(1));
		for (const url of [
			huntUrl,
			`${huntUrl}/changes`,
			`${huntUrl}/commands?since=0`,
		]) {
			expect(service.fetch).toHaveBeenCalledWith(
				url,
				expect.objectContaining({
					headers: expect.objectContaining({
						Authorization: 'Bearer first-token',
					}),
					redirect: 'error',
				})
			);
		}
	});
});

describe('Backend loading and lifecycle', () => {
	it.each(['remote-bot', 'local-postgres'])(
		'edits a Fluid hunt synchronously in %s and flushes it on exit',
		async (mode) => {
			vi.stubEnv('MODE', mode);
			vi.stubEnv('VITE_PUZZLEHUNT_SERVICE_BASE_URL', '');
			const service = backend();
			service.metadata.mockResolvedValueOnce(json(fluid));
			const session = fluidSession();
			const loaded = deferred<IPuzzlehuntSession>();
			vi.mocked(loadExistingPuzzlehunt)
				.mockClear()
				.mockReturnValue(loaded.promise);
			const change = vi
				.spyOn(session.puzzlehunt, 'changeName')
				.mockImplementation(() => {});
			const flushed = deferred<void>();
			const flush = vi
				.spyOn(session.puzzlehunt, 'flush')
				.mockReturnValue(flushed.promise);
			const view = showSite(store);
			await waitFor(() =>
				expect(loadExistingPuzzlehunt).toHaveBeenCalledWith(
					{},
					fluid.fluidFileId
				)
			);
			expect(screen.getByText('Loading hunt')).toBeInTheDocument();
			expect(screen.queryByText('Fluid Hunt')).not.toBeInTheDocument();
			// Settle the model-change effect that resets editing UI before opening it.
			await act(async () => loaded.resolve(session));
			expect(screen.getByText('Fluid Hunt')).toBeInTheDocument();
			edit('Change name', 'new puzzle name', 'Fluid rename');
			fireEvent.click(
				screen.getByRole('button', { name: 'Change Name' })
			);
			expect(change).toHaveBeenCalledExactlyOnceWith(
				session.puzzlehunt.getPuzzle(puzzleId),
				'Fluid rename'
			);
			expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
			expect(flush).not.toHaveBeenCalled();
			view.unmount();
			expect(flush).toHaveBeenCalledOnce();
			expect(session.close).not.toHaveBeenCalled();
			flushed.resolve();
			await waitFor(() => expect(session.close).toHaveBeenCalledOnce());
			expect(service.fetch).toHaveBeenCalledTimes(1); // Bot metadata only.
		}
	);

	it.each([
		{ mode: 'remote-bot', prod: false },
		{ mode: 'local-postgres', prod: true },
	])(
		'refuses a Postgres descriptor in $mode (PROD=$prod)',
		async ({ mode, prod }) => {
			const service = backend();
			await store.dispatch(
				belleBotApi.util.upsertQueryData(
					'getPuzzlehuntContext',
					{ guildId },
					postgres
				)
			);
			vi.stubEnv('MODE', mode);
			vi.stubEnv('PROD', prod);
			showSite(store);
			expect(await screen.findByRole('alert')).toHaveTextContent(
				prod
					? 'Local PostgreSQL hunts require a loopback HTTP development page.'
					: 'No PostgreSQL document service configured'
			);
			expect(service.fetch).not.toHaveBeenCalled();
		}
	);

	it('renews the authenticated stream without reopening the model', async () => {
		const service = backend();
		const huntUrl = `${localEnv.VITE_PUZZLEHUNT_SERVICE_BASE_URL}/guilds/${guildId}/hunts/${postgres.huntId}`;
		showSite(store);
		await screen.findByText('Puzzle');
		await waitFor(() => expect(service.streams()).toHaveLength(1));
		expect(service.fetch).toHaveBeenCalledWith(
			huntUrl,
			expect.objectContaining({
				headers: expect.objectContaining({
					Authorization: 'Bearer first-token',
				}),
				redirect: 'error',
				credentials: 'omit',
			})
		);
		const firstStream = service.streams()[0][1].signal;
		act(() => setToken(store, 'renewed-token'));
		await waitFor(() => expect(service.streams()).toHaveLength(2));
		expect(firstStream.aborted).toBe(true);
		expect(service.streams()[1]).toMatchObject([
			`${huntUrl}/changes`,
			{
				headers: { Authorization: 'Bearer renewed-token' },
				credentials: 'omit',
				redirect: 'error',
			},
		]);
		expect(
			service.fetch.mock.calls.filter(([url]) => url === huntUrl)
		).toHaveLength(1);
	});
});

describe('Live website and settlement', () => {
	it('opens a Postgres puzzle URL directly and renders the associated sheet', async () => {
		const service = backend();
		service.commit({
			commandId: id(10),
			command: {
				type: 'set-property',
				nodeId: puzzleId,
				property: 'sheetId',
				value: 'team-sheet',
			},
		});
		window.history.replaceState(
			null,
			'',
			`/hunt/${guildId}/puzzle/${puzzleId}`
		);
		render(
			<Provider store={store}>
				<Router />
			</Provider>
		);
		expect(await screen.findByTitle('Puzzle spreadsheet')).toHaveAttribute(
			'src',
			'https://docs.google.com/spreadsheets/d/team-sheet/edit'
		);
		expect(
			screen.getByRole('link', { name: 'Back to hunt' })
		).toHaveAttribute('href', `/hunt/${guildId}`);
	});

	it('shares one authenticated stream across the hunt and puzzle workspace and renders a remote solve', async () => {
		const service = backend();
		const { router } = showSite(store);
		const link = await screen.findByText('Open sheet in Belle');
		const { streams } = service;
		await waitFor(() => expect(streams()).toHaveLength(1));
		const { headers, signal } = streams()[0][1];
		expect(new Headers(headers).get('authorization')).toBe(
			'Bearer first-token'
		);
		const calls = service.fetch.mock.calls.length;
		await act(() => router.navigate(link.getAttribute('href')!));
		expect(await screen.findByText('Open puzzle')).toHaveAttribute(
			'href',
			'https://hunt.test/puzzle'
		);
		expect(service.fetch).toHaveBeenCalledTimes(calls);
		await act(async () => {
			service.commit({
				commandId: id(10),
				command: {
					type: 'set-property',
					nodeId: puzzleId,
					property: 'answer',
					value: 'BINGO',
				},
			});
			service.notify();
		});
		await screen.findByText('Solved: BINGO');
		fireEvent.click(screen.getByRole('link', { name: 'Back to hunt' }));
		await screen.findByText('HTTP Hunt');
		expect(
			screen.queryByRole('button', { name: /refresh/i })
		).not.toBeInTheDocument();
		expect(streams()).toHaveLength(1);
		expect(signal.aborted).toBe(false);
		fireEvent.click(screen.getByText('Leave hunt'));
		await screen.findByText('Logged out page');
		expect(signal.aborted).toBe(true);
	});

	it('opens from a recent metadata response without fetching metadata again', async () => {
		const service = backend();
		const cached = store.dispatch(
			belleBotApi.endpoints.getPuzzlehuntContext.initiate({ guildId })
		);
		await cached.unwrap();
		cached.unsubscribe();
		service.metadata.mockClear();
		showSite(store);
		await screen.findByText('HTTP Hunt');
		expect(service.metadata).not.toHaveBeenCalled();
		expect(screen.getAllByText('Discord pending')).toHaveLength(2);
		expect(screen.getByText('Spreadsheet pending')).toBeInTheDocument();
		expect(document.querySelector('a[href*="undefined"]')).toBeNull();
	});

	it('never uses the previous guild’s model while resolving the new URL', async () => {
		const service = backend();
		const { router } = showSite(store);
		await screen.findByText('Puzzle');
		await waitFor(() => expect(service.streams()).toHaveLength(1));
		const oldStream = service.streams()[0][1].signal;
		const otherGuild = snowflake('987654321098765432');
		const metadata = deferred<Response>();
		service.metadata.mockImplementationOnce(() => metadata.promise);
		service.fetch.mockClear();
		await act(() => router.navigate(`/hunt/${otherGuild}`));
		expect(oldStream.aborted).toBe(true);
		expect(screen.queryByText('Puzzle')).not.toBeInTheDocument();
		expect(service.fetch).toHaveBeenCalledTimes(1);
		expect(service.fetch.mock.calls[0][0]).toMatchObject({
			url: `${localEnv.VITE_BELLE_BOT_BASE_URL}/guilds/${otherGuild}/puzzlehunt`,
		});
		service.state = {
			...service.state,
			guildId: otherGuild,
			document: { ...service.state.document, nodes: {} },
		};
		await act(async () =>
			metadata.resolve(
				json({ ...postgres, guildId: otherGuild, name: 'Other guild' })
			)
		);
		await screen.findByText('Other guild');
		expect(screen.getByText('No puzzles yet!')).toBeInTheDocument();
	});

	it('updates sheet associations live', async () => {
		const service = backend();
		showSite(store);
		await screen.findByText('HTTP Hunt');
		service.state = {
			...service.state,
			revision: 1,
			document: applyHuntCommand(
				service.state.document,
				{
					type: 'set-property',
					nodeId: puzzleId,
					property: 'sheetId',
					value: 'new-sheet',
				},
				1234
			).document,
		};
		expect(screen.queryByText('Spreadsheet')).not.toBeInTheDocument();
		await act(async () => service.notify());
		await screen.findByText('Spreadsheet');
		expect(screen.getByText('Spreadsheet')).toHaveAttribute(
			'href',
			'https://docs.google.com/spreadsheets/d/new-sheet'
		);
	});

	it('opens the new exact hunt when the selected hunt changes within a guild', async () => {
		const service = backend();
		showSite(store);
		await screen.findByText('Puzzle');
		const next = { ...postgres, huntId: id(9), name: 'Next hunt' };
		service.state = {
			...service.state,
			huntId: next.huntId,
			document: { ...service.state.document, nodes: {} },
		};
		const pending = deferred<Response>();
		service.onRead(() => pending.promise);
		await act(async () => {
			await store.dispatch(
				belleBotApi.util.upsertQueryData(
					'getPuzzlehuntContext',
					{ guildId },
					next
				)
			);
		});
		await waitFor(() =>
			expect(screen.queryByText('Puzzle')).not.toBeInTheDocument()
		);
		await act(async () => pending.resolve(json(service.state)));
		await screen.findByText('Next hunt');
		expect(screen.getByText('No puzzles yet!')).toBeInTheDocument();
	});

	it.each([
		['Change name', 'new puzzle name', 'Renamed', 'Change Name'],
		['Change URL', 'new puzzle URL', 'https://new.test', 'Change URL'],
		[
			'Change sheet ID',
			'new puzzle sheet ID',
			'direct-sheet',
			'Change Sheet ID',
		],
		['Solve', 'Answer', 'ANSWER', 'Solve puzzle'],
		['Delete this puzzle', undefined, undefined, 'Delete'],
		['Add a sibling puzzle', 'name', 'Added', 'Add puzzle'],
	])(
		'closes %s immediately and reports saving on the hunt page',
		async (menu, placeholder, value, submit) => {
			const service = backend();
			const response = deferred<Response>();
			service.onCommand(() => response.promise);
			showSite(store);
			await screen.findByText('HTTP Hunt');
			edit(menu, placeholder, value);
			if (submit === 'Add puzzle')
				fireEvent.change(screen.getByPlaceholderText('url'), {
					target: { value: 'https://new.test' },
				});
			const button = screen.getByRole('button', { name: submit });
			fireEvent.click(button);
			fireEvent.click(button);
			expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
			expect(screen.getByRole('status')).toHaveTextContent(
				'Saving changes...'
			);
			await waitFor(() => expect(service.commands).toHaveLength(1));
			await act(async () => {
				response.resolve(service.commit(service.commands[0]));
			});
			await waitFor(() =>
				expect(
					screen.queryByText('Saving changes...')
				).not.toBeInTheDocument()
			);
			expect(service.commands).toHaveLength(1);
			if (submit === 'Change Sheet ID') {
				expect(service.commands[0].command).toMatchObject({
					type: 'set-property',
					property: 'sheetId',
					value: 'direct-sheet',
				});
			}
		}
	);

	it('keeps uncertain edits on their original IDs, blocks logout, and retries without duplicating mutation', async () => {
		const service = backend();
		const response = deferred<Response>();
		service.onCommand(async (request) => {
			service.commit(request);
			return response.promise;
		});
		showSite(store);
		await screen.findByText('HTTP Hunt');
		edit('Add a sibling puzzle', 'name', 'Once');
		fireEvent.change(screen.getByPlaceholderText('url'), {
			target: { value: 'https://new.test' },
		});
		fireEvent.click(screen.getByRole('button', { name: 'Add puzzle' }));
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		expect(screen.getByText('Once')).toBeInTheDocument();
		expect(
			window.dispatchEvent(
				new Event('beforeunload', { cancelable: true })
			)
		).toBe(false);
		fireEvent.click(screen.getByText('Leave hunt'));
		expect(await screen.findByRole('alert')).toHaveTextContent(
			'Your changes are still saving. Please wait before leaving.'
		);
		expect(
			screen.queryByRole('button', { name: 'Retry save' })
		).not.toBeInTheDocument();
		await act(async () => response.reject(new Error('response lost')));
		expect(screen.getByRole('alert')).toHaveTextContent(
			'You may have unsaved changes.'
		);
		expect(screen.queryByText('Logged out page')).not.toBeInTheDocument();
		expect(service.commands).toHaveLength(1);
		service.onCommand();
		fireEvent.click(screen.getByRole('button', { name: 'Retry save' }));
		await waitFor(() =>
			expect(
				screen.queryByText(/You may have unsaved changes/)
			).not.toBeInTheDocument()
		);
		expect(service.commands).toHaveLength(2);
		expect(service.commands[1]).toEqual(service.commands[0]);
		expect(
			Object.values(service.state.document.nodes).filter(
				(node) => node.name === 'Once'
			)
		).toHaveLength(1);
		expect(
			window.dispatchEvent(
				new Event('beforeunload', { cancelable: true })
			)
		).toBe(true);
		fireEvent.click(screen.getByText('Leave hunt'));
		await screen.findByText('Logged out page');
	});

	it('shows a definite rejection, rolls back the optimistic view, and permits a corrected submission', async () => {
		const service = backend();
		service.onCommand(async () =>
			json(
				{ error: { code: 'conflict', message: 'Rejected by server' } },
				409
			)
		);
		showSite(store);
		await screen.findByText('HTTP Hunt');
		edit('Change name', 'new puzzle name', 'Rejected name');
		fireEvent.click(screen.getByRole('button', { name: 'Change Name' }));
		await screen.findByText("Your change wasn't saved: Rejected by server");
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		expect(screen.getByText('Puzzle')).toBeInTheDocument();
		expect(screen.queryByText('Retry save')).not.toBeInTheDocument();
		service.onCommand();
		edit('Change name', 'new puzzle name', 'Accepted');
		fireEvent.click(screen.getByRole('button', { name: 'Change Name' }));
		await waitFor(() => expect(service.commands).toHaveLength(2));
		expect(
			screen.queryByText(/Your change wasn't saved/)
		).not.toBeInTheDocument();
		expect(service.commands[1].commandId).not.toBe(
			service.commands[0].commandId
		);
	});

	it('removes an optimistic add if its retry is rejected, without requiring a hunt refresh', async () => {
		const service = backend();
		service.onCommand(async () => {
			throw new Error('offline');
		});
		showSite(store);
		await screen.findByText('HTTP Hunt');
		edit('Add a sibling puzzle', 'name', 'New puzzle');
		const add = screen.getByRole('button', { name: 'Add puzzle' });
		fireEvent.click(add);
		expect(
			screen.getByText('All fields must be filled.')
		).toBeInTheDocument();
		expect(service.commands).toHaveLength(0);
		fireEvent.change(screen.getByPlaceholderText('url'), {
			target: { value: 'https://new.test' },
		});
		fireEvent.click(add);
		await screen.findByText(/You may have unsaved changes/);
		expect(screen.getByText('New puzzle')).toBeInTheDocument();
		service.onCommand(async () =>
			json(
				{ error: { code: 'conflict', message: 'Cannot add puzzle' } },
				409
			)
		);
		fireEvent.click(screen.getByRole('button', { name: 'Retry save' }));
		await screen.findByText("Your change wasn't saved: Cannot add puzzle");
		expect(screen.queryByText('New puzzle')).not.toBeInTheDocument();
		expect(
			screen.queryByRole('button', { name: 'Refresh' })
		).not.toBeInTheDocument();
		expect(service.commands[1]).toEqual(service.commands[0]);
		edit('Change name', 'new puzzle name', 'Another edit');
		expect(
			screen.getByRole('button', { name: 'Change Name' })
		).toBeEnabled();
	});

	it('shows a missing hunt without loading a document', async () => {
		const service = backend();
		service.metadata.mockResolvedValueOnce(
			json({ body: 'Hunt not found' }, 404)
		);
		showSite(store);
		expect(await screen.findByRole('alert')).toHaveTextContent(
			/not found/i
		);
		expect(service.fetch).toHaveBeenCalledTimes(1);
	});

	it('rejects metadata from a different guild before loading its document', async () => {
		const service = backend();
		service.metadata.mockResolvedValueOnce(
			json({ ...postgres, guildId: '987654321098765432' })
		);
		showSite(store);
		expect(await screen.findByRole('alert')).toHaveTextContent(
			/different guild/i
		);
		expect(service.fetch).toHaveBeenCalledTimes(1);
	});

	it('ignores a late load after route departure and closes its Fluid session', async () => {
		const service = backend();
		service.metadata.mockResolvedValueOnce(json(fluid));
		const pending = deferred<IPuzzlehuntSession>();
		vi.mocked(loadExistingPuzzlehunt)
			.mockClear()
			.mockReturnValue(pending.promise);
		const session = fluidSession();
		vi.spyOn(session.puzzlehunt, 'subscribe');
		showSite(store);
		await waitFor(() =>
			expect(loadExistingPuzzlehunt).toHaveBeenCalledOnce()
		);
		fireEvent.click(screen.getByText('Leave hunt'));
		await screen.findByText('Logged out page');
		await act(async () => {
			pending.resolve(session);
		});
		expect(session.close).toHaveBeenCalledOnce();
		expect(session.puzzlehunt.subscribe).not.toHaveBeenCalled();
	});

	it('does not send credentials after logout while an HTTP load is pending', async () => {
		const service = backend();
		const pending = deferred<Response>();
		service.onRead(() => pending.promise);
		const view = showSite(store);
		await waitFor(() => expect(service.fetch).toHaveBeenCalledTimes(2));
		view.unmount();
		store.dispatch(logout());
		await act(async () => {
			pending.resolve(json(service.state));
		});
		expect(service.fetch).toHaveBeenCalledTimes(2);
		expect(screen.queryByText('HTTP Hunt')).not.toBeInTheDocument();
	});

	it.each(['auth loss', 'unmount'])(
		'drops an uncertain edit on %s without replaying it when reopened',
		async (exit) => {
			const service = backend();
			service.onCommand(async () => {
				throw new Error('offline');
			});
			const view = showSite(store);
			await screen.findByText('HTTP Hunt');
			edit('Change name', 'new puzzle name', 'Unconfirmed rename');
			fireEvent.click(
				screen.getByRole('button', { name: 'Change Name' })
			);
			await screen.findByText('Retry save');
			expect(screen.getByText('Unconfirmed rename')).toBeInTheDocument();
			const firstStream = service.streams()[0][1].signal;
			service.onCommand();
			if (exit === 'auth loss') {
				const principal = store.getState().auth.aad;
				act(() => {
					store.dispatch(logout());
				});
				expect(await screen.findByRole('alert')).toHaveTextContent(
					/sign in/i
				);
				act(() => {
					store.dispatch(clientPrincipalReceived(principal));
					setToken(store, 'renewed-token');
				});
			} else {
				view.unmount();
				showSite(store);
			}
			await screen.findByText('Puzzle');
			await waitFor(() => expect(service.streams()).toHaveLength(2));
			expect(firstStream.aborted).toBe(true);
			expect(screen.queryByText('Retry save')).not.toBeInTheDocument();
			expect(service.commands).toHaveLength(1);
		}
	);
});
