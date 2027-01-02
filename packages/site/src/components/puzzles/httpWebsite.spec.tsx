import * as React from 'react';
import * as fakeIDB from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { persistReducer } from 'redux-persist';
import storage from 'redux-persist/es/storage';
import { createMemoryRouter, Link, RouterProvider } from 'react-router-dom';
import {
	applyHuntCommand,
	snowflake,
	type HuntCommandRequest,
	type HuntSnapshot,
} from '@belle-puzzles/puzzlehunt-model/document';
import {
	HttpHuntDocumentClient,
	parsePuzzlehuntDescriptor,
	type PuzzlehuntDescriptor,
} from '@belle-puzzles/puzzlehunt-model/http';
import { PuzzlehuntModel } from '@belle-puzzles/puzzlehunt-model/model';
import { Router } from '../../router';
import { readHuntEndpoints } from '../../services/huntEndpoints';
import { IndexedDbHuntSnapshotCache } from '../../services/huntSnapshots';
import { belleBotApi } from '../../services/belleBotApi';
import { rootReducer } from '../../store/reducer';
import { login } from '../../store/auth';
import { logout } from '../../store/logout';
import { setSolveNotificationPreference } from '../../store/solveNotifications';
import { dismissalRevision } from './solveDismissals';
import type { AppStore } from '../../store/store';
import { Puzzles } from './puzzles';
import { AddModal } from './modals/addModal';
import { HuntRoute } from './huntRoute';
import { WorkspaceRoute } from './workspace';
import { Dialog } from '../../fast/reactComponents';

vi.mock('../../loaders', () => ({
	finishAuthReturn: async () => null,
}));
vi.mock('../../fast', async (original) => ({
	Anchor: (await original<typeof import('../../fast')>()).Anchor,
	Button: ({ appearance, ...props }) => <button {...props} />,
	Card: (props: React.HTMLAttributes<HTMLDivElement>) => <div {...props} />,
	Combobox: (props: React.HTMLAttributes<HTMLDivElement>) => (
		<div {...props} />
	),
	Option: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
		<button {...props} />
	),
	// Expose the role to jsdom queries while keeping FAST's real overlay and cancel event.
	Dialog: (props: React.ComponentProps<typeof Dialog>) => (
		<Dialog role="dialog" {...props} />
	),
	Menu: (await original<typeof import('../../fast')>()).Menu,
	MenuItem: (await original<typeof import('../../fast')>()).MenuItem,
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
	Skeleton: (await original<typeof import('../../fast')>()).Skeleton,
}));

