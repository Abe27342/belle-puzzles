import {
	applyHuntCommand,
	createHuntDocument,
	validateHuntDocument,
	HuntCommandError,
	isUuid,
	snowflake,
} from '../document.js';
import type {
	DocumentDiscordAssociation,
	DocumentNode,
	HuntCommand,
	HuntCommandRequest,
	HuntCommandResult,
	HuntCollectionClient,
	HuntConfiguration,
	HuntCreateRequest,
	HuntDocument,
	HuntDocumentClient,
	HuntIntegrationCommand,
	HuntListing,
	HuntScope,
	HuntSnapshot,
	HuntStateUpdate,
} from '../document.js';
import { validateScope, withConnection } from './database.js';
import type { HuntDatabaseConnection, HuntDatabasePool } from './database.js';
import {
	completeIntegrationWork,
	recordPendingIntegrationWork,
	validateIntegrationWork,
} from './integrations.js';
export type { HuntDatabaseConnection, HuntDatabasePool } from './database.js';

const retainedChangeRevisions = 1000;

interface HuntRow extends Record<string, unknown> {
	id: string;
	guild_id: string;
	name: string;
	schema_version: number;
	revision: string;
	configuration: HuntConfiguration;
	nodes: HuntNodeRow[];
}

interface HuntNodeRow extends Record<string, unknown> {
	id: string;
	type: 'round' | 'puzzle';
	name: string;
	url: string;
	parent_id: string | null;
	position: number;
	answer: string | null;
	status: string | null;
	last_status_update: number | null;
	sheet_id: string | null;
	discord_channel_id: string | null;
	discord_role_id: string | null;
	discord_index_channel_id: string | null;
}

function nodeFromRow(row: HuntNodeRow): DocumentNode {
	let discord: DocumentDiscordAssociation | undefined;
	if (row.discord_channel_id !== null) {
		if (row.discord_role_id === null) {
			throw new Error('Stored Discord association has no role.');
		}
		discord = {
			channelId: snowflake(row.discord_channel_id),
			roleId: snowflake(row.discord_role_id),
			...(row.discord_index_channel_id === null
				? {}
				: { indexChannelId: snowflake(row.discord_index_channel_id) }),
		};
	}
	const common = {
		id: row.id,
		name: row.name,
		url: row.url,
		position: row.position,
		...(discord === undefined ? {} : { discord }),
	};
	if (row.type === 'round') {
		return {
			...common,
			type: 'round',
			parentId: row.parent_id ?? undefined,
		};
	}
	if (row.parent_id === null) {
		throw new Error('Stored puzzle has no parent round.');
	}
	return {
		...common,
		type: 'puzzle',
		parentId: row.parent_id,
		...(row.answer === null ? {} : { answer: row.answer }),
		...(row.status === null ? {} : { status: row.status }),
		...(row.last_status_update === null
			? {}
			: { lastStatusUpdate: row.last_status_update }),
		...(row.sheet_id === null ? {} : { sheetId: row.sheet_id }),
	};
}

function snapshotFromRow(row: HuntRow): HuntSnapshot {
	if (row.schema_version !== 1) {
		throw new Error(
			`Unsupported hunt schema version: ${row.schema_version}`
		);
	}
	const revision = Number(row.revision);
	if (!Number.isSafeInteger(revision) || revision < 0) {
		throw new Error(`Invalid hunt revision: ${row.revision}`);
	}
	const nodes: Record<string, DocumentNode> = {};
	const document: HuntDocument = {
		name: row.name,
		configuration: row.configuration,
		nodes,
	};
	try {
		for (const node of row.nodes) {
			nodes[node.id] = nodeFromRow(node);
		}
		validateHuntDocument(document);
	} catch (error) {
		throw new Error('Stored hunt document failed validation.', {
			cause: error,
		});
	}
	return {
		huntId: row.id,
		guildId: snowflake(row.guild_id),
		schemaVersion: row.schema_version,
		revision,
		document,
	};
}

