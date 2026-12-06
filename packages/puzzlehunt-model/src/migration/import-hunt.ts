import { isDeepStrictEqual } from 'node:util';
import {
	indexDocumentChildren,
	snowflake,
	type HuntDocument,
} from '../document.js';
import type {
	HuntDatabaseConnection,
	HuntDatabasePool,
} from '../postgres/database.js';
import { PostgresPuzzlehuntStore } from '../postgres/store.js';

interface FluidImport {
	guildId: string;
	source: { endpoint: string; tenantId?: string; documentId: string };
	document: HuntDocument;
}

export interface FluidImportResult {
	huntId: string;
	status: 'imported' | 'already-imported';
	active: boolean;
}

async function insertNodes(
	connection: HuntDatabaseConnection,
	huntId: string,
	document: HuntDocument
): Promise<void> {
	const children = indexDocumentChildren(document);
	// One batch per level: parents exist before their children, regardless of input key order.
	let level = children.get(undefined) ?? [];
	while (level.length) {
		const rows = level.map((node) => ({
			id: node.id,
			type: node.type,
			name: node.name,
			url: node.url,
			parent_id: node.parentId,
			position: node.position,
			discord_channel_id: node.discord?.channelId,
			discord_role_id: node.discord?.roleId,
			discord_index_channel_id: node.discord?.indexChannelId,
			...(node.type === 'puzzle' && {
				answer: node.answer,
				status: node.status,
				last_status_update: node.lastStatusUpdate,
				sheet_id: node.sheetId,
			}),
		}));
		await connection.query(
			`INSERT INTO hunt_nodes (
				hunt_id, id, type, name, url, parent_id, position, answer, status,
				last_status_update, sheet_id, discord_channel_id, discord_role_id, discord_index_channel_id
			 )
			 SELECT $1, id, type, name, url, parent_id, position, answer, status,
				last_status_update, sheet_id, discord_channel_id, discord_role_id, discord_index_channel_id
			 FROM jsonb_populate_recordset(NULL::hunt_nodes, $2::jsonb)`,
			[huntId, JSON.stringify(rows)]
		);
		level = level.flatMap((node) => children.get(node.id) ?? []);
	}
}

async function writeImport(
	connection: HuntDatabaseConnection,
	{ guildId, source, document }: FluidImport
): Promise<FluidImportResult> {
	const { endpoint, tenantId, documentId } = source;
	const provenance = JSON.stringify({
		fluid: { endpoint, tenantId, documentId },
	});
	// Importers cooperate on this lock. The next statement sees the preceding commit.
	await connection.query(
		'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
		[guildId]
	);
	// Allow extra provenance metadata, but an omitted tenant is not a wildcard.
	const { rows: matches } = await connection.query<{
		id: string;
		active: boolean;
	}>(
		`SELECT h.id, a.hunt_id IS NOT NULL AS active
		 FROM hunts h LEFT JOIN active_hunts a ON a.guild_id = h.guild_id AND a.hunt_id = h.id
		 WHERE h.guild_id = $1 AND h.source_provenance @> $2::jsonb
		   AND (h.source_provenance #> '{fluid,tenantId}') IS NOT DISTINCT FROM
			   ($2::jsonb #> '{fluid,tenantId}')
		 LIMIT 2`,
		[guildId, provenance]
	);
	if (matches.length > 1)
		throw new Error('Ambiguous Fluid source in this guild.');
	if (matches.length === 1)
		return {
			huntId: matches[0].id,
			status: 'already-imported',
			active: matches[0].active,
		};

	const huntId = crypto.randomUUID();
	await connection.query(
		`INSERT INTO hunts (id, guild_id, name, schema_version, revision, configuration, source_provenance)
		 VALUES ($1, $2, $3, 1, 0, $4::jsonb, $5::jsonb)`,
		[
			huntId,
			guildId,
			document.name,
			JSON.stringify(document.configuration),
			provenance,
		]
	);
	await insertNodes(connection, huntId, document);

	// Normal create/select need not take our advisory lock: their upserts always win.
	const { rows: selected } = await connection.query(
		`INSERT INTO active_hunts (guild_id, hunt_id) VALUES ($1, $2)
		 ON CONFLICT (guild_id) DO NOTHING RETURNING hunt_id`,
		[guildId, huntId]
	);

	// Lend the reader this transaction, not a second connection looking at committed data.
	const store = new PostgresPuzzlehuntStore({
		connect: async () => ({
			query: (text, values) => connection.query(text, values),
			release() {},
		}),
	});
	const snapshot = await store.read({ guildId: snowflake(guildId), huntId });
	// JSON normalization drops undefined optional properties; key order isn't significant.
	if (
		snapshot.revision !== 0 ||
		!isDeepStrictEqual(
			JSON.parse(JSON.stringify(snapshot.document)),
			JSON.parse(JSON.stringify(document))
		)
	)
		throw new Error(
			'Imported hunt did not match the source document on readback.'
		);
	return { huntId, status: 'imported', active: selected.length === 1 };
}

/** Import one validated export without running commands or scheduling integrations. */
export async function importFluidHunt(
	pool: HuntDatabasePool,
	input: FluidImport
): Promise<FluidImportResult> {
	const connection = await pool.connect();
	let releaseError: Error | undefined;
	try {
		await connection.query('BEGIN ISOLATION LEVEL READ COMMITTED');
		const result = await writeImport(connection, input);
		await connection.query('COMMIT');
		return result;
	} catch (error) {
		try {
			await connection.query('ROLLBACK');
		} catch (rollbackError) {
			releaseError = new AggregateError(
				[error, rollbackError],
				'Fluid import failed and its transaction could not be rolled back.'
			);
			throw releaseError;
		}
		throw error;
	} finally {
		connection.release(releaseError);
	}
}
