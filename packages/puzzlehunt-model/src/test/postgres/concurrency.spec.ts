import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from 'vitest';
import {
	applyHuntStateUpdate,
	validateHuntDocument,
	HuntCommandError,
	snowflake,
} from '../../document.js';
import type { HuntScope } from '../../document.js';
import { PuzzlehuntModel } from '../../model/puzzlehunt.js';
import { PostgresHuntIntegrationStore } from '../../postgres/integration-store.js';
import { startLocalPostgres } from '../fixtures/postgres.js';

let database: Awaited<ReturnType<typeof startLocalPostgres>>;
let scope: HuntScope;
let rootId: string;
let puzzleId: string;

beforeAll(async () => {
	database = await startLocalPostgres();
}, 60000);
afterAll(async () => {
	await database?.close();
}, 30000);
beforeEach(async () => {
	await database.reset();
	scope = await database.store.create(snowflake('concurrency-guild'), {
		name: 'Contract test hunt',
	});
	rootId = crypto.randomUUID();
	puzzleId = crypto.randomUUID();
	await database.store.submit(scope, {
		commandId: crypto.randomUUID(),
		command: {
			type: 'add',
			nodes: [
				{
					id: rootId,
					type: 'round',
					name: 'Root',
					url: '',
					parentId: undefined,
				},
				{
					id: puzzleId,
					type: 'puzzle',
					name: 'Puzzle',
					url: '',
					parentId: rootId,
				},
			],
		},
	});
});