const snapshotQuery = `SELECT h.id, h.guild_id, h.name, h.schema_version, h.revision::text, h.configuration,
	(SELECT COALESCE(jsonb_agg(n ORDER BY n.id), '[]'::jsonb)
	 FROM hunt_nodes n WHERE n.hunt_id = h.id) AS nodes
	FROM hunts h`;

const queries = {
	read: {
		snapshotByScope: `${snapshotQuery} WHERE h.id = $1 AND h.guild_id = $2`,
		activeSnapshotByGuildId: `${snapshotQuery}
			JOIN active_hunts a ON a.hunt_id = h.id AND a.guild_id = h.guild_id
			WHERE a.guild_id = $1`,
		latestRevisionByScope:
			'SELECT revision::text FROM hunts WHERE id = $1 AND guild_id = $2',
	},
};

async function readSnapshot(
	connection: HuntDatabaseConnection,
	scope: HuntScope
): Promise<HuntSnapshot> {
	const { rows } = await connection.query<HuntRow>(
		queries.read.snapshotByScope,
		[scope.huntId, scope.guildId]
	);
	if (rows.length === 0) {
		throw new HuntCommandError(
			'not-found',
			'Hunt not found in this guild.'
		);
	}
	return snapshotFromRow(rows[0]);
}

async function writeDocumentChanges(
	connection: HuntDatabaseConnection,
	huntId: string,
	before: HuntDocument,
	after: HuntDocument
): Promise<string[]> {
	const removed = Object.keys(before.nodes).filter(
		(id) => after.nodes[id] === undefined
	);
	if (removed.length > 0) {
		await connection.query(
			`DELETE FROM hunt_nodes WHERE hunt_id = $1 AND id = ANY($2::uuid[])`,
			[huntId, removed]
		);
	}
	const changed = Object.values(after.nodes).filter(
		(node) => node !== before.nodes[node.id]
	);
	if (changed.length === 0) {
		return removed;
	}
	const values = changed.map((node) => ({
		id: node.id,
		type: node.type,
		name: node.name,
		url: node.url,
		parent_id: node.parentId ?? null,
		position: node.position,
		answer: node.type === 'puzzle' ? node.answer ?? null : null,
		status: node.type === 'puzzle' ? node.status ?? null : null,
		last_status_update:
			node.type === 'puzzle' ? node.lastStatusUpdate ?? null : null,
		sheet_id: node.type === 'puzzle' ? node.sheetId ?? null : null,
		discord_channel_id: node.discord?.channelId ?? null,
		discord_role_id: node.discord?.roleId ?? null,
		discord_index_channel_id: node.discord?.indexChannelId ?? null,
	}));
	// JSON is only a batch parameter here; each node is stored in typed SQL columns.
	await connection.query(
		`INSERT INTO hunt_nodes (
			hunt_id, id, type, name, url, parent_id, position, answer, status,
			last_status_update, sheet_id, discord_channel_id, discord_role_id, discord_index_channel_id
		 )
		 SELECT $1::uuid, n.id, n.type, n.name, n.url, n.parent_id, n.position,
			n.answer, n.status, n.last_status_update, n.sheet_id,
			n.discord_channel_id, n.discord_role_id, n.discord_index_channel_id
		 FROM jsonb_to_recordset($2::jsonb) AS n(
			id uuid, type text, name text, url text, parent_id uuid, position bigint,
			answer text, status text, last_status_update bigint, sheet_id text,
			discord_channel_id text, discord_role_id text, discord_index_channel_id text
		 )
		 ON CONFLICT (hunt_id, id) DO UPDATE SET
			name = EXCLUDED.name, url = EXCLUDED.url, parent_id = EXCLUDED.parent_id,
			position = EXCLUDED.position, answer = EXCLUDED.answer, status = EXCLUDED.status,
			last_status_update = EXCLUDED.last_status_update, sheet_id = EXCLUDED.sheet_id,
			discord_channel_id = EXCLUDED.discord_channel_id, discord_role_id = EXCLUDED.discord_role_id,
			discord_index_channel_id = EXCLUDED.discord_index_channel_id`,
		[huntId, JSON.stringify(values)]
	);
	return [...removed, ...changed.map((node) => node.id)];
}