const id = (n: number) =>
	`00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const guildId = '123456789012345678';
const firstUserId = '100000000000000001';
const secondUserId = '100000000000000002';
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
const legacy = {
	fluidFileId: 'fluid-file',
	name: 'Fluid Hunt',
	googleFolderId: 'folder',
	indexId: 'index',
	allPuzzlesRoleId: 'role',
};
const localEnv = {
	PROD: false,
	MODE: 'development',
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
				belleBotApi.middleware
			),
	});
	setToken(store, 'first-token');
	return store;
}

function setToken(
	store: AppStore,
	value: string,
	userId = firstUserId,
	expiry = new Date(Date.now() + 60 * 60 * 1000).toISOString()
) {
	store.dispatch(
		login({
			user: {
				id: userId,
				username: 'hunter',
				avatar: null,
				global_name: null,
			},
			context: { token: { value, expiry }, scopes: [] },
		})
	);
}

function backend(
	botOrigin = localEnv.VITE_BELLE_BOT_BASE_URL,
	documentBase = localEnv.VITE_PUZZLEHUNT_SERVICE_BASE_URL
) {
	const metadata = vi.fn(async () => json(postgres));
	const mutualGuilds = vi.fn(async () =>
		json({ mutualGuilds: [{ id: guildId, name: 'Shared server' }] })
	);
	let state = snapshot();
	const receipts = new Map<string, number>();
	const commands: HuntCommandRequest[] = [];
	let commandOverride:
		| ((request: HuntCommandRequest) => Promise<Response>)
		| undefined;
	let readOverride: (() => Promise<Response>) | undefined;
	const streams: ReadableStreamDefaultController<Uint8Array>[] = [];
	const openStream = vi.fn(
		() =>
			new Response(
				new ReadableStream<Uint8Array>({
					start(controller) {
						streams.push(controller);
					},
				}),
				{ headers: { 'Content-Type': 'text/event-stream' } }
			)
	);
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
		) {
			return metadata();
		}
		if (url.href === `${botOrigin}/api/discord/userId/mutualGuilds`) {
			return mutualGuilds();
		}
		const huntUrl = `${documentBase}/guilds/${state.guildId}/hunts/${state.huntId}`;
		if (url.href === `${huntUrl}/changes`) {
			return openStream();
		}
		if (url.origin + url.pathname === `${huntUrl}/commands`) {
			const request: HuntCommandRequest = JSON.parse(String(init.body));
			commands.push(request);
			return commandOverride ? commandOverride(request) : commit(request);
		}
		if (url.origin + url.pathname !== huntUrl) {
			throw new Error(`Unexpected request: ${url}`);
		}
		if (readOverride) {
			return readOverride();
		}
		return json(url.search ? { type: 'snapshot', snapshot: state } : state);
	});
	vi.stubGlobal('fetch', fetch);
	return {
		fetch,
		openStream,
		metadata,
		mutualGuilds,
		streams: () =>
			fetch.mock.calls.filter(([url]) =>
				String(url).endsWith('/changes')
			),
		commands,
		commit,
		notify(index = streams.length - 1) {
			const data = JSON.stringify({
				huntId: state.huntId,
				revision: state.revision,
			});
			streams[index].enqueue(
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

function openPage(store: AppStore, path: string) {
	window.history.replaceState(null, '', path);
	return render(
		<Provider store={store}>
			<Router />
		</Provider>
	);
}

function edit(menu: string, placeholder?: string, value?: string) {
	fireEvent.contextMenu(document.getElementById(`puzzle-obj-${puzzleId}`));
	if (menu !== 'Solve') {
		fireEvent.click(
			screen.getByRole('menuitem', { name: 'Manage puzzle…' })
		);
	}
	fireEvent.click(screen.getByRole('menuitem', { name: menu }));
	if (placeholder) {
		fireEvent.change(screen.getByPlaceholderText(placeholder), {
			target: { value },
		});
	}
}

let store: AppStore;
beforeEach(() => {
	vi.stubEnv('MODE', 'development');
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
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

describe('Local website configuration and metadata', () => {
	it('opens a hunt from a single authenticated server-list request to the configured bot', async () => {
		const service = backend();
		openPage(store, '/servers');
		const option = await screen.findByRole('link', {
			name: 'Shared server',
		});
		expect(service.fetch).toHaveBeenCalledTimes(1);
		const [request] = service.fetch.mock.calls[0];
		if (!(request instanceof Request)) {
			throw new Error('Expected a bot request');
		}
		expect(request.cache).toBe('no-store');
		expect(request.url).toBe(
			`${localEnv.VITE_BELLE_BOT_BASE_URL}/api/discord/userId/mutualGuilds`
		);
		expect(request.headers.get('Authorization')).toBe('Bearer first-token');
		fireEvent.click(option);
		await screen.findByText('Puzzle');
		expect(window.location.pathname).toBe(`/hunt/${guildId}`);
	});

	it('shows decorative guild icons, falls back on failure, and tries a changed icon on refresh', async () => {
		const service = backend();
		const guildList = (icon: string) =>
			json({
				mutualGuilds: [
					{ id: guildId, name: 'Autumn', icon },
					{ id: secondUserId, name: 'Winter', icon: null },
				],
			});
		service.mutualGuilds.mockResolvedValueOnce(guildList('autumn-icon'));
		openPage(store, '/servers');
		const autumn = await screen.findByRole('link', { name: 'Autumn' });
		const icon = within(autumn).getByAltText('');
		const cdn = `https://cdn.discordapp.com/icons/${guildId}`;
		expect(icon).toHaveAttribute('src', `${cdn}/autumn-icon.png?size=64`);
		expect(icon).toHaveAttribute('crossorigin', 'anonymous');

		const winter = screen.getByRole('link', { name: 'Winter' });
		expect(within(winter).queryByAltText('')).not.toBeInTheDocument();
		expect(within(winter).getByText('W')).toBeVisible();
		fireEvent.error(icon);
		expect(within(autumn).queryByAltText('')).not.toBeInTheDocument();
		expect(within(autumn).getByText('A')).toBeVisible();
		expect(autumn).toHaveAccessibleName('Autumn');
		expect(service.fetch).toHaveBeenCalledTimes(1);

		service.mutualGuilds.mockResolvedValueOnce(guildList('new-icon'));
		fireEvent.click(
			screen.getByRole('button', { name: 'Refresh server list' })
		);
		expect(await within(autumn).findByAltText('')).toHaveAttribute(
			'src',
			`${cdn}/new-icon.png?size=64`
		);
		expect(service.fetch).toHaveBeenCalledTimes(2);
	});

	it('hides the previous account’s server list while loading the next one', async () => {
		const service = backend();
		openPage(store, '/servers');
		await screen.findByRole('link', { name: 'Shared server' });
		const pending = deferred<Response>();
		service.mutualGuilds.mockImplementationOnce(() => pending.promise);
		act(() => setToken(store, 'second-token', secondUserId));
		expect(screen.queryByText('Shared server')).not.toBeInTheDocument();
		await waitFor(() =>
			expect(service.mutualGuilds).toHaveBeenCalledTimes(2)
		);
		const [request] = service.fetch.mock.lastCall;
		expect((request as Request).headers.get('authorization')).toBe(
			'Bearer second-token'
		);
		pending.resolve(
			json({ mutualGuilds: [{ id: guildId, name: 'Second server' }] })
		);
		await screen.findByRole('link', { name: 'Second server' });
	});

	it('filters server links locally and restores them when the search clears', async () => {
		const service = backend();
		service.mutualGuilds.mockResolvedValueOnce(
			json({
				mutualGuilds: [
					{ id: guildId, name: 'Autumn' },
					{ id: secondUserId, name: 'Winter' },
				],
			})
		);
		openPage(store, '/servers');
		const search = await screen.findByRole('searchbox', {
			name: 'Search servers',
		});
		fireEvent.change(search, { target: { value: ' WIN ' } });
		expect(screen.getByRole('link', { name: 'Winter' })).toHaveAttribute(
			'href',
			`/hunt/${secondUserId}`
		);
		expect(
			screen.queryByRole('link', { name: 'Autumn' })
		).not.toBeInTheDocument();
		fireEvent.change(search, { target: { value: 'Summer' } });
		expect(screen.getByRole('status')).toHaveTextContent(
			'No servers match'
		);
		fireEvent.change(search, { target: { value: '' } });
		expect(screen.getByRole('link', { name: 'Autumn' })).toBeVisible();
		expect(service.mutualGuilds).toHaveBeenCalledTimes(1);
	});

	it('discards untrusted destination fields from PostgreSQL metadata', () => {
		expect(
			parsePuzzlehuntDescriptor({
				...postgres,
				serviceUrl: 'https://untrusted.test',
				token: 'untrusted',
			})
		).toEqual(postgres);
	});

	it('accepts PostgreSQL metadata without log channels', () => {
		const { loggingChannelIds: _, ...required } = configuration;
		const withoutLogs = { ...postgres, configuration: required };
		expect(parsePuzzlehuntDescriptor(withoutLogs)).toStrictEqual(
			withoutLogs
		);
	});

	it.each(['development', 'local-postgres', 'test'])(
		'uses local endpoints in %s',
		(MODE) => {
			expect(readHuntEndpoints({ ...localEnv, MODE }, page)).toEqual({
				botBaseUrl: localEnv.VITE_BELLE_BOT_BASE_URL,
				documentBaseUrl: localEnv.VITE_PUZZLEHUNT_SERVICE_BASE_URL,
			});
		}
	);

	it.each([
		{ PROD: true },
		{ VITE_PUZZLEHUNT_SERVICE_BASE_URL: '' },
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
	it.each(['production', 'combined-host', 'remote-bot'])(
		'uses the hosted endpoints in %s',
		(MODE) => {
			const config = { ...env, MODE, PROD: MODE !== 'remote-bot' };
			expect(readHuntEndpoints(config, page)).toEqual({
				botBaseUrl: origin,
				documentBaseUrl: `${origin}/puzzlehunt`,
			});
		}
	);
	it('rejects unknown modes even if a combined origin is set', () => {
		expect(() =>
			readHuntEndpoints({ ...env, MODE: 'unknown' }, page)
		).toThrow();
	});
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
				{ userId: firstUserId, guildId },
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

describe('Persistent hunt snapshots', () => {
	const partition = {
		owner: firstUserId,
		service: localEnv.VITE_PUZZLEHUNT_SERVICE_BASE_URL,
	};
	const cacheFor = (options = partition) =>
		new IndexedDbHuntSnapshotCache(options, () => true);
	const cache = cacheFor();
	const otherOwner = cacheFor({ ...partition, owner: secondUserId });
	const scope = { guildId: snowflake(guildId), huntId: postgres.huntId };
	const huntUrl = `${partition.service}/guilds/${guildId}/hunts/${scope.huntId}`;
	beforeEach(() => {
		for (const [key, value] of Object.entries(fakeIDB)) {
			if (key.startsWith('IDB')) {
				vi.stubGlobal(key, value);
			}
		}
		vi.stubGlobal('indexedDB', new fakeIDB.IDBFactory());
	});

	it('reopens from revision 40, applies the authenticated delta and remembers revision 41', async () => {
		const service = backend();
		service.state = { ...service.state, revision: 40 };
		const first = showSite(store);
		await screen.findByText('Puzzle');
		await waitFor(async () =>
			expect((await cache.load(scope))?.revision).toBe(40)
		);
		first.unmount();
		service.fetch.mockClear();
		const response = deferred<Response>();
		service.onRead(() => response.promise);
		showSite(store);
		await waitFor(() =>
			expect(service.fetch).toHaveBeenCalledWith(
				`${huntUrl}?since=40`,
				expect.objectContaining({
					headers: expect.objectContaining({
						Authorization: 'Bearer first-token',
					}),
				})
			)
		);
		expect(screen.queryByText('Puzzle')).not.toBeInTheDocument();
		const { nodes, name, configuration } = service.state.document;
		response.resolve(
			json({
				type: 'delta',
				delta: {
					...scope,
					schemaVersion: 1,
					baseRevision: 40,
					revision: 41,
					name,
					configuration,
					upsertNodes: [
						{ ...nodes[puzzleId], name: 'Changed while closed' },
					],
					deletedNodeIds: [],
				},
			})
		);
		await screen.findByText('Changed while closed');
		await waitFor(async () => {
			const saved = await cache.load(scope);
			expect(saved?.revision).toBe(41);
			expect(saved.document.nodes[puzzleId].name).toBe(
				'Changed while closed'
			);
		});
		expect(
			service.fetch.mock.calls.some(([url]) => String(url) === huntUrl)
		).toBe(false);
	});

	it('does not display the disk snapshot when the document GET is forbidden', async () => {
		const service = backend();
		await cache.save(service.state);
		service.onRead(async () =>
			json(
				{ error: { code: 'forbidden', message: 'Access revoked' } },
				403
			)
		);
		showSite(store);
		expect(await screen.findByRole('alert')).toHaveTextContent(
			/Access revoked|403/i
		);
		expect(screen.queryByText('Puzzle')).not.toBeInTheDocument();
		expect(service.fetch).toHaveBeenCalledWith(
			`${huntUrl}?since=0`,
			expect.anything()
		);
		expect(service.fetch).not.toHaveBeenCalledWith(
			huntUrl,
			expect.anything()
		);
		expect(service.streams()).toHaveLength(0);
	});

	it('opens with a full GET after seven days', async () => {
		const service = backend();
		const now = Date.now();
		await cache.save(service.state);
		vi.spyOn(Date, 'now').mockReturnValue(now + 8 * 24 * 60 * 60 * 1000);
		setToken(store, 'renewed-token');
		showSite(store);
		await screen.findByText('Puzzle');
		expect(service.fetch).toHaveBeenCalledWith(huntUrl, expect.anything());
	});

	it('opens with a full GET if the stored document is corrupt', async () => {
		const service = backend();
		const snap = service.state;
		await cache.save({
			...snap,
			revision: 40,
			document: {
				...snap.document,
				nodes: { [puzzleId]: snap.document.nodes[puzzleId] },
			},
		});
		showSite(store);
		await screen.findByText('Puzzle');
		expect(service.fetch).toHaveBeenCalledWith(huntUrl, expect.anything());
		await waitFor(async () =>
			expect((await cache.load(scope))?.revision).toBe(0)
		);
	});

	it('opens normally when the browser denies access to IndexedDB', async () => {
		const service = backend();
		vi.spyOn(indexedDB, 'open').mockImplementation(() => {
			throw new DOMException('Storage denied', 'SecurityError');
		});
		showSite(store);
		await screen.findByText('Puzzle');
		expect(service.fetch).toHaveBeenCalledWith(huntUrl, expect.anything());
	});

	it('repairs the cached base if the server has rolled back', async () => {
		const service = backend();
		await cache.save({ ...service.state, revision: 40 });
		showSite(store);
		await screen.findByText('Puzzle');
		expect(service.fetch).toHaveBeenCalledWith(
			`${huntUrl}?since=40`,
			expect.anything()
		);
		await waitFor(async () =>
			expect((await cache.load(scope))?.revision).toBe(0)
		);
	});

	it('saves only acknowledged edits, and clears only the signed-out owner', async () => {
		const service = backend();
		await otherOwner.save(service.state);
		showSite(store);
		await screen.findByText('Puzzle');
		const response = deferred<Response>();
		service.onCommand(() => response.promise);
		edit('Change name', 'new puzzle name', 'Renamed');
		fireEvent.click(screen.getByRole('button', { name: 'Change Name' }));
		await screen.findByText('Renamed');
		expect((await cache.load(scope)).document.nodes[puzzleId].name).toBe(
			'Puzzle'
		);
		await act(async () => response.reject(new Error('response lost')));
		await screen.findByText('Retry save');
		expect((await cache.load(scope)).document.nodes[puzzleId].name).toBe(
			'Puzzle'
		);
		service.onCommand();
		fireEvent.click(screen.getByRole('button', { name: 'Retry save' }));
		await waitFor(async () =>
			expect((await cache.load(scope))?.revision).toBe(1)
		);
		await act(async () => {
			await store.dispatch(logout());
		});
		expect(await cache.load(scope)).toBeUndefined();
		expect((await otherOwner.load(scope))?.revision).toBe(0);
	});

	it('keeps the newest revision across competing writes and isolates service and hunt scopes', async () => {
		const snap = snapshot();
		const save = (revision: number) => cache.save({ ...snap, revision });
		await Promise.all([save(41), save(42), save(40)]);
		expect((await cache.load(scope))?.revision).toBe(42);
		expect(
			await cacheFor({
				...partition,
				service: 'https://other.test',
			}).load(scope)
		).toBeUndefined();
		expect(await otherOwner.load(scope)).toBeUndefined();
		expect(
			await cache.load({
				...scope,
				guildId: snowflake('999'),
			})
		).toBeUndefined();
		expect(await cache.load({ ...scope, huntId: id(100) })).toBeUndefined();
	});

	it('does not repopulate the cache from a read that finishes after logout', async () => {
		const service = backend();
		await cache.save(service.state);
		const response = deferred<Response>();
		service.onRead(() => response.promise);
		showSite(store);
		await waitFor(() =>
			expect(service.fetch).toHaveBeenCalledWith(
				`${huntUrl}?since=0`,
				expect.anything()
			)
		);
		await act(async () => {
			await store.dispatch(logout());
		});
		await act(async () =>
			response.resolve(
				json({
					type: 'snapshot',
					snapshot: { ...service.state, revision: 1 },
				})
			)
		);
		expect(await cache.load(scope)).toBeUndefined();
		expect(service.streams()).toHaveLength(0);
	});

	it('switches accounts in the same hunt without sharing metadata, an open model, or disk snapshots', async () => {
		const service = backend();
		service.state = { ...service.state, revision: 40 };
		showSite(store);
		await screen.findByText('Puzzle');
		const firstStream = service.streams()[0][1].signal;
		await waitFor(async () =>
			expect((await cache.load(scope))?.revision).toBe(40)
		);

		const pending = deferred<Response>();
		service.metadata.mockImplementationOnce(() => pending.promise);
		service.fetch.mockClear();
		act(() => setToken(store, 'second-token', secondUserId));
		expect(firstStream.aborted).toBe(true);
		expect(screen.queryByText('HTTP Hunt')).not.toBeInTheDocument();
		expect(screen.queryByText('Puzzle')).not.toBeInTheDocument();
		await waitFor(() => expect(service.fetch).toHaveBeenCalledTimes(1));
		const [request] = service.fetch.mock.calls[0];
		expect((request as Request).url).toBe(
			`${localEnv.VITE_BELLE_BOT_BASE_URL}/guilds/${guildId}/puzzlehunt`
		);
		expect((request as Request).headers.get('authorization')).toBe(
			'Bearer second-token'
		);

		// Even a late refetch for the old key must not use the new credentials.
		const stale = await store.dispatch(
			belleBotApi.endpoints.getPuzzlehuntContext.initiate(
				{ userId: firstUserId, guildId },
				{ subscribe: false, forceRefetch: true }
			)
		);
		expect(stale.isError).toBe(true);
		expect(service.fetch).toHaveBeenCalledTimes(1);

		service.state = {
			...service.state,
			revision: 1,
			document: { ...service.state.document, nodes: {} },
		};
		pending.resolve(json({ ...postgres, name: 'Second hunt' }));
		await screen.findByText('Second hunt');
		expect(screen.getByText('No puzzles yet!')).toBeInTheDocument();
		expect(service.fetch).toHaveBeenCalledWith(
			huntUrl,
			expect.objectContaining({
				headers: expect.objectContaining({
					Authorization: 'Bearer second-token',
				}),
			})
		);
		expect(service.fetch).not.toHaveBeenCalledWith(
			`${huntUrl}?since=40`,
			expect.anything()
		);
		await waitFor(async () =>
			expect((await otherOwner.load(scope))?.revision).toBe(1)
		);
		expect((await cache.load(scope))?.revision).toBe(40);
	});

	it('persists a revision learned from the change stream without a local edit', async () => {
		const service = backend();
		showSite(store);
		await waitFor(() => expect(service.streams()).toHaveLength(1));
		service.commit({
			commandId: id(10),
			command: {
				type: 'set-property',
				nodeId: puzzleId,
				property: 'name',
				value: 'Remote rename',
			},
		});
		await act(async () => service.notify());
		await screen.findByText('Remote rename');
		await waitFor(async () => {
			const saved = await cache.load(scope);
			expect(saved?.revision).toBe(1);
			expect(saved.document.nodes[puzzleId].name).toBe('Remote rename');
		});
	});
});

describe('Backend loading and lifecycle', () => {
	it('opens a linked round and its ancestors when the hunt finishes loading', async () => {
		const service = backend();
		const inner = id(4);
		service.commit({
			commandId: id(10),
			command: {
				type: 'add',
				nodes: [
					{
						id: inner,
						type: 'round',
						name: 'Inner',
						url: '',
						parentId: rootId,
					},
				],
			},
		});
		openPage(store, `/hunt/${guildId}#round-obj-${inner}`);
		await screen.findByText('Inner');
		for (const round of [rootId, inner]) {
			expect(
				document.getElementById(`round-obj-${round}`)
			).toHaveProperty('expanded', true);
		}
	});

	it('replaces the loading skeleton with the hunt overview when the document is ready', async () => {
		const service = backend();
		const pending = deferred<Response>();
		const read = vi.fn(() => pending.promise);
		service.onRead(read);
		showSite(store);
		await waitFor(() => expect(read).toHaveBeenCalled());
		expect(
			screen.getByRole('status', { name: 'Loading puzzlehunt' })
		).toBeInTheDocument();
		expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();

		await act(async () => pending.resolve(json(service.state)));
		expect(await screen.findByRole('searchbox')).toBeInTheDocument();
		expect(
			screen.queryByRole('status', { name: 'Loading puzzlehunt' })
		).not.toBeInTheDocument();
	});

	it.each(['signed out', 'expired'])(
		'does not open the hunt when the Discord session is %s',
		async (session) => {
			const service = backend();
			if (session === 'signed out') {
				await store.dispatch(logout());
			} else {
				setToken(
					store,
					'expired-token',
					firstUserId,
					'2000-01-01T00:00:00Z'
				);
			}
			showSite(store);
			expect(await screen.findByRole('alert')).toHaveTextContent(
				'Sign in to open this hunt.'
			);
			expect(service.fetch).not.toHaveBeenCalled();
		}
	);

	it.each([
		['untagged', legacy],
		['explicit Fluid', { ...legacy, backend: 'fluid' }],
		['untagged PostgreSQL', { ...postgres, backend: undefined }],
	])(
		'rejects %s metadata without opening a document',
		async (_label, invalid) => {
			const service = backend();
			service.metadata.mockResolvedValueOnce(json(invalid));
			showSite(store);
			expect(await screen.findByRole('alert')).toHaveTextContent(
				'Error loading puzzlehunt content:'
			);
			expect(service.fetch).toHaveBeenCalledTimes(1);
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
		expect(service.metadata).toHaveBeenCalledTimes(1);
	});

	it('dismisses the offline card across hunt views, then shows new connection states until caught up', async () => {
		const service = backend();
		const online = vi
			.spyOn(navigator, 'onLine', 'get')
			.mockReturnValue(true);
		const { router } = showSite(store);
		await screen.findByText('Puzzle');
		await waitFor(() => expect(service.streams()).toHaveLength(1));
		act(() => service.notify());
		await waitFor(() =>
			expect(screen.queryByText(/Connecting to live/)).toBeNull()
		);

		online.mockReturnValue(false);
		fireEvent(window, new Event('offline'));
		expect(service.streams()[0][1].signal.aborted).toBe(true);
		expect(screen.getByText(/^You are offline\./)).toBeVisible();
		expect(screen.getByText('Puzzle')).toBeVisible();
		const notifications = within(
			screen.getByRole('complementary', { name: 'Notifications' })
		);
		fireEvent.click(
			notifications.getByRole('button', { name: 'Dismiss notification' })
		);
		await act(async () => {
			await router.navigate(`/hunt/${guildId}/puzzle/${puzzleId}`);
		});
		expect(
			screen.getByRole('link', { name: 'Back to hunt' })
		).toBeVisible();
		expect(screen.queryByText(/^You are offline\./)).toBeNull();
		service.state = {
			...service.state,
			revision: 1,
			document: applyHuntCommand(
				service.state.document,
				{
					type: 'set-property',
					property: 'name',
					nodeId: puzzleId,
					value: 'Edited while offline',
				},
				1234
			).document,
		};
		const read = deferred<Response>();
		service.onRead(() => read.promise);
		online.mockReturnValue(true);
		fireEvent(window, new Event('online'));
		await waitFor(() => expect(service.streams()).toHaveLength(2));
		act(() => service.notify());
		expect(
			await notifications.findByText(/Reconnecting to live updates/)
		).toBeVisible();
		expect(screen.getByText('Puzzle')).toBeVisible();
		read.resolve(json({}, 503));
		expect(
			await screen.findByText(/^Live updates unavailable/)
		).toBeVisible();

		service.onRead();
		fireEvent.focus(window);
		expect(await screen.findByText('Edited while offline')).toBeVisible();
		await waitFor(() =>
			expect(notifications.queryByRole('button')).toBeNull()
		);
		online.mockReturnValue(false);
		fireEvent(window, new Event('offline'));
		expect(notifications.getByText(/^You are offline\./)).toBeVisible();
		expect(service.streams()).toHaveLength(2);
		expect(service.commands).toHaveLength(0);
	});

	it('stops synchronization while hidden and recovers from a failed stream restart in the workspace', async () => {
		vi.useFakeTimers();
		const visibility = vi
			.spyOn(document, 'visibilityState', 'get')
			.mockReturnValue('visible');
		const service = backend();
		const { router } = showSite(store);
		const tick = (ms: number) =>
			act(async () => {
				await vi.advanceTimersByTimeAsync(ms);
			});
		await tick(0);
		await act(async () => {
			await router.navigate(`/hunt/${guildId}/puzzle/${puzzleId}`);
		});
		expect(service.openStream).toHaveBeenCalledTimes(1);
		const first = service.streams()[0][1].signal;
		visibility.mockReturnValue('hidden');
		fireEvent(document, new Event('visibilitychange'));
		await tick(30_000);
		await act(async () => service.notify()); // Keep the original stream healthy.
		await tick(30_000);
		expect(first.aborted).toBe(true);
		const paused = service.fetch.mock.calls.length;
		await tick(60_000);
		expect(service.fetch).toHaveBeenCalledTimes(paused);

		service.openStream.mockReturnValueOnce(json({}, 503));
		visibility.mockReturnValue('visible');
		fireEvent(document, new Event('visibilitychange'));
		await tick(0);
		expect(screen.getByText(/^Live updates unavailable/)).toBeVisible();
		await tick(1500); // First automatic retry (including jitter).
		expect(service.openStream).toHaveBeenCalledTimes(3);
		await act(async () => service.notify());
		expect(screen.queryByText(/may be out of date/)).toBeNull();
		expect(screen.getByText('Puzzle')).toBeVisible();
	});
});

describe('Solve notifications', () => {
	const dismissalPrefix = `belle.solveDismissed:${firstUserId}:${guildId}:${postgres.huntId}:${puzzleId}:`;
	const dismissedKey = dismissalPrefix + 'ONCE';
	const card = { name: 'Solved: Puzzle' };
	const workspace = `/hunt/${guildId}/puzzle/${puzzleId}`;
	function addPuzzle(service: ReturnType<typeof backend>, name: string) {
		const node = {
			id: crypto.randomUUID(),
			type: 'puzzle',
			name,
			url: 'https://hunt.test/new',
			parentId: rootId,
		} as const;
		service.commit({
			commandId: crypto.randomUUID(),
			command: { type: 'add', nodes: [node] },
		});
		return node.id;
	}
	function answer(
		service: ReturnType<typeof backend>,
		value: string | null,
		nodeId = puzzleId
	) {
		service.commit({
			commandId: crypto.randomUUID(),
			command: {
				type: 'set-property',
				property: 'answer',
				nodeId,
				value,
			},
		});
	}
	afterEach(() => {
		localStorage.removeItem(dismissedKey);
		localStorage.removeItem(dismissalPrefix + 'FIRST, SECOND');
		localStorage.removeItem('belle.solveNotifications');
	});

	it('saves the three settings and follows a preference change from another tab', async () => {
		openPage(store, '/settings');
		const group = within(
			await screen.findByRole('group', { name: 'Solve notifications' })
		);
		expect(group.getAllByRole('radio')).toHaveLength(3);
		expect(
			group.getByLabelText('Enabled for the currently open puzzle')
		).toBeChecked();
		fireEvent.click(group.getByLabelText('Enabled on all puzzles'));
		expect(localStorage.getItem('belle.solveNotifications')).toBe('all');
		localStorage.setItem('belle.solveNotifications', 'disabled');
		fireEvent(
			window,
			new StorageEvent('storage', {
				key: 'belle.solveNotifications',
				newValue: 'disabled',
			})
		);
		expect(group.getByLabelText('Disabled')).toBeChecked();
	});

	it('does not announce an initial snapshot or initial catch-up, but announces later catch-up on the same tab', async () => {
		const service = backend();
		setSolveNotificationPreference('all');
		answer(service, 'OLD');
		showSite(store);
		await screen.findByText('Answer: OLD');
		expect(screen.queryByRole('group', card)).toBeNull();
		// First stream baseline includes a puzzle added and solved after the initial read.
		const next = addPuzzle(service, 'Second');
		answer(service, 'CATCHUP', next);
		await act(async () => service.notify());
		await screen.findByText('Answer: CATCHUP');
		expect(screen.queryByRole('group', { name: /Solved:/ })).toBeNull();

		const online = vi
			.spyOn(navigator, 'onLine', 'get')
			.mockReturnValue(false);
		fireEvent(window, new Event('offline'));
		const third = addPuzzle(service, 'Third');
		answer(service, 'NEW', third);
		online.mockReturnValue(true);
		fireEvent(window, new Event('online'));
		await waitFor(() => expect(service.streams()).toHaveLength(2));
		await act(async () => service.notify());
		expect(
			await screen.findByRole('group', { name: 'Solved: Third' })
		).toHaveTextContent('NEW');
	});

	it('detects the first post-catch-up solve even before React renders the live phase', async () => {
		setSolveNotificationPreference('all');
		const service = backend();
		const other = addPuzzle(service, 'Other');
		const sync = vi.spyOn(HttpHuntDocumentClient.prototype, 'syncModel');
		showSite(store);
		await screen.findByText('HTTP Hunt');
		const [model, options] = sync.mock.calls[0];
		// Deliver both committed updates and the real session callback in one React batch.
		await act(async () => {
			answer(service, 'ALREADY SOLVED', other);
			await model.refresh();
			options.onSynced?.();
			answer(service, 'JUST SOLVED');
			await model.refresh();
		});
		expect(
			screen.queryByRole('group', { name: 'Solved: Other' })
		).toBeNull();
		expect(screen.getByRole('group', card)).toHaveTextContent(
			'JUST SOLVED'
		);
	});

	it('only shows new solves for the current route and preference, never a backlog when they change', async () => {
		const service = backend();
		const other = addPuzzle(service, 'Other');
		const { router } = showSite(store);
		await screen.findByText('HTTP Hunt');
		await act(async () => service.notify());
		const publish = async (value: string | null, node = puzzleId) => {
			answer(service, value, node);
			await act(async () => service.notify());
		};
		await publish('FIRST');
		expect(screen.queryByRole('group', card)).toBeNull();
		await act(async () => {
			await router.navigate(workspace);
		});
		expect(screen.queryByRole('group', card)).toBeNull();
		await publish('OTHER', other);
		expect(
			screen.queryByRole('group', { name: 'Solved: Other' })
		).toBeNull();
		await publish(null);
		await publish('SECOND');
		expect(await screen.findByRole('group', card)).toHaveTextContent(
			'SECOND'
		);
		act(() => setSolveNotificationPreference('disabled'));
		await publish(null);
		await publish('THIRD');
		expect(screen.queryByRole('group', card)).toBeNull();
		act(() => setSolveNotificationPreference('all'));
		expect(screen.queryByRole('group', card)).toBeNull();
		await publish(null, other);
		await publish('NEW', other);
		expect(
			await screen.findByRole('group', { name: 'Solved: Other' })
		).toHaveTextContent('NEW');
	});

	it('shares manual and five-second dismissals across tabs, including late readers', async () => {
		setSolveNotificationPreference('all');
		const service = backend();
		const a = within(showSite(store).container);
		await a.findByText('HTTP Hunt');
		const b = within(showSite(makeStore()).container);
		await b.findByText('HTTP Hunt');
		const both = async () =>
			act(async () => {
				service.notify(0);
				service.notify(1);
			});
		await both();
		answer(service, 'ONCE');
		await act(async () => service.notify(0));
		fireEvent.click(
			within(await a.findByRole('group', card)).getByRole('button')
		);
		const first = localStorage.getItem(dismissedKey);
		expect(dismissalRevision(first)).toBe(service.state.revision);
		service.commit({
			commandId: id(5),
			command: {
				type: 'set-property',
				nodeId: rootId,
				property: 'name',
				value: 'Renamed round',
			},
		});
		await act(async () => service.notify(1));
		await b.findByText('Answer: ONCE');
		expect(b.queryByRole('group', card)).toBeNull();
		answer(service, null);
		await both();
		vi.useFakeTimers();
		const tick = (ms: number) =>
			act(() => {
				vi.advanceTimersByTime(ms);
			});
		answer(service, 'ONCE');
		await act(async () => service.notify(0));
		tick(2_000);
		await act(async () => service.notify(1));
		fireEvent(
			window,
			new StorageEvent('storage', { key: dismissedKey, newValue: first })
		);
		expect(b.getByRole('group', card)).toBeVisible();
		// A connection change re-renders both cards, but doesn't reset the solve timer.
		vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
		fireEvent(window, new Event('offline'));
		tick(2_999);
		expect(a.getByRole('group', card)).toBeVisible();
		expect(localStorage.getItem(dismissedKey)).toBe(first);
		tick(1);
		expect(a.queryByRole('group', card)).toBeNull();
		expect(dismissalRevision(localStorage.getItem(dismissedKey))).toBe(
			service.state.revision
		);
		expect(b.getByRole('group', card)).toBeVisible();
		fireEvent(
			window,
			new StorageEvent('storage', {
				key: dismissedKey,
				newValue: localStorage.getItem(dismissedKey),
			})
		);
		expect(b.queryByRole('group', card)).toBeNull();
		tick(5_000);
		expect(
			a.getByRole('group', { name: 'You are offline.' })
		).toBeVisible();
	});

	it('replaces a solve card for a changed answer, but not for an unchanged answer or an unsolve', async () => {
		setSolveNotificationPreference('all');
		const service = backend();
		showSite(store);
		await screen.findByText('HTTP Hunt');
		await act(async () => service.notify());
		vi.useFakeTimers();
		const publish = async (value: string | null) => {
			answer(service, value);
			await act(async () => service.notify());
		};
		const tick = (ms: number) =>
			act(() => {
				vi.advanceTimersByTime(ms);
			});
		await publish('FIRST');
		tick(4_000);
		await publish('FIRST, SECOND');
		expect(screen.getByRole('group', card)).toHaveTextContent(
			'FIRST, SECOND'
		);
		tick(4_999);
		expect(screen.getByRole('group', card)).toBeVisible();
		await publish('FIRST, SECOND');
		tick(1);
		expect(screen.queryByRole('group', card)).toBeNull();
		await publish('THIRD');
		expect(screen.getByRole('group', card)).toHaveTextContent('THIRD');
		await publish(null);
		expect(screen.queryByRole('group', card)).toBeNull();
	});

	it.each([false, true])(
		'dismisses before acknowledgement using the known revision (newer dismissal: %s)',
		async (hasNewerDismissal) => {
			setSolveNotificationPreference('all');
			const service = backend();
			addPuzzle(service, 'Other');
			const revision = service.state.revision;
			const response = deferred<Response>();
			service.onCommand(() => response.promise);
			showSite(store);
			await screen.findByText('HTTP Hunt');
			await act(async () => service.notify());
			edit('Solve', 'Answer', 'ONCE');
			fireEvent.click(
				screen.getByRole('button', { name: 'Solve puzzle' })
			);
			const notice = await screen.findByRole('group', card);
			if (hasNewerDismissal) {
				localStorage.setItem(dismissedKey, String(revision + 1));
			}
			fireEvent.click(within(notice).getByRole('button'));
			expect(dismissalRevision(localStorage.getItem(dismissedKey))).toBe(
				hasNewerDismissal ? revision + 1 : revision
			);
			await act(async () =>
				response.resolve(service.commit(service.commands[0]))
			);
			expect(screen.queryByRole('group', card)).toBeNull();
		}
	);

	it('shows a local solve immediately and removes the card if the server rejects it', async () => {
		setSolveNotificationPreference('all');
		const service = backend();
		const response = deferred<Response>();
		service.onCommand(() => response.promise);
		showSite(store);
		await screen.findByText('HTTP Hunt');
		await act(async () => service.notify());
		edit('Solve', 'Answer', 'MAYBE');
		fireEvent.click(screen.getByRole('button', { name: 'Solve puzzle' }));
		await screen.findByText('Answer: MAYBE');
		expect(screen.getByRole('group', card)).toHaveTextContent('MAYBE');
		await act(async () =>
			response.resolve(
				json({ error: { code: 'conflict', message: 'Rejected' } }, 409)
			)
		);
		await screen.findByRole('alert');
		expect(screen.queryByRole('group', card)).toBeNull();
	});
});

describe('Changing parents and checking round capacity', () => {
	const node = (
		n: number,
		type: 'puzzle' | 'round',
		name: string,
		parentId?: string
	) => ({ id: id(n), type, name, url: `https://hunt.test/${n}`, parentId });
	const fillers = (count: number, parentId: string) =>
		Array.from({ length: count }, (_, i) =>
			node(100 + i, 'puzzle', `Filler ${i}`, parentId)
		);

	async function start(...nodes: ReturnType<typeof node>[]) {
		const service = backend();
		if (nodes.length) {
			service.commit({
				commandId: id(90),
				command: { type: 'add', nodes },
			});
		}
		showSite(store);
		await screen.findByText('HTTP Hunt');
		await waitFor(() => expect(service.streams()).toHaveLength(1));
		return service;
	}

	function manage(name: string, type: 'round' | 'puzzle', action: string) {
		fireEvent.click(
			screen.getByRole('button', { name: `Actions for ${name}` })
		);
		fireEvent.click(
			screen.getByRole('menuitem', { name: `Manage ${type}…` })
		);
		fireEvent.click(screen.getByRole('menuitem', { name: action }));
	}

	function chooseParent(value: string) {
		fireEvent.change(
			screen.getByRole('combobox', { name: 'Destination round' }),
			{
				target: { value },
			}
		);
	}

	function fillRow(index: number, name: string) {
		fireEvent.change(screen.getAllByPlaceholderText('name')[index], {
			target: { value: name },
		});
		fireEvent.change(screen.getAllByPlaceholderText('url')[index], {
			target: { value: 'https://hunt.test/new' },
		});
	}

	function parentRound() {
		return screen.getByRole('combobox', { name: 'Parent round' });
	}

	it('remembers Show solved puzzles across visits and keeps round actions when every puzzle is hidden', async ({
		onTestFinished,
	}) => {
		onTestFinished(() =>
			localStorage.removeItem('belle.hunt.showSolvedPuzzles')
		);
		const service = backend();
		service.commit({
			commandId: id(91),
			command: {
				type: 'set-property',
				nodeId: puzzleId,
				property: 'answer',
				value: 'BEES',
			},
		});
		const { unmount } = showSite(store);
		const toggle = { name: 'Show solved puzzles' };
		expect(await screen.findByRole('checkbox', toggle)).toBeChecked();
		expect(screen.getByRole('link', { name: 'Puzzle' })).toBeVisible();
		fireEvent.click(screen.getByRole('checkbox', toggle));
		expect(screen.queryByRole('link', { name: 'Puzzle' })).toBeNull();
		expect(
			screen.getByRole('button', { name: 'Actions for Root' })
		).toBeVisible();
		unmount();
		showSite(store);
		expect(await screen.findByRole('checkbox', toggle)).not.toBeChecked();
		expect(screen.queryByRole('link', { name: 'Puzzle' })).toBeNull();
		fireEvent.click(screen.getByRole('checkbox', toggle));
		expect(screen.getByRole('link', { name: 'Puzzle' })).toBeVisible();
		expect(service.commands).toHaveLength(0);
	});

	it('keeps search visible and puts secondary controls in Hunt options on narrow screens', async () => {
		const media = window.matchMedia('(max-width: 48rem)');
		vi.spyOn(window, 'matchMedia').mockReturnValue({
			...media,
			matches: true,
		});
		const service = await start();
		const options = screen.getByRole('button', { name: 'Hunt options' });
		const search = screen.getByRole('searchbox', {
			name: 'Search puzzles',
		});
		const add = () =>
			screen.queryByRole('button', { name: 'Add top-level round' });
		expect(search).toBeVisible();
		expect(screen.getByText('Root')).toBeVisible();
		expect(options).toHaveAttribute('aria-expanded', 'false');
		expect(
			screen.queryByRole('navigation', { name: 'Hunt resources' })
		).toBeNull();
		expect(screen.queryByRole('group', { name: 'Puzzle view' })).toBeNull();
		const solvedCheckbox = () =>
			screen.queryByRole('checkbox', { name: 'Show solved puzzles' });
		expect(solvedCheckbox()).toBeNull();
		expect(add()).toBeNull();

		fireEvent.change(search, { target: { value: 'Puzzle' } });
		fireEvent.click(options);
		expect(solvedCheckbox()).toBeChecked();
		expect(
			screen.getByRole('link', { name: 'Discord Server' })
		).toBeVisible();
		expect(
			screen.getByRole('link', { name: 'Google Drive Puzzle Folder' })
		).toBeVisible();
		fireEvent.click(add());
		expect(screen.getByRole('dialog')).toHaveTextContent('Top level');
		fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(add()).toHaveFocus();
		fireEvent.keyDown(add(), { key: 'Escape' });
		expect(options).toHaveFocus();
		expect(add()).toBeNull();

		fireEvent.click(options);
		fireEvent.click(
			screen.getByRole('button', { name: 'Recent status changes' })
		);
		expect(options).toHaveAttribute('aria-expanded', 'false');
		expect(options).toHaveFocus();
		expect(
			screen.getByRole('heading', { name: 'Recent status changes' })
		).toBeVisible();
		expect(search).toHaveValue('Puzzle');
		fireEvent.click(options);
		expect(
			screen.getByRole('button', { name: 'Recent status changes' })
		).toHaveAttribute('aria-pressed', 'true');
		fireEvent.click(screen.getByRole('button', { name: 'Round tree' }));
		expect(screen.getByRole('link', { name: 'Puzzle' })).toBeVisible();
		expect(service.commands).toHaveLength(0);
	});

	it('keeps the Add Puzzle draft when a selection ends on the backdrop', async () => {
		const service = await start();
		manage('Root', 'round', 'Add a puzzle');
		const dialog = screen.getByRole('dialog');
		const name = within(dialog).getByPlaceholderText('name');
		fireEvent.change(name, { target: { value: 'Unsubmitted puzzle' } });
		const overlay = dialog.shadowRoot.querySelector('[part="overlay"]');
		fireEvent.mouseDown(name);
		fireEvent.mouseUp(overlay);
		// The click targets the common ancestor of the dialog control and overlay.
		fireEvent.click(overlay.parentElement, { composed: true });
		expect(name).toBeVisible();
		expect(name).toHaveValue('Unsubmitted puzzle');

		fireEvent.click(overlay, { composed: true });
		expect(dialog).not.toBeInTheDocument();
		expect(service.commands).toHaveLength(0);
	});

	it.each(['empty', 'populated'] as const)(
		'adds top-level rounds in one batch (initial hunt: %s)',
		async (initial) => {
			const service = backend();
			if (initial === 'empty') {
				service.state = {
					...service.state,
					document: { ...service.state.document, nodes: {} },
				};
			}
			const response = deferred<Response>();
			service.onCommand(() => response.promise);
			showSite(store);
			const open = await screen.findByRole('button', {
				name: 'Add top-level round',
			});
			fireEvent.click(open);
			expect(parentRound()).toHaveDisplayValue('Top level');
			fireEvent.keyDown(document, { key: 'Escape' });
			expect(open).toHaveFocus();
			expect(service.commands).toHaveLength(0);

			fireEvent.click(open);
			fireEvent.click(
				screen.getByRole('button', { name: 'Add another row' })
			);
			fillRow(0, 'First new round');
			fillRow(1, 'Second new round');
			fireEvent.click(
				screen.getByRole('button', { name: 'Add 2 rounds' })
			);
			expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
			expect(open).toBeDisabled();
			await waitFor(() => expect(service.commands).toHaveLength(1));
			const [request] = service.commands;
			expect(request.command).toMatchObject({
				type: 'add',
				nodes: [
					{ type: 'round', name: 'First new round' },
					{ type: 'round', name: 'Second new round' },
				],
			});
			if (request.command.type !== 'add') {
				throw new Error('Expected an add command');
			}
			for (const node of request.command.nodes) {
				expect(node.parentId).toBeUndefined();
			}
			await act(async () => response.resolve(service.commit(request)));
			expect(open).toBeEnabled();
			expect(screen.getByText('Second new round')).toBeVisible();
		}
	);

	it('keeps the seed editable, requires an explicit puzzle parent, and checks it against the live hunt', async () => {
		const service = backend();
		service.commit({
			commandId: id(90),
			command: {
				type: 'add',
				nodes: [node(4, 'round', 'Nested', rootId)],
			},
		});
		const model = new PuzzlehuntModel(
			new HttpHuntDocumentClient({
				baseUrl: localEnv.VITE_PUZZLEHUNT_SERVICE_BASE_URL,
				getToken: () => 'first-token',
			}),
			service.state
		);
		function Form({ parentId }: { parentId?: string }) {
			const [rows, updateRows] = React.useState([
				{ key: 'seed', name: 'Seed', url: 'https://hunt.test/seed' },
			]);
			return (
				<AddModal
					puzzlehunt={model}
					rounds={model.view.rounds}
					destination={{ createType: 'puzzle', parentId }}
					rows={rows}
					updateRows={updateRows}
					close={vi.fn()}
					canSubmit
					submitEdit={(edit) => {
						const result = edit();
						return result && result.type === 'error'
							? result.displayMessage
							: undefined;
					}}
				/>
			);
		}
		const { rerender } = render(<Form />);
		const select = parentRound();
		const submit = screen.getByRole('button', { name: 'Add puzzle' });
		expect(select).toBeRequired();
		expect(select).toHaveDisplayValue('Select a parent round');
		expect(
			within(select).queryByRole('option', { name: 'Top level' })
		).toBeNull();
		expect(submit).toBeDisabled();
		expect(
			screen.getByRole('textbox', { name: 'puzzle 1 name' })
		).toHaveValue('Seed');
		expect(
			screen.getByRole('textbox', { name: 'puzzle 1 URL' })
		).toHaveValue('https://hunt.test/seed');
		fillRow(0, 'Edited');
		fireEvent.change(select, { target: { value: id(4) } });
		rerender(<Form parentId={rootId} />);
		expect(select).toHaveDisplayValue('Root / Nested');
		expect(service.commands).toHaveLength(0);

		// The model advances before React receives the new snapshot.
		service.commit({
			commandId: id(91),
			command: { type: 'delete', nodeId: id(4) },
		});
		await model.refresh();
		fireEvent.click(submit);
		expect(select).toHaveAccessibleDescription(/no longer exists/);
		expect(service.commands).toHaveLength(0);
		rerender(<Form parentId={rootId} />);
		expect(select).toHaveDisplayValue('Unavailable round');
		expect(submit).toBeDisabled();

		fireEvent.change(select, { target: { value: rootId } });
		fireEvent.click(submit);
		await model.flush();
		expect(service.commands.map(({ command }) => command)).toMatchObject([
			{
				type: 'add',
				nodes: [
					{
						type: 'puzzle',
						parentId: rootId,
						name: 'Edited',
						url: 'https://hunt.test/new',
					},
				],
			},
		]);
	});

	it('never falls back to top level when a selected round is deleted', async () => {
		const service = await start(node(4, 'round', 'Nested', rootId));
		manage('Root', 'round', 'Add a round');
		const select = parentRound();
		expect(select).toHaveValue(rootId);
		fireEvent.change(select, { target: { value: id(4) } });
		fillRow(0, 'New round');
		service.commit({
			commandId: id(91),
			command: { type: 'delete', nodeId: id(4) },
		});
		await act(async () => service.notify());
		await waitFor(() =>
			expect(select).toHaveDisplayValue('Unavailable round')
		);
		expect(select).toHaveAttribute('aria-invalid', 'true');
		const submit = screen.getByRole('button', { name: 'Add round' });
		expect(submit).toBeDisabled();
		expect(service.commands).toHaveLength(0);

		fireEvent.change(select, { target: { value: '' } });
		expect(select).toHaveDisplayValue('Top level');
		fireEvent.click(submit);
		await waitFor(() => expect(service.commands).toHaveLength(1));
		const { command } = service.commands[0];
		expect(command).toMatchObject({
			type: 'add',
			nodes: [{ type: 'round', name: 'New round' }],
		});
		if (command.type === 'add') {
			expect(command.nodes[0].parentId).toBeUndefined();
		}
	});

	it('reviews pasted rows in order and submits them to the selected parent as one batch', async () => {
		const service = await start(node(4, 'round', 'Nested', rootId));
		manage('Root', 'round', 'Add a puzzle');
		expect(parentRound()).toHaveValue(rootId);
		fillRow(0, 'Manual');
		fireEvent.click(
			screen.getByRole('button', { name: 'Add another row' })
		);
		const name = screen.getByRole('textbox', { name: 'puzzle 2 name' });
		expect(name).toHaveFocus();
		const paste = (target: HTMLElement, text: string) =>
			fireEvent.paste(target, { clipboardData: { getData: () => text } });
		paste(
			name,
			'Alpha\thttps://hunt.test/a\r\nBeta\thttps://hunt.test/b\r\n'
		);
		expect(name).toHaveValue('Alpha');
		expect(
			screen.getByRole('textbox', { name: 'puzzle 3 URL' })
		).toHaveValue('https://hunt.test/b');
		expect(service.commands).toHaveLength(0);
		paste(name, 'Overwrite\thttps://hunt.test/c');
		expect(
			within(screen.getByRole('dialog')).getByRole('alert')
		).toHaveTextContent('empty row');
		expect(name).toHaveValue('Alpha');
		fireEvent.change(parentRound(), { target: { value: id(4) } });
		fireEvent.click(screen.getByRole('button', { name: 'Add 3 puzzles' }));
		await waitFor(() => expect(service.commands).toHaveLength(1));
		expect(service.commands[0].command).toMatchObject({
			type: 'add',
			nodes: [
				{ name: 'Manual', parentId: id(4) },
				{ name: 'Alpha', url: 'https://hunt.test/a', parentId: id(4) },
				{ name: 'Beta', url: 'https://hunt.test/b', parentId: id(4) },
			],
		});
	});

	it('checks the whole add batch against the live parent and allows exactly 45 direct puzzles', async () => {
		const service = await start(
			...fillers(42, rootId),
			node(4, 'round', 'Nested', rootId),
			node(5, 'puzzle', 'Nested puzzle', id(4))
		);
		manage('Puzzle', 'puzzle', 'Add a sibling puzzle');
		expect(parentRound()).toHaveValue(rootId);
		fireEvent.click(
			screen.getByRole('button', { name: 'Add another row' })
		);
		fillRow(0, 'First');
		fillRow(1, 'Second');
		// 43 direct puzzles at open, 44 at submit.
		service.commit({
			commandId: id(91),
			command: {
				type: 'add',
				nodes: [node(6, 'puzzle', 'Remote', rootId)],
			},
		});
		await act(async () => service.notify());
		await screen.findByText('Remote');
		fireEvent.click(screen.getByRole('button', { name: 'Add 2 puzzles' }));
		const alert = within(screen.getByRole('dialog')).getByRole('alert');
		expect(alert.tagName).toBe('P');
		expect(alert).toHaveTextContent('45');
		expect(alert).toHaveClass('site-feedback-error');
		for (const field of screen.getAllByRole('textbox')) {
			expect(field).not.toHaveAttribute('aria-invalid', 'true');
		}
		expect(service.commands).toHaveLength(0);
		fireEvent.click(
			screen.getByRole('button', { name: 'Remove puzzle 2' })
		);
		expect(
			screen.getByRole('textbox', { name: 'puzzle 1 name' })
		).toHaveFocus();
		fireEvent.click(screen.getByRole('button', { name: 'Add puzzle' }));
		await waitFor(() => expect(service.commands).toHaveLength(1));
		expect(service.commands[0].command).toMatchObject({
			type: 'add',
			nodes: [{ type: 'puzzle', name: 'First', parentId: rootId }],
		});
	});

	it('moves a puzzle by path and id, rejecting a live count of 45 but accepting 44', async () => {
		const target = id(6);
		const service = await start(
			node(4, 'round', 'Twin', rootId),
			node(5, 'round', 'Other'),
			node(6, 'round', 'Twin', id(5)),
			...fillers(44, target)
		);
		manage('Puzzle', 'puzzle', 'Change parent');
		const dialog = within(
			screen.getByRole('dialog', { name: 'Change parent' })
		);
		expect(dialog.queryByRole('option', { name: 'Root' })).toBeNull();
		expect(dialog.queryByRole('option', { name: 'Top level' })).toBeNull();
		expect(dialog.getByRole('option', { name: 'Root / Twin' })).toHaveValue(
			id(4)
		);
		expect(
			dialog.getByRole('option', { name: 'Other / Twin' })
		).toHaveValue(target);
		chooseParent(target);
		service.commit({
			commandId: id(91),
			command: {
				type: 'add',
				nodes: [node(7, 'puzzle', 'Remote', target)],
			},
		});
		await act(async () => service.notify());
		await screen.findByText('Remote');
		const move = dialog.getByRole('button', { name: 'Move' });
		fireEvent.click(move);
		expect(dialog.getByRole('alert')).toHaveTextContent('45');
		expect(dialog.getByRole('alert').tagName).toBe('P');
		expect(service.commands).toHaveLength(0);
		service.commit({
			commandId: id(92),
			command: { type: 'delete', nodeId: id(7) },
		});
		await act(async () => service.notify());
		await waitFor(() => expect(screen.queryByText('Remote')).toBeNull());
		fireEvent.click(move);
		expect(screen.queryByRole('dialog')).toBeNull();
		await waitFor(() => expect(service.commands).toHaveLength(1));
		expect(service.commands[0].command).toEqual({
			type: 'move',
			nodeId: puzzleId,
			parentId: target,
		});
	});

	it('invalidates a selected round that becomes a descendant and offers Top level only to nested rounds', async () => {
		const service = await start(
			node(4, 'round', 'Branch', rootId),
			node(5, 'round', 'Leaf', id(4)),
			node(6, 'round', 'Other')
		);
		manage('Branch', 'round', 'Change parent');
		const select = screen.getByRole('combobox', {
			name: 'Destination round',
		});
		expect(
			within(select)
				.getAllByRole('option')
				.map((o) => o.textContent)
		).toEqual(['Select a destination', 'Top level', 'Other']);
		const topLevel = within(select).getByRole<HTMLOptionElement>('option', {
			name: 'Top level',
		}).value;
		chooseParent(id(6));
		service.commit({
			commandId: id(91),
			command: { type: 'move', nodeId: id(6), parentId: id(5) },
		});
		await act(async () => service.notify());
		await waitFor(() =>
			expect(
				within(select).queryByRole('option', { name: 'Other' })
			).toBeNull()
		);
		expect(select).toHaveValue('');
		expect(screen.getByRole('alert')).toHaveTextContent(
			'no longer available'
		);
		expect(select).toHaveAttribute('aria-invalid', 'true');
		expect(select).toHaveAccessibleDescription(/Choose another round/);
		const move = screen.getByRole('button', { name: 'Move' });
		expect(move).toBeDisabled();
		expect(service.commands).toHaveLength(0);
		chooseParent(topLevel);
		expect(select).not.toHaveAttribute('aria-describedby');
		fireEvent.click(move);
		await waitFor(() => expect(service.commands).toHaveLength(1));
		expect(service.commands[0].command).toEqual({
			type: 'move',
			nodeId: id(4),
		});
		await waitFor(() =>
			expect(screen.queryByText('Saving changes...')).toBeNull()
		);
		manage('Branch', 'round', 'Change parent');
		expect(screen.queryByRole('option', { name: 'Top level' })).toBeNull();
	});

	it('allows both adding and moving a round into a round with 45 direct puzzles', async () => {
		const service = await start(
			node(4, 'round', 'Other'),
			...fillers(44, rootId)
		);
		manage('Root', 'round', 'Add a round');
		fillRow(0, 'New round');
		fireEvent.click(screen.getByRole('button', { name: 'Add round' }));
		await waitFor(() => expect(service.commands).toHaveLength(1));
		expect(service.commands[0].command).toMatchObject({
			type: 'add',
			nodes: [{ type: 'round', name: 'New round', parentId: rootId }],
		});
		await waitFor(() =>
			expect(screen.queryByText('Saving changes...')).toBeNull()
		);
		manage('Other', 'round', 'Change parent');
		chooseParent(rootId);
		fireEvent.click(screen.getByRole('button', { name: 'Move' }));
		await waitFor(() => expect(service.commands).toHaveLength(2));
		expect(service.commands[1].command).toEqual({
			type: 'move',
			nodeId: id(4),
			parentId: rootId,
		});
	});
});

describe('Live website and settlement', () => {
	it('keeps the active filter as live changes arrive, without stealing focus from an editor', async () => {
		const service = backend();
		showSite(store);
		const filter = await screen.findByRole('searchbox');
		fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
		expect(filter).toHaveFocus();
		fireEvent.change(filter, { target: { value: 'cipher' } });
		expect(screen.queryByText('Puzzle')).not.toBeInTheDocument();

		await act(async () => {
			service.commit({
				commandId: id(10),
				command: {
					type: 'set-property',
					nodeId: puzzleId,
					property: 'name',
					value: 'Hidden Cipher',
				},
			});
			service.notify();
		});
		const match = await screen.findByText('Hidden Cipher');
		expect(screen.getByText('Root')).toBeInTheDocument();
		fireEvent.contextMenu(match.closest('.hunt-tree-row'));
		expect(screen.queryByText(/Ctrl K|\u2318 K/)).not.toBeInTheDocument();
		expect(filter).not.toHaveAttribute('aria-keyshortcuts');
		expect(fireEvent.keyDown(document, { key: 'k', ctrlKey: true })).toBe(
			true
		);
		fireEvent.click(
			screen.getByRole('menuitem', { name: 'Manage puzzle…' })
		);
		fireEvent.click(screen.getByRole('menuitem', { name: 'Change name' }));
		const editor = screen.getByPlaceholderText('new puzzle name');
		editor.focus();
		fireEvent.keyDown(editor, { key: 'k', ctrlKey: true });
		expect(editor).toHaveFocus();
		fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
		fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
		expect(filter).toHaveFocus();
		expect(filter).toHaveValue('cipher');
		expect(filter).toHaveAttribute(
			'aria-activedescendant',
			`puzzle-obj-${puzzleId}`
		);
		fireEvent.keyDown(filter, { key: 'Enter' });
		expect(
			await screen.findByRole('button', { name: 'Switch puzzle' })
		).toBeVisible();
		expect(service.streams()).toHaveLength(1);
	});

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
		openPage(store, `/hunt/${guildId}/puzzle/${puzzleId}`);
		expect(await screen.findByTitle('Puzzle spreadsheet')).toHaveAttribute(
			'src',
			'https://docs.google.com/spreadsheets/d/team-sheet/edit'
		);
		expect(document.title).toBe('Puzzle | Belle Puzzles');
		await act(async () => {
			service.commit({
				commandId: id(11),
				command: {
					type: 'set-property',
					nodeId: puzzleId,
					property: 'name',
					value: 'Hidden Cipher',
				},
			});
			service.notify();
		});
		await waitFor(() =>
			expect(document.title).toBe('Hidden Cipher | Belle Puzzles')
		);
		fireEvent.click(screen.getByLabelText('Belle workspace controls'));
		expect(
			screen.getByRole('link', { name: 'Back to hunt' })
		).toHaveAttribute('href', `/hunt/${guildId}`);
	});

	it('shares one authenticated stream across the hunt and puzzle workspace and renders a remote solve', async () => {
		const service = backend();
		openPage(store, `/hunt/${guildId}`);
		const link = await screen.findByRole('link', { name: 'Puzzle' });
		expect(document.title).toBe('HTTP Hunt | Belle Puzzles');
		const { streams } = service;
		await waitFor(() => expect(streams()).toHaveLength(1));
		const { headers, signal } = streams()[0][1];
		expect(new Headers(headers).get('authorization')).toBe(
			'Bearer first-token'
		);
		const calls = service.fetch.mock.calls.length;
		fireEvent.click(link);
		expect(
			await screen.findByRole('link', { name: 'Puzzle' })
		).toHaveAttribute('href', 'https://hunt.test/puzzle');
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
		await screen.findByText('Answer: BINGO');
		fireEvent.click(screen.getByRole('link', { name: 'Back to hunt' }));
		await screen.findByText('Answer: BINGO');
		expect(document.title).toBe('HTTP Hunt | Belle Puzzles');
		expect(
			screen.queryByRole('button', { name: /refresh/i })
		).not.toBeInTheDocument();
		expect(streams()).toHaveLength(1);
		expect(signal.aborted).toBe(false);
		fireEvent.click(
			screen.getByRole('link', { name: 'Home', hidden: true })
		);
		await screen.findByText('Install on Discord');
		expect(document.title).toBe('Belle Puzzles');
		expect(signal.aborted).toBe(true);
	});

	it('switches directly between puzzles using the searchable tree and the same live session', async () => {
		const service = backend();
		const next = id(15);
		const { document: doc } = service.state;
		service.state = {
			...service.state,
			document: {
				...doc,
				nodes: {
					...doc.nodes,
					[next]: {
						id: next,
						parentId: rootId,
						type: 'puzzle',
						name: 'Hidden Cipher',
						url: 'https://hunt.test/cipher',
						position: 1,
						sheetId: 'cipher-sheet',
					},
				},
			},
		};
		openPage(store, `/hunt/${guildId}/puzzle/${puzzleId}`);
		const trigger = await screen.findByRole('button', {
			name: 'Switch puzzle',
		});
		await waitFor(() => expect(service.streams()).toHaveLength(1));
		const reads = service.fetch.mock.calls.length;
		const dialog = mockSwitcherDialog();
		fireEvent.click(trigger);
		expect(
			screen.getByRole('dialog', { name: 'Switch puzzle' })
		).toBeVisible();
		expect(screen.getByRole('searchbox')).toHaveFocus();
		expect(
			within(dialog).getByRole('link', { name: 'Puzzle' })
		).toHaveAttribute('aria-current', 'page');
		expect(
			screen.queryByRole('button', { name: 'Actions for Puzzle' })
		).toBeNull();
		fireEvent.click(screen.getByRole('button', { name: 'Close' }));
		expect(trigger).toHaveFocus();
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(fireEvent.keyDown(document, { key: 'k', ctrlKey: true })).toBe(
			false
		);
		const search = screen.getByRole('searchbox');
		fireEvent.change(search, { target: { value: 'root' } });
		expect(search).toHaveAttribute(
			'aria-activedescendant',
			`puzzle-obj-${puzzleId}`
		);
		fireEvent.keyDown(search, { key: 'ArrowDown' });
		expect(search).toHaveFocus();
		expect(search).toHaveAttribute(
			'aria-activedescendant',
			`puzzle-obj-${next}`
		);
		expect(
			fireEvent.keyDown(search, { key: 'Enter', isComposing: true })
		).toBe(true);
		expect(screen.getByRole('dialog')).toBeVisible();
		fireEvent.keyDown(search, { key: 'Enter' });
		expect(
			await screen.findByTitle('Hidden Cipher spreadsheet')
		).toHaveAttribute(
			'src',
			'https://docs.google.com/spreadsheets/d/cipher-sheet/edit'
		);
		expect(document.title).toBe('Hidden Cipher | Belle Puzzles');
		expect(screen.queryByRole('dialog')).toBeNull();
		// The host shortcut must still work with the new sheet's toolbar collapsed.
		const handle = screen.getByLabelText('Belle workspace controls');
		expect(handle.closest('details').open).toBe(false);
		const nextDialog = mockSwitcherDialog();
		fireEvent.keyDown(document, { key: 'k', metaKey: true });
		expect(
			screen.getByRole('dialog', { name: 'Switch puzzle' })
		).toBeVisible();
		expect(screen.getByRole('searchbox')).toHaveFocus();
		expect(handle.closest('details').open).toBe(true);
		expect(service.fetch).toHaveBeenCalledTimes(reads);
		expect(service.streams()[0][1].signal.aborted).toBe(false);

		const user = userEvent.setup();
		await user.pointer([
			{ keys: '[MouseLeft>]', target: screen.getByRole('searchbox') },
			{ keys: '[/MouseLeft]', target: nextDialog },
		]);
		expect(nextDialog.open).toBe(true);
		await user.click(nextDialog);
		expect(nextDialog.open).toBe(false);
	});

	// jsdom doesn't implement the native dialog's top layer or close event.
	function mockSwitcherDialog() {
		const dialog = document.querySelector('dialog');
		dialog.showModal = () => {
			dialog.open = true;
		};
		dialog.close = () => {
			dialog.open = false;
			fireEvent(dialog, new Event('close'));
		};
		return dialog;
	}

	it('shares Show solved puzzles between the hunt overview and workspace search', async ({
		onTestFinished,
	}) => {
		onTestFinished(() =>
			localStorage.removeItem('belle.hunt.showSolvedPuzzles')
		);
		const service = backend();
		service.commit({
			commandId: id(10),
			command: {
				type: 'set-property',
				nodeId: puzzleId,
				property: 'answer',
				value: 'BEES',
			},
		});
		const { router } = showSite(store);
		const toggle = { name: 'Show solved puzzles' };
		fireEvent.click(await screen.findByRole('checkbox', toggle));
		// A solved workspace can still be opened directly.
		await act(() => router.navigate(`/hunt/${guildId}/puzzle/${puzzleId}`));
		const trigger = await screen.findByRole('button', {
			name: 'Switch puzzle',
		});
		const menu = within(mockSwitcherDialog());
		fireEvent.click(trigger);
		const checkbox = menu.getByRole('checkbox', toggle);
		const search = menu.getByRole('searchbox');
		expect(checkbox).not.toBeChecked();
		expect(search).toHaveFocus();
		fireEvent.change(search, { target: { value: 'Puzzle' } });
		expect(menu.queryByRole('link', { name: 'Puzzle' })).toBeNull();
		expect(search).not.toHaveAttribute('aria-activedescendant');

		fireEvent.click(checkbox);
		expect(search).toHaveValue('Puzzle');
		expect(menu.getByRole('link', { name: 'Puzzle' })).toHaveAttribute(
			'aria-current',
			'page'
		);
		fireEvent.click(menu.getByRole('button', { name: 'Close' }));
		fireEvent.click(screen.getByRole('link', { name: 'Back to hunt' }));
		expect(await screen.findByRole('checkbox', toggle)).toBeChecked();
		expect(screen.getByRole('link', { name: 'Puzzle' })).toBeVisible();
		expect(service.commands).toHaveLength(0);
	});

	it('opens from a recent metadata response without fetching metadata again', async () => {
		const service = backend();
		const cached = store.dispatch(
			belleBotApi.endpoints.getPuzzlehuntContext.initiate({
				userId: firstUserId,
				guildId,
			})
		);
		await cached.unwrap();
		cached.unsubscribe();
		service.metadata.mockClear();
		showSite(store);
		await screen.findByText('HTTP Hunt');
		expect(service.metadata).not.toHaveBeenCalled();
		expect(
			screen.queryByText('Discord channel (pending)')
		).not.toBeInTheDocument();
		fireEvent.click(
			screen.getByRole('button', { name: 'Actions for Puzzle' })
		);
		expect(
			screen.getByText('Discord channel (pending)')
		).toBeInTheDocument();
		expect(screen.getByText('Google sheet (pending)')).toBeInTheDocument();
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
		fireEvent.click(
			screen.getByRole('button', { name: 'Actions for Puzzle' })
		);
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
		expect(screen.getByText('Google sheet (pending)')).toBeInTheDocument();
		await act(async () => service.notify());
		expect(await screen.findByText('Google sheet')).toHaveProperty(
			'href',
			'https://docs.google.com/spreadsheets/d/new-sheet'
		);
	});

	it('polls for the active hunt and replaces the old model and stream when it changes', async () => {
		vi.useFakeTimers();
		const service = backend();
		showSite(store);
		await act(async () => vi.advanceTimersByTimeAsync(0));
		expect(screen.getByText('Puzzle')).toBeInTheDocument();
		expect(service.streams()).toHaveLength(1);
		const firstStream = service.streams()[0][1].signal;
		const poll = deferred<Response>();
		service.metadata.mockImplementationOnce(() => poll.promise);
		const heartbeat = setInterval(() => service.notify(), 15000);
		await act(async () => vi.advanceTimersByTimeAsync(5 * 60 * 1000));
		clearInterval(heartbeat);
		expect(service.metadata).toHaveBeenCalledTimes(2);
		expect(firstStream.aborted).toBe(false);

		const next = { ...postgres, huntId: id(9), name: 'Next hunt' };
		service.state = {
			...service.state,
			huntId: next.huntId,
			document: { ...service.state.document, nodes: {} },
		};
		const pending = deferred<Response>();
		service.onRead(() => pending.promise);
		await act(async () => poll.resolve(json(next)));
		expect(screen.queryByText('Puzzle')).not.toBeInTheDocument();
		expect(firstStream.aborted).toBe(true);
		await act(async () => pending.resolve(json(service.state)));
		expect(screen.getByText('Next hunt')).toBeInTheDocument();
		expect(screen.getByText('No puzzles yet!')).toBeInTheDocument();
		expect(service.streams()[1][0]).toBe(
			`${localEnv.VITE_PUZZLEHUNT_SERVICE_BASE_URL}/guilds/${guildId}/hunts/${next.huntId}/changes`
		);
	});

	it.each(['tree', 'recent'])(
		'edits the chosen puzzle in the %s view',
		async (view) => {
			const service = backend();
			service.commit({
				commandId: id(10),
				command: {
					type: 'set-property',
					nodeId: puzzleId,
					property: 'status',
					value: 'Working',
				},
			});
			showSite(store);
			await screen.findByText('HTTP Hunt');
			if (view === 'recent') {
				fireEvent.click(
					screen.getByRole('button', {
						name: 'Recent status changes',
					})
				);
			}
			const title = screen.getByRole('link', { name: 'Puzzle' });
			fireEvent.click(screen.getByText(/Status: "Working"/));
			expect(screen.getByText('Solve "Puzzle"')).toBeVisible();
			fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
			expect(fireEvent.contextMenu(title)).toBe(false);
			expect(screen.queryByText('Back')).not.toBeInTheDocument();
			expect(
				screen.getByRole('menuitem', { name: 'Solve' })
			).toBeVisible();
			expect(
				screen.queryByRole('menuitem', { name: 'Change name' })
			).not.toBeInTheDocument();
			fireEvent.click(
				screen.getByRole('menuitem', { name: 'Manage puzzle…' })
			);
			expect(
				screen.getByRole('menuitem', { name: 'Back' })
			).toBeVisible();
			expect(screen.getByText('Add...')).toBeVisible();
			expect(
				screen.queryByRole('menuitem', { name: 'Add a round' })
			).not.toBeInTheDocument();
			fireEvent.click(
				screen.getByRole('menuitem', { name: 'Change name' })
			);
			expect(
				screen.getByText('Enter a new name for "Puzzle"')
			).toBeInTheDocument();
			fireEvent.keyDown(document, { key: 'Escape' });
			expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
			expect(service.commands).toHaveLength(0);
		}
	);

	it('opens Solve from the blank solution area without adding a control or navigating', async () => {
		const service = backend();
		showSite(store);
		const actions = await screen.findByRole('button', {
			name: 'Actions for Puzzle',
		});
		const row = within(actions.closest<HTMLElement>('.hunt-tree-row'));
		const solution = row.getByTitle('Solve puzzle');
		expect(solution).toBeEmptyDOMElement();
		expect(row.getAllByRole('button')).toEqual([actions]);
		fireEvent.click(solution);
		expect(screen.getByText('Solve "Puzzle"')).toBeVisible();
		fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(actions).toHaveFocus();
		expect(service.commands).toHaveLength(0);

		fireEvent.click(solution);
		fireEvent.change(screen.getByPlaceholderText('Answer'), {
			target: { value: 'BINGO' },
		});
		fireEvent.click(screen.getByRole('button', { name: 'Solve puzzle' }));
		await waitFor(() =>
			expect(row.getByTitle('Solve puzzle')).toHaveTextContent(
				'Answer: BINGO'
			)
		);
		fireEvent.click(row.getByText('Answer: BINGO'));
		expect(screen.getByText('Solve "Puzzle"')).toBeVisible();
		expect(service.commands).toHaveLength(1);
	});

	it('solves from the workspace actions menu without leaving or replacing the sheet', async () => {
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
		const response = deferred<Response>();
		service.onCommand(() => response.promise);
		openPage(store, `/hunt/${guildId}/puzzle/${puzzleId}`);
		const frame = await screen.findByTitle('Puzzle spreadsheet');
		fireEvent.click(screen.getByLabelText('Belle workspace controls'));
		const more = screen.getByRole('button', { name: 'Puzzle actions' });
		const openSolve = () => {
			fireEvent.click(more);
			fireEvent.click(screen.getByRole('menuitem', { name: 'Solve' }));
		};
		openSolve();
		expect(screen.getByText('Solve "Puzzle"')).toBeVisible();
		expect(
			fireEvent.keyDown(screen.getByPlaceholderText('Answer'), {
				key: 'k',
				ctrlKey: true,
			})
		).toBe(true);
		fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(more).toHaveFocus();
		expect(service.commands).toHaveLength(0);

		openSolve();
		fireEvent.change(screen.getByPlaceholderText('Answer'), {
			target: { value: 'BINGO' },
		});
		fireEvent.click(screen.getByRole('button', { name: 'Solve puzzle' }));
		expect(more).toHaveFocus();
		expect(screen.getByText('Saving changes...')).toBeVisible();
		fireEvent.focus(frame);
		expect(more).not.toBeVisible();
		expect(screen.getByText('Saving changes...')).toBeVisible();
		fireEvent.click(screen.getByLabelText('Belle workspace controls'));
		fireEvent.click(more);
		expect(screen.getByRole('menuitem', { name: 'Solve' })).toHaveAttribute(
			'aria-disabled',
			'true'
		);
		await waitFor(() => expect(service.commands).toHaveLength(1));
		expect(service.commands[0].command).toEqual({
			type: 'set-property',
			nodeId: puzzleId,
			property: 'answer',
			value: 'BINGO',
		});
		await act(async () => {
			response.resolve(service.commit(service.commands[0]));
		});
		expect(screen.getByText('Answer: BINGO')).toBeVisible();
		expect(screen.getByTitle('Puzzle spreadsheet')).toBe(frame);
		expect(service.streams()).toHaveLength(1);
	});

	it('offers Solve below the puzzle destinations, and a separate management page with Back', async () => {
		const service = backend();
		showSite(store);
		const trigger = await screen.findByRole('button', {
			name: 'Actions for Puzzle',
		});
		fireEvent.click(trigger);
		const original = screen.getByRole('menuitem', { name: 'Puzzle page' });
		expect(screen.getByText('Open...')).toBeVisible();
		expect(original).toHaveAttribute('href', 'https://hunt.test/puzzle');
		expect(original).toHaveFocus();
		expect(
			screen.getAllByRole('menuitem').map((item) => item.textContent)
		).toEqual([
			'Puzzle page',
			'Google sheet (pending)',
			'Discord channel (pending)',
			'Solve',
			'Manage puzzle…',
		]);
		expect(
			screen.getByRole('separator', { name: 'Actions' })
				.nextElementSibling
		).toBe(screen.getByText('Solve'));
		fireEvent.click(screen.getByText('Manage puzzle…'));
		expect(
			screen.getByRole('separator', { name: 'Add...' }).nextElementSibling
		).toBe(screen.getByText('Sibling puzzle'));
		expect(
			screen.getByRole('separator', { name: 'Change...' })
				.nextElementSibling
		).toBe(screen.getByText('Name'));
		expect(
			screen.getAllByRole('menuitem').map((item) => item.textContent)
		).toEqual([
			'Back',
			'Sibling puzzle',
			'Name',
			'Parent',
			'URL',
			'Sheet ID',
			'Solve',
			'Delete this puzzle',
		]);
		fireEvent.click(screen.getByText('Back'));
		expect(
			screen.queryByRole('menuitem', { name: 'Change name' })
		).not.toBeInTheDocument();
		fireEvent.click(screen.getByText('Solve'));
		expect(screen.getByText('Solve "Puzzle"')).toBeInTheDocument();
		fireEvent.change(screen.getByPlaceholderText('Answer'), {
			target: { value: 'BINGO' },
		});
		fireEvent.click(screen.getByText('Solve puzzle'));
		await screen.findByText('Answer: BINGO');
		expect(service.commands).toHaveLength(1);
		expect(trigger).toHaveFocus();

		const roundActions = screen.getByRole('button', {
			name: 'Actions for Root',
		});
		for (const open of [
			() => fireEvent.click(roundActions),
			() => fireEvent.contextMenu(roundActions.closest('.hunt-tree-row')),
		]) {
			open();
			expect(
				screen.getByRole('menuitem', { name: 'Round page' })
			).toHaveFocus();
			expect(screen.queryByText('Solve')).not.toBeInTheDocument();
			expect(
				screen.queryByRole('menuitem', { name: 'Change name' })
			).not.toBeInTheDocument();
			fireEvent.click(
				screen.getByRole('menuitem', { name: 'Manage round…' })
			);
			expect(
				screen.getByRole('menuitem', { name: 'Add a puzzle' })
			).toHaveTextContent('Puzzle');
			expect(
				screen.getByRole('menuitem', { name: 'Add a round' })
			).toHaveTextContent('Round');
			expect(
				screen.getByRole('menuitem', { name: 'Change name' })
			).toBeVisible();
			fireEvent.click(screen.getByRole('menuitem', { name: 'Back' }));
			expect(
				screen.getByRole('menuitem', { name: 'Round page' })
			).toHaveFocus();
			fireEvent.keyUp(document, { key: 'Escape' });
		}
	});

	it.each([
		[
			'Change URL',
			'new puzzle URL',
			'not a URL',
			'Change URL',
			'Enter a full URL',
			'https://hunt.test/fixed',
		],
		['Solve', 'Answer', '', 'Solve puzzle', 'Enter an answer', 'BINGO'],
	])(
		'associates %s validation with the field until corrected',
		async (menu, name, invalid, confirm, message, valid) => {
			const service = backend();
			showSite(store);
			await screen.findByText('HTTP Hunt');
			edit(menu);
			const field = screen.getByRole('textbox', { name });
			const submit = screen.getByRole('button', { name: confirm });
			fireEvent.change(field, { target: { value: invalid } });
			fireEvent.click(submit);
			const alert = screen.getByRole('alert');
			expect(alert).toHaveClass('site-feedback-error');
			expect(alert).toHaveTextContent(message);
			expect(field).toHaveAttribute('aria-invalid', 'true');
			expect(field).toHaveAccessibleDescription(alert.textContent);
			expect(service.commands).toHaveLength(0);
			fireEvent.change(field, { target: { value: valid } });
			expect(screen.queryByRole('alert')).not.toBeInTheDocument();
			expect(field).not.toHaveAttribute('aria-invalid');
			expect(field).not.toHaveAttribute('aria-describedby');
			fireEvent.click(submit);
			await waitFor(() => expect(service.commands).toHaveLength(1));
		}
	);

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
			if (submit === 'Add puzzle') {
				fireEvent.change(screen.getByPlaceholderText('url'), {
					target: { value: 'https://new.test' },
				});
			}
			const button = screen.getByRole('button', { name: submit });
			fireEvent.click(button);
			fireEvent.click(button);
			expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
			expect(screen.getByRole('status')).toHaveTextContent(
				'Saving changes...'
			);
			expect(screen.getByRole('status')).not.toHaveClass(
				'site-feedback-error'
			);
			expect(screen.queryByRole('alert')).not.toBeInTheDocument();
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
		expect(screen.getByRole('alert')).toHaveClass('site-feedback-error');
		expect(
			screen.getByRole('button', { name: 'Retry save' })
		).toHaveAccessibleDescription(/Keep this hunt open/);
		expect(screen.queryByText('Logged out page')).not.toBeInTheDocument();
		const online = vi
			.spyOn(navigator, 'onLine', 'get')
			.mockReturnValue(false);
		fireEvent(window, new Event('offline'));
		expect(screen.getByText(/^You are offline\./)).toBeVisible();
		fireEvent.click(
			screen.getByRole('button', { name: 'Dismiss notification' })
		);
		expect(screen.queryByText(/^You are offline\./)).toBeNull();
		expect(
			screen.getByRole('button', { name: 'Retry save' })
		).toBeVisible();
		online.mockReturnValue(true);
		fireEvent(window, new Event('online'));
		await waitFor(() => expect(service.streams()).toHaveLength(2));
		await act(async () => service.notify());
		expect(
			screen.getByRole('button', { name: 'Retry save' })
		).toBeVisible();
		expect(screen.getByText('Once')).toBeVisible();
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
		const alert = await screen.findByRole('alert');
		expect(alert).toHaveClass('site-feedback-error');
		expect(alert).toHaveTextContent(
			"Your change wasn't saved: Rejected by server"
		);
		expect(alert).toHaveTextContent('Review the hunt before submitting');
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
		const alert = screen.getByRole('alert');
		const url = screen.getByRole('textbox', { name: 'puzzle 1 URL' });
		expect(alert).toHaveTextContent(
			'Enter a name and a URL for every row.'
		);
		expect(url).toHaveAttribute('aria-invalid', 'true');
		expect(url).toHaveAccessibleDescription(alert.textContent);
		expect(
			screen.getByRole('textbox', { name: 'puzzle 1 name' })
		).not.toHaveAttribute('aria-describedby');
		expect(service.commands).toHaveLength(0);
		fireEvent.change(url, {
			target: { value: 'https://new.test' },
		});
		expect(url).not.toHaveAttribute('aria-invalid');
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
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
		expect(
			await screen.findByText(
				/Your change wasn't saved: Cannot add puzzle/
			)
		).toHaveAttribute('role', 'alert');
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
		expect(
			screen.queryByRole('status', { name: 'Loading puzzlehunt' })
		).not.toBeInTheDocument();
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

	it('does not send credentials after logout while an HTTP load is pending', async () => {
		const service = backend();
		const pending = deferred<Response>();
		service.onRead(() => pending.promise);
		const view = showSite(store);
		await waitFor(() => expect(service.fetch).toHaveBeenCalledTimes(2));
		view.unmount();
		await store.dispatch(logout());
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
				await act(async () => {
					await store.dispatch(logout());
				});
				expect(await screen.findByRole('alert')).toHaveTextContent(
					/sign in/i
				);
				act(() => setToken(store, 'renewed-token'));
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