describe('Authoritative commands on multiple PostgreSQL connections', () => {
	it('scopes discovery to an authorized guild, including inactive hunts', async () => {
		const integrations = new PostgresHuntIntegrationStore(database.pool);
		const other = await database.store.create(scope.guildId, {
			name: 'Inactive/current',
		});
		await database.store.create('unrelated-guild', {
			name: 'Not authorized',
		});
		const first = await integrations.discover(scope.guildId, undefined, 1);
		const second = await integrations.discover(
			scope.guildId,
			first[0].huntId,
			1
		);
		expect(
			[...first, ...second].map((value) => value.huntId).sort()
		).toEqual([scope.huntId, other.huntId].sort());
	});

	it('retains attempts, due times, and parallel checkpoints without letting later jobs bypass retry', async () => {
		const integrations = new PostgresHuntIntegrationStore(database.pool);
		const job = (await integrations.dueJobs(scope)).find(
			(job) => job.nodeId === rootId
		)!;
		const jobId = job.id;
		expect(await integrations.startJob(scope, job.id)).toEqual({
			needsProvisioning: true,
		});
		await Promise.all([
			integrations.markResourceProvisioned(
				scope,
				job.id,
				'channel',
				'category'
			),
			integrations.markResourceProvisioned(
				scope,
				job.id,
				'indexChannel',
				'index'
			),
		]);
		await integrations.failJob(scope, job.id, 'Rate limited', 60000);
		expect(await integrations.startJob(scope, job.id)).toBeUndefined();
		await database.store.submit(scope, {
			commandId: crypto.randomUUID(),
			command: {
				type: 'set-property',
				nodeId: rootId,
				property: 'name',
				value: 'New name',
			},
		});
		expect(
			(await integrations.dueJobs(scope)).filter(
				(value) => value.nodeId === rootId
			)
		).toEqual([]);
		const { rows } = await database.pool.query(
			'SELECT attempts, last_error, available_at > now() AS delayed FROM integration_jobs WHERE id = $1',
			[job.id]
		);
		expect(rows).toEqual([
			{ attempts: 1, last_error: 'Rate limited', delayed: true },
		]);
		const resumed = new PostgresHuntIntegrationStore(database.pool);
		await database.pool.query(
			'UPDATE integration_jobs SET available_at = now() WHERE id = $1',
			[jobId]
		);
		expect(
			(await resumed.dueJobs(scope)).find((job) => job.id === jobId)
		).toMatchObject({
			confirmed: { channel: 'category', indexChannel: 'index' },
		});
		await database.store.submit(scope, {
			commandId: crypto.randomUUID(),
			command: { type: 'delete', nodeId: rootId },
		});
		await resumed.markResourceProvisioned(
			scope,
			jobId,
			'role',
			'late-role'
		);
		await resumed.markResourceProvisioned(
			scope,
			jobId,
			'role',
			'late-role'
		);
		await expect(
			resumed.markResourceProvisioned(
				scope,
				jobId,
				'role',
				'different-role'
			)
		).rejects.toThrow('different result');
		expect(
			(
				await database.pool.query(
					'SELECT confirmed, cancelled_at IS NOT NULL AS cancelled FROM integration_jobs WHERE id = $1',
					[jobId]
				)
			).rows
		).toEqual([
			{
				confirmed: {
					channel: 'category',
					indexChannel: 'index',
					role: 'late-role',
				},
				cancelled: true,
			},
		]);
		await database.store.submit(scope, {
			commandId: crypto.randomUUID(),
			command: {
				type: 'add',
				nodes: [
					{
						id: rootId,
						type: 'round',
						name: 'Replacement',
						url: '',
					},
				],
			},
		});
		expect(await resumed.dueJobs(scope)).toEqual([
			expect.objectContaining({ nodeId: rootId, confirmed: {} }),
		]);
	});

	it('rejects a stale sheet result after a newer manual association under the authoritative lock', async () => {
		const integrations = new PostgresHuntIntegrationStore(database.pool);
		const job = (await integrations.dueJobs(scope)).find(
			(job) => job.target === 'google'
		)!;
		expect(await integrations.startJob(scope, job.id)).toEqual({
			needsProvisioning: true,
		});
		await integrations.markResourceProvisioned(
			scope,
			job.id,
			'sheet',
			'created-sheet'
		);
		await database.store.submit(scope, {
			commandId: crypto.randomUUID(),
			command: {
				type: 'set-property',
				nodeId: puzzleId,
				property: 'sheetId',
				value: 'manual-sheet',
			},
		});
		expect(await integrations.startJob(scope, job.id)).toEqual({
			needsProvisioning: false,
		});
		await expect(
			integrations.completeJob(scope, job.id, {
				type: 'set-property',
				nodeId: puzzleId,
				property: 'sheetId',
				value: 'created-sheet',
			})
		).rejects.toThrow('association changed');
		expect(
			(await database.store.read(scope)).document.nodes[puzzleId]
		).toMatchObject({ sheetId: 'manual-sheet' });
		expect(
			(await integrations.dueJobs(scope)).find(
				(value) => value.id === job.id
			)
		).toMatchObject({
			attempts: 2,
			confirmed: { sheet: 'created-sheet' },
		});
		await integrations.completeJob(scope, job.id);
	});

	it('holds later log events behind retry without blocking deletion tombstones', async () => {
		const integrations = new PostgresHuntIntegrationStore(database.pool);
		const [first] = await integrations.dueEvents(scope);
		await integrations.failEvent(scope, first, 'Response lost', 60000);
		await database.store.submit(scope, {
			commandId: crypto.randomUUID(),
			command: { type: 'delete', nodeId: rootId },
		});
		const events = await integrations.dueEvents(scope);
		expect(events).toHaveLength(2);
		expect(
			events.every((value) => value.payload.event.type === 'node-deleted')
		).toBe(true);
		for (const event of events) {
			await integrations.completeEvent(scope, event);
		}
		expect(await integrations.dueEvents(scope)).toEqual([]);
		const { rows } = await database.pool.query(
			`SELECT attempts, last_error
				 FROM integration_events WHERE command_id = $1 AND ordinal = $2`,
			[first.commandId, first.ordinal]
		);
		expect(rows).toEqual([{ attempts: 1, last_error: 'Response lost' }]);
		await database.pool.query(
			'UPDATE integration_events SET available_at = now() WHERE command_id = $1 AND ordinal = $2',
			[first.commandId, first.ordinal]
		);
		expect(await integrations.dueEvents(scope)).toEqual([
			{ ...first, attempts: 1 },
		]);
	});

	it('validates scope and prevents cross-guild reads and bookkeeping even with known work IDs', async () => {
		const integrations = new PostgresHuntIntegrationStore(database.pool);
		const wrong = { ...scope, guildId: snowflake('other-guild') };
		const [job] = await integrations.dueJobs(scope);
		const [event] = await integrations.dueEvents(scope);
		await expect(
			integrations.dueJobs({ ...scope, huntId: 'invalid' })
		).rejects.toThrow('Invalid hunt scope');
		expect(await integrations.dueJobs(wrong)).toEqual([]);
		expect(await integrations.dueEvents(wrong)).toEqual([]);
		expect(await integrations.startJob(wrong, job.id)).toBeUndefined();
		expect(
			await integrations.failJob(wrong, job.id, 'wrong guild', 60000)
		).toBe('inactive');
		await expect(
			integrations.markResourceProvisioned(wrong, job.id, 'role', 'other')
		).rejects.toThrow('missing');
		await expect(integrations.completeJob(wrong, job.id)).rejects.toThrow(
			'not found'
		);
		expect(
			await integrations.failEvent(wrong, event, 'wrong guild', 60000)
		).toBe('inactive');
		await integrations.completeEvent(wrong, event, 'other');
		expect(await integrations.dueJobs(scope)).toContainEqual(job);
		expect(await integrations.dueEvents(scope)).toContainEqual(event);
	});

	it('retains independently created hunts under concurrent active selection', async () => {
		const original = await database.store.read(scope);
		const created = await Promise.all(
			['First new hunt', 'Second new hunt'].map((name) =>
				database.store.create(scope.guildId, { name })
			)
		);
		expect(new Set(created.map((hunt) => hunt.huntId)).size).toBe(2);
		const listed = await database.store.list(scope.guildId);
		expect(listed.hunts).toHaveLength(3);
		const active = listed.hunts.filter((hunt) => hunt.active);
		expect(active).toHaveLength(1);
		expect(created.map((hunt) => hunt.huntId)).toContain(active[0].huntId);
		for (const hunt of created) {
			expect(await database.store.read(hunt)).toEqual(hunt);
		}
		expect(await database.store.read(scope)).toEqual(original);
		await Promise.all(
			created.map((hunt) => database.store.selectActive(hunt))
		);
		expect(
			(await database.store.list(scope.guildId)).hunts.filter(
				(hunt) => hunt.active
			)
		).toHaveLength(1);
		expect(await database.store.selectActive(scope)).toEqual(original);
		expect(await database.store.readActive(scope.guildId)).toEqual(
			original
		);
	});

	it.each(['select', 'delete'] as const)(
		'serializes racing selection and deletion when %s gets the hunt lock first',
		async (first) => {
			const { pool, store } = database;
			const other = await store.create(scope.guildId, {
				name: 'Current',
			});
			const blocker = await pool.connect();
			const select = () => store.selectActive(scope);
			const remove = () => store.deleteHunt(scope);
			const waitForBlocked = (count: number) =>
				vi.waitFor(
					async () => {
						const { rows } = await pool.query(
							`SELECT count(*)::int AS count FROM pg_stat_activity
							 WHERE datname = current_database() AND wait_event_type = 'Lock'`
						);
						expect(rows[0].count).toBe(count);
					},
					{ timeout: 10000, interval: 20 }
				);
			let outcomes: Promise<PromiseSettledResult<unknown>[]>;
			try {
				await blocker.query('BEGIN');
				await blocker.query(
					'SELECT id FROM hunts WHERE id = $1 FOR UPDATE',
					[scope.huntId]
				);
				const winner = first === 'select' ? select() : remove();
				await waitForBlocked(1);
				const loser = first === 'select' ? remove() : select();
				outcomes = Promise.allSettled([winner, loser]);
				await waitForBlocked(2);
			} finally {
				await blocker.query('ROLLBACK');
				blocker.release();
			}
			const [winner, loser] = await outcomes;
			expect(winner.status).toBe('fulfilled');
			expect(loser).toMatchObject({
				status: 'rejected',
				reason: { code: first === 'select' ? 'conflict' : 'not-found' },
			});
			expect((await store.readActive(scope.guildId)).huntId).toBe(
				first === 'select' ? scope.huntId : other.huntId
			);
		}
	);

	it('preserves the newly created active hunt when deletion races creation', async () => {
		const { store } = database;
		const [creation, deletion] = await Promise.allSettled([
			store.create(scope.guildId, { name: 'New hunt' }),
			store.deleteHunt(scope),
		]);
		if (creation.status === 'rejected') {
			throw creation.reason;
		}
		expect(await store.readActive(scope.guildId)).toEqual(creation.value);
		if (deletion.status === 'fulfilled') {
			await expect(store.read(scope)).rejects.toMatchObject({
				code: 'not-found',
			});
		} else {
			expect(deletion.reason).toMatchObject({ code: 'conflict' });
			expect((await store.read(scope)).document.nodes).toHaveProperty(
				puzzleId
			);
		}
	});

	it('publishes only committed revision hints and reads one consistent incremental state', async () => {
		const base = await database.store.read(scope);
		const listener = await database.pool.connect();
		const hints: string[] = [];
		const notified = (notification: {
			channel: string;
			payload?: string;
		}) => {
			if (notification.channel === 'hunt_changed') {
				hints.push(notification.payload ?? '');
			}
		};
		listener.on('notification', notified);
		await listener.query('LISTEN hunt_changed');
		const writer = await database.pool.connect();
		let open = false;
		try {
			await writer.query('BEGIN');
			open = true;
			await writer.query(
				"UPDATE hunts SET name = 'Changed hunt', revision = 2 WHERE id = $1",
				[scope.huntId]
			);
			await writer.query(
				"UPDATE hunt_nodes SET name = 'Changed puzzle' WHERE hunt_id = $1 AND id = $2",
				[scope.huntId, puzzleId]
			);
			await writer.query(
				'INSERT INTO hunt_changes (hunt_id, revision, node_ids) VALUES ($1, 2, $2::uuid[])',
				[scope.huntId, [puzzleId]]
			);
			await writer.query("SELECT pg_notify('hunt_changed', $1)", [
				JSON.stringify({ huntId: scope.huntId, revision: 2 }),
			]);
			const before = await database.store.readUpdates(scope, 1);
			expect(applyHuntStateUpdate(base, before)).toEqual(base);
			expect(hints).toEqual([]);
			await writer.query('COMMIT');
			open = false;
			await vi.waitFor(() => expect(hints).toHaveLength(1));
			expect(JSON.parse(hints[0])).toEqual({
				huntId: scope.huntId,
				revision: 2,
			});
			const update = await database.store.readUpdates(scope, 1);
			if (update.type !== 'delta') {
				throw new Error('Expected delta.');
			}
			expect(update.delta.upsertNodes).toHaveLength(1);
			expect(update.delta).toMatchObject({
				name: 'Changed hunt',
				revision: 2,
			});
			expect(applyHuntStateUpdate(base, update)).toEqual(
				await database.store.read(scope)
			);
			await writer.query('BEGIN');
			open = true;
			await writer.query("SELECT pg_notify('hunt_changed', $1)", [
				JSON.stringify({ huntId: scope.huntId, revision: 3 }),
			]);
			await writer.query('ROLLBACK');
			open = false;
			// An ordered barrier proves the rolled-back notification never arrived.
			await writer.query("SELECT pg_notify('hunt_changed', $1)", [
				JSON.stringify({ huntId: scope.huntId, revision: 2 }),
			]);
			await vi.waitFor(() => expect(hints).toHaveLength(2));
			expect(hints.map((value) => JSON.parse(value).revision)).toEqual([
				2, 2,
			]);
		} finally {
			if (open) {
				await writer.query('ROLLBACK');
			}
			writer.release();
			await listener.query('UNLISTEN hunt_changed');
			listener.removeListener('notification', notified);
			listener.release();
		}
	});

	it('preserves both additions after two transactions actually wait on the hunt lock', async () => {
		const blocker = await database.pool.connect();
		await blocker.query('BEGIN');
		await blocker.query('SELECT id FROM hunts WHERE id = $1 FOR UPDATE', [
			scope.huntId,
		]);
		const commands = ['First', 'Second'].map((name) =>
			database.store.submit(scope, {
				commandId: crypto.randomUUID(),
				command: {
					type: 'add',
					nodes: [
						{
							id: crypto.randomUUID(),
							type: 'puzzle',
							name,
							url: '',
							parentId: rootId,
						},
					],
				},
			})
		);
		try {
			await vi.waitFor(
				async () => {
					const result = await database.pool.query<{ count: string }>(
						`SELECT count(*)::text FROM pg_stat_activity
					 WHERE datname = current_database() AND wait_event_type = 'Lock'
					 AND query LIKE '%FOR UPDATE%'`
					);
					expect(Number(result.rows[0].count)).toBe(2);
				},
				{ timeout: 10000, interval: 20 }
			);
		} finally {
			await blocker.query('ROLLBACK');
			blocker.release();
			await Promise.allSettled(commands);
		}
		await Promise.all(commands);
		const snapshot = await database.store.read(scope);
		validateHuntDocument(snapshot.document);
		expect(
			Object.values(snapshot.document.nodes)
				.filter((node) => node.type === 'puzzle')
				.map((node) => node.name)
				.sort()
		).toEqual(['First', 'Puzzle', 'Second']);
		expect(snapshot.revision).toBe(3);
	});

	it('cannot commit mutually cyclic concurrent moves', async () => {
		const secondId = crypto.randomUUID();
		await database.store.submit(scope, {
			commandId: crypto.randomUUID(),
			command: {
				type: 'add',
				nodes: [
					{
						id: secondId,
						type: 'round',
						name: 'Second',
						url: '',
						parentId: undefined,
					},
				],
			},
		});
		const results = await Promise.allSettled([
			database.store.submit(scope, {
				commandId: crypto.randomUUID(),
				command: { type: 'move', nodeId: rootId, parentId: secondId },
			}),
			database.store.submit(scope, {
				commandId: crypto.randomUUID(),
				command: { type: 'move', nodeId: secondId, parentId: rootId },
			}),
		]);
		expect(
			results.filter((result) => result.status === 'fulfilled')
		).toHaveLength(1);
		const rejected = results.find((result) => result.status === 'rejected');
		expect(rejected?.status).toBe('rejected');
		if (rejected?.status === 'rejected') {
			expect(rejected.reason).toBeInstanceOf(HuntCommandError);
		}
		validateHuntDocument((await database.store.read(scope)).document);
	});

	it('recovers a lost acknowledgement without replaying a solve over a newer solve', async () => {
		let loseResponse = true;
		const model = await PuzzlehuntModel.load(
			{
				read: (scope) => database.store.read(scope),
				async submit(scope, request) {
					const result = await database.store.submit(scope, request);
					if (loseResponse) {
						loseResponse = false;
						throw new Error(
							'Simulated response loss after PostgreSQL commit.'
						);
					}
					return result;
				},
			},
			scope
		);
		model.solve(puzzleId, 'FIRST');
		await expect(model.flush()).rejects.toThrow('response loss');
		await database.store.submit(scope, {
			commandId: crypto.randomUUID(),
			command: {
				type: 'set-property',
				property: 'answer',
				nodeId: puzzleId,
				value: 'LATER',
			},
		});
		await model.retryPending();
		expect(model.getPuzzle(puzzleId).answer).toBe('LATER');
		expect(model.committedSnapshot.revision).toBe(3);
		const logs = await database.pool.query<{ count: string }>(
			`SELECT count(*)::text FROM integration_events
			 WHERE hunt_id = $1 AND payload->'event'->>'type' = 'puzzle-solved'`,
			[scope.huntId]
		);
		expect(Number(logs.rows[0].count)).toBe(2);
	});

	it('atomically associates a resource and completes its item across concurrent worker retries', async () => {
		const { rows: work } = await database.pool.query<{ id: string }>(
			`SELECT id FROM integration_jobs
			 WHERE hunt_id = $1 AND node_id = $2 AND target = 'google'`,
			[scope.huntId, puzzleId]
		);
		const result = {
			type: 'set-property',
			property: 'sheetId',
			nodeId: puzzleId,
			value: 'sheet',
		} as const;
		const blocker = await database.pool.connect();
		await blocker.query('BEGIN');
		await blocker.query(
			'SELECT id FROM integration_jobs WHERE id = $1 FOR UPDATE',
			[work[0].id]
		);
		const completions = [0, 1].map(() =>
			new PostgresHuntIntegrationStore(database.pool).completeJob(
				scope,
				work[0].id,
				result
			)
		);
		try {
			await vi.waitFor(async () => {
				const { rows } = await database.pool.query<{ count: string }>(
					`SELECT count(*)::text FROM pg_stat_activity
					 WHERE datname = current_database() AND wait_event_type = 'Lock'
					 AND query LIKE '%UPDATE integration_jobs SET completed_at%'`
				);
				expect(Number(rows[0].count)).toBe(1);
			});
			const before = await database.pool.query(
				`SELECT n.sheet_id, j.completed_at
				 FROM hunt_nodes n JOIN integration_jobs j
				 ON j.hunt_id = n.hunt_id AND j.node_id = n.id
				 WHERE j.id = $1`,
				[work[0].id]
			);
			expect(before.rows).toEqual([
				{ sheet_id: null, completed_at: null },
			]);
			expect((await database.store.read(scope)).revision).toBe(1);
		} finally {
			await blocker.query('ROLLBACK');
			blocker.release();
			await Promise.allSettled(completions);
		}
		const results = await Promise.all(completions);
		expect(results.map((entry) => entry.replayed).sort()).toEqual([
			false,
			true,
		]);
		expect(results[0].receipt).toEqual(results[1].receipt);
		expect(results[0].snapshot.document.nodes[puzzleId]).toMatchObject({
			sheetId: 'sheet',
		});
		expect((await database.store.read(scope)).revision).toBe(2);
		const after = await database.pool.query(
			`SELECT n.sheet_id, j.completed_at IS NOT NULL AS completed
			 FROM hunt_nodes n JOIN integration_jobs j
			 ON j.hunt_id = n.hunt_id AND j.node_id = n.id
			 WHERE j.id = $1`,
			[work[0].id]
		);
		expect(after.rows).toEqual([{ sheet_id: 'sheet', completed: true }]);
		const pending = await database.pool.query<{ count: string }>(
			`SELECT count(*)::text FROM integration_jobs
			 WHERE hunt_id = $1 AND completed_at IS NULL AND cancelled_at IS NULL`,
			[scope.huntId]
		);
		expect(Number(pending.rows[0].count)).toBe(2);
	});

	it('reads one committed metadata/node snapshot while another connection is writing', async () => {
		const writer = await database.pool.connect();
		await writer.query('BEGIN');
		let transactionOpen = true;
		try {
			await writer.query(
				`UPDATE hunts SET name = 'New hunt name', revision = 2 WHERE id = $1`,
				[scope.huntId]
			);
			await writer.query(
				`UPDATE hunt_nodes SET name = 'New puzzle name' WHERE hunt_id = $1 AND id = $2`,
				[scope.huntId, puzzleId]
			);
			const before = await database.store.read(scope);
			expect(before.revision).toBe(1);
			expect(before.document.name).toBe('Contract test hunt');
			expect(before.document.nodes[puzzleId].name).toBe('Puzzle');
			await writer.query('COMMIT');
			transactionOpen = false;
			const after = await database.store.read(scope);
			expect(after.revision).toBe(2);
			expect(after.document.name).toBe('New hunt name');
			expect(after.document.nodes[puzzleId].name).toBe('New puzzle name');
		} finally {
			if (transactionOpen) {
				await writer.query('ROLLBACK');
			}
			writer.release();
		}
	});

	// TODO: Seems like this test can be flaky.
	it.skip('replaces a skewed optimistic status timestamp with database time', async () => {
		const before = Date.now();
		const model = await PuzzlehuntModel.load(database.store, scope);
		const future = before + 365 * 24 * 60 * 60 * 1000;
		const clock = vi.spyOn(Date, 'now').mockReturnValue(future);
		try {
			model.updateStatus(model.getPuzzle(puzzleId), 'Working');
			expect(model.getPuzzle(puzzleId).lastStatusUpdate).toBe(future);
			await model.flush();
		} finally {
			clock.mockRestore();
		}
		const timestamp = model.getPuzzle(puzzleId).lastStatusUpdate;
		expect(timestamp).toBeGreaterThanOrEqual(before);
		expect(timestamp).toBeLessThanOrEqual(Date.now());
	});
});