function validateRevision(revision: number): void {
	if (!Number.isSafeInteger(revision) || revision < 0) {
		throw new HuntCommandError(
			'invalid-command',
			'Invalid synchronization revision.'
		);
	}
}

export class PostgresPuzzlehuntStore
	implements HuntDocumentClient, HuntCollectionClient
{
	constructor(private readonly pool: HuntDatabasePool) {}

	public async create(
		guildId: string,
		request: HuntCreateRequest
	): Promise<HuntSnapshot> {
		if (!guildId) {
			throw new HuntCommandError('invalid-command', 'Invalid guild ID.');
		}
		const document = createHuntDocument(request);
		const huntId = crypto.randomUUID();
		// One statement commits both the new document and its active selection, or neither.
		await withConnection(this.pool, async (connection) => {
			await connection.query(
				`WITH created AS (
					INSERT INTO hunts (id, guild_id, name, schema_version, configuration)
					VALUES ($1, $2, $3, 1, $4::jsonb)
					RETURNING id, guild_id
				 )
				 INSERT INTO active_hunts (guild_id, hunt_id)
				 SELECT guild_id, id FROM created
				 ON CONFLICT (guild_id) DO UPDATE SET hunt_id = EXCLUDED.hunt_id
				 RETURNING pg_notify('active_hunt_changed', json_build_object('guildId', guild_id)::text)`,
				[
					huntId,
					guildId,
					document.name,
					JSON.stringify(document.configuration),
				]
			);
		});
		return {
			huntId,
			guildId: snowflake(guildId),
			schemaVersion: 1,
			revision: 0,
			document,
		};
	}

	public async list(guildId: string): Promise<HuntListing> {
		if (!guildId) {
			throw new HuntCommandError('invalid-command', 'Invalid guild ID.');
		}
		return await withConnection(this.pool, async (connection) => {
			const { rows } = await connection.query<{
				id: string;
				name: string;
				active: boolean;
			}>(
				`SELECT h.id, h.name, a.hunt_id IS NOT NULL AS active
				 FROM hunts h LEFT JOIN active_hunts a
				 ON a.hunt_id = h.id AND a.guild_id = h.guild_id
				 WHERE h.guild_id = $1 ORDER BY h.created_at, h.id`,
				[guildId]
			);
			return {
				guildId: snowflake(guildId),
				hunts: rows.map(({ id, name, active }) => ({
					huntId: id,
					name,
					active,
				})),
			};
		});
	}

	public async selectActive(scope: HuntScope): Promise<HuntSnapshot> {
		validateScope(scope);
		return await withConnection(this.pool, async (connection) => {
			const { rows } = await connection.query<HuntRow>(
				`WITH selected AS (
					INSERT INTO active_hunts (guild_id, hunt_id)
					SELECT guild_id, id FROM hunts WHERE id = $1 AND guild_id = $2
					FOR KEY SHARE
					ON CONFLICT (guild_id) DO UPDATE SET hunt_id = EXCLUDED.hunt_id
					RETURNING hunt_id, guild_id,
						pg_notify('active_hunt_changed', json_build_object('guildId', guild_id)::text)
				 )
				 ${snapshotQuery}
				 JOIN selected a ON a.hunt_id = h.id AND a.guild_id = h.guild_id`,
				[scope.huntId, scope.guildId]
			);
			if (rows.length === 0) {
				throw new HuntCommandError(
					'not-found',
					'Hunt not found in this guild.'
				);
			}
			return snapshotFromRow(rows[0]);
		});
	}

	/** Permanently remove an inactive hunt's PG data after the bot drains in-flight integration work. */
	public async deleteHunt(scope: HuntScope): Promise<void> {
		validateScope(scope);
		const { huntId, guildId } = scope;
		await withLockedHunt(this.pool, scope, async (connection) => {
			// A fresh statement sees any selection committed while we waited.
			// selectActive takes KEY SHARE on this hunt before writing the pointer;
			// create can only select its own new hunt. Never remove the pointer.
			const { rows } = await connection.query(
				'SELECT 1 FROM active_hunts WHERE hunt_id = $1 AND guild_id = $2',
				[huntId, guildId]
			);
			if (rows.length > 0) {
				throw new HuntCommandError(
					'conflict',
					'Cannot delete the active hunt.'
				);
			}
			// Outbox rows reference receipts, not nodes. Delete them without
			// emitting node-deletion events or touching external resources.
			for (const table of [
				'integration_jobs',
				'integration_events',
				'command_receipts',
				'hunt_changes',
				'hunt_nodes',
			]) {
				await connection.query(
					`DELETE FROM ${table} WHERE hunt_id = $1`,
					[huntId]
				);
			}
			await connection.query(
				'DELETE FROM hunts WHERE id = $1 AND guild_id = $2',
				[huntId, guildId]
			);
		});
	}

	/** Resolve selection and document in one MVCC snapshot, after guild authorization. */
	public async readActive(guildId: string): Promise<HuntSnapshot> {
		if (!guildId) {
			throw new HuntCommandError('invalid-command', 'Invalid guild ID.');
		}

		return await withConnection(this.pool, async (connection) => {
			const { rows } = await connection.query<HuntRow>(
				queries.read.activeSnapshotByGuildId,
				[guildId]
			);
			if (rows.length === 0) {
				throw new HuntCommandError(
					'not-found',
					'No active hunt in this guild.'
				);
			}
			return snapshotFromRow(rows[0]);
		});
	}

	/** The caller must authorize the guild/hunt scope before invoking the store. */
	public async read(scope: HuntScope): Promise<HuntSnapshot> {
		validateScope(scope);
		return await withConnection(
			this.pool,
			async (connection) => await readSnapshot(connection, scope)
		);
	}

	public async readRevision(scope: HuntScope): Promise<number> {
		validateScope(scope);
		return await withConnection(this.pool, async (connection) => {
			const { rows } = await connection.query<{ revision: string }>(
				queries.read.latestRevisionByScope,
				[scope.huntId, scope.guildId]
			);
			if (rows.length === 0) {
				throw new HuntCommandError(
					'not-found',
					'Hunt not found in this guild.'
				);
			}
			const revision = Number(rows[0].revision);
			validateRevision(revision);
			return revision;
		});
	}

	public async readUpdates(
		scope: HuntScope,
		baseRevision: number
	): Promise<HuntStateUpdate> {
		validateScope(scope);
		validateRevision(baseRevision);
		return await withConnection(this.pool, async (connection) => {
			// Coverage, metadata, after-images and deletions share one MVCC snapshot.
			const { rows } = await connection.query<
				HuntRow & {
					complete: boolean;
					deleted_node_ids: string[];
				}
			>(
				`WITH scoped AS (
					SELECT * FROM hunts WHERE id = $1 AND guild_id = $2
				 ), coverage AS (
					SELECT h.*, ($3::bigint <= h.revision AND
						(SELECT count(*) FROM hunt_changes c
						 WHERE c.hunt_id = h.id AND c.revision > $3 AND c.revision <= h.revision)
						= h.revision - $3::bigint) AS complete
					FROM scoped h
				 ), affected AS (
					SELECT DISTINCT unnest(c.node_ids) AS id FROM hunt_changes c
					JOIN coverage h ON h.id = c.hunt_id
					WHERE h.complete AND c.revision > $3 AND c.revision <= h.revision
				 )
				 SELECT h.id, h.guild_id, h.name, h.schema_version, h.revision::text,
					h.configuration, h.complete,
					(SELECT COALESCE(jsonb_agg(n ORDER BY n.id), '[]'::jsonb)
					 FROM hunt_nodes n WHERE n.hunt_id = h.id
					 AND (NOT h.complete OR n.id IN (SELECT id FROM affected))) AS nodes,
					ARRAY(SELECT a.id FROM affected a WHERE NOT EXISTS
						(SELECT 1 FROM hunt_nodes n WHERE n.hunt_id = h.id AND n.id = a.id)
						ORDER BY a.id) AS deleted_node_ids
				 FROM coverage h`,
				[scope.huntId, scope.guildId, baseRevision]
			);
			if (rows.length === 0) {
				throw new HuntCommandError(
					'not-found',
					'Hunt not found in this guild.'
				);
			}
			const row = rows[0];
			if (!row.complete) {
				return { type: 'snapshot', snapshot: snapshotFromRow(row) };
			}
			if (row.schema_version !== 1) {
				throw new Error(
					`Unsupported hunt schema version: ${row.schema_version}`
				);
			}
			return {
				type: 'delta',
				delta: {
					huntId: row.id,
					guildId: snowflake(row.guild_id),
					schemaVersion: 1,
					baseRevision,
					revision: Number(row.revision),
					name: row.name,
					configuration: row.configuration,
					upsertNodes: row.nodes.map(nodeFromRow),
					deletedNodeIds: row.deleted_node_ids,
				},
			};
		});
	}

	public submit(
		scope: HuntScope,
		request: HuntCommandRequest
	): Promise<HuntCommandResult> {
		return commitHuntCommand(
			this.pool,
			scope,
			request.commandId,
			request.command
		);
	}
}

async function tryGetExistingReceipt(
	scope: HuntScope,
	commandId: string,
	// JSON stringified user command or integration work completion.
	encodedCommand: string,
	connection: HuntDatabaseConnection
): Promise<HuntCommandResult['receipt'] | undefined> {
	const { rows: receipts } = await connection.query<{
		committed_revision: string;
		matches: boolean;
	}>(
		`SELECT committed_revision::text, command = $3::jsonb AS matches
				 FROM command_receipts WHERE hunt_id = $1 AND command_id = $2`,
		[scope.huntId, commandId, encodedCommand]
	);
	if (receipts.length > 0) {
		const receipt = receipts[0];
		if (!receipt.matches) {
			throw new HuntCommandError(
				'conflict',
				'Command ID was already used for a different command.'
			);
		}

		return {
			commandId,
			committedRevision: Number(receipt.committed_revision),
		};
	}
	return undefined;
}

/** Internal transactional command path shared by user and worker stores. */
export async function commitHuntCommand(
	pool: HuntDatabasePool,
	scope: HuntScope,
	commandId: string,
	command: HuntCommand | HuntIntegrationCommand | undefined,
	workId?: string
): Promise<HuntCommandResult> {
	validateScope(scope);
	if (!isUuid(commandId)) {
		throw new HuntCommandError(
			'invalid-command',
			'Command IDs must be lowercase UUIDs.'
		);
	}
	if (workId !== undefined && !isUuid(workId)) {
		throw new HuntCommandError(
			'invalid-command',
			'Invalid integration work ID.'
		);
	}
	if (workId === undefined && command === undefined) {
		throw new HuntCommandError(
			'invalid-command',
			'A user command is required.'
		);
	}
	return withLockedHunt(pool, scope, async (connection) => {
		// A new statement after the lock wait reads the winner's committed node changes.
		const snapshot = await readSnapshot(connection, scope);

		const encodedCommand = JSON.stringify(
			workId === undefined ? command : { workId, result: command ?? null }
		);
		const receipt = await tryGetExistingReceipt(
			scope,
			commandId,
			encodedCommand,
			connection
		);
		if (receipt !== undefined) {
			return {
				receipt,
				snapshot,
				replayed: true,
			};
		}
		if (workId !== undefined) {
			await validateIntegrationWork(
				connection,
				scope,
				workId,
				command,
				snapshot
			);
		}

		const { rows: clock } = await connection.query<{ now_ms: string }>(
			`SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint::text AS now_ms`
		);
		const applied =
			command === undefined
				? { document: snapshot.document, events: [] }
				: applyHuntCommand(
						snapshot.document,
						command,
						Number(clock[0].now_ms)
				  );
		const committed: HuntSnapshot = {
			...snapshot,
			revision: snapshot.revision + (command === undefined ? 0 : 1),
			document: applied.document,
		};
		const changedIds = await writeDocumentChanges(
			connection,
			scope.huntId,
			snapshot.document,
			committed.document
		);
		if (command !== undefined) {
			await connection.query(
				'INSERT INTO hunt_changes (hunt_id, revision, node_ids) VALUES ($1, $2, $3::uuid[])',
				[scope.huntId, committed.revision, changedIds]
			);
			await connection.query(
				'DELETE FROM hunt_changes WHERE hunt_id = $1 AND revision <= $2',
				[scope.huntId, committed.revision - retainedChangeRevisions]
			);
			await connection.query(
				`UPDATE hunts SET revision = $3, configuration = $4::jsonb, updated_at = clock_timestamp()
				 WHERE id = $1 AND guild_id = $2`,
				[
					scope.huntId,
					scope.guildId,
					committed.revision,
					JSON.stringify(committed.document.configuration),
				]
			);
		}
		await connection.query(
			`INSERT INTO command_receipts (hunt_id, command_id, command, committed_revision)
				 VALUES ($1, $2, $3::jsonb, $4)`,
			[scope.huntId, commandId, encodedCommand, committed.revision]
		);
		if (workId === undefined) {
			await recordPendingIntegrationWork(
				connection,
				commandId,
				committed,
				applied.events,
				changedIds
			);
		} else {
			await completeIntegrationWork(connection, scope, workId);
		}

		// Notify listeners of the change. Emit just enough information for them to uniquely identify the change;
		// if they need to e.g. compute information about it they can read the change tables modified above.
		if (command !== undefined) {
			await connection.query(`SELECT pg_notify('hunt_changed', $1)`, [
				JSON.stringify({
					guildId: scope.guildId,
					huntId: scope.huntId,
					revision: committed.revision,
				}),
			]);
		}
		return {
			receipt: { commandId, committedRevision: committed.revision },
			snapshot: committed,
			replayed: false,
		};
	});
}

async function withLockedHunt<T>(
	pool: HuntDatabasePool,
	{ huntId, guildId }: HuntScope,
	operation: (connection: HuntDatabaseConnection) => Promise<T>
): Promise<T> {
	const connection = await pool.connect();
	let transactionOpen = false;
	let releaseError: Error | undefined;
	try {
		await connection.query('BEGIN');
		transactionOpen = true;
		const { rows } = await connection.query(
			'SELECT id FROM hunts WHERE id = $1 AND guild_id = $2 FOR UPDATE',
			[huntId, guildId]
		);
		if (rows.length === 0) {
			throw new HuntCommandError(
				'not-found',
				'Hunt not found in this guild.'
			);
		}
		const result = await operation(connection);
		await connection.query('COMMIT');
		transactionOpen = false;
		return result;
	} catch (error) {
		if (transactionOpen) {
			try {
				await connection.query('ROLLBACK');
			} catch (rollbackError) {
				releaseError = new AggregateError(
					[error, rollbackError],
					'Hunt transaction failed and could not be rolled back.'
				);
				throw releaseError;
			}
		}
		throw error;
	} finally {
		connection.release(releaseError);
	}
}
