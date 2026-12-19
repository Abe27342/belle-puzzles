import type {
	HuntCommandResult,
	HuntConfiguration,
	HuntDocumentEvent,
	HuntIntegrationClient,
	HuntIntegrationCommand,
	HuntScope,
} from '../document.js';
import { snowflake } from '../document.js';
import { validateScope, withConnection } from './database.js';
import type { HuntDatabasePool } from './database.js';
import type { HuntIntegrationTarget } from './integrations.js';
import { commitHuntCommand } from './store.js';

/**
 * A provisioning job ensures that a hunt node has its Discord resources or a puzzle has its Google Sheet.
 *
 * @remarks
 * The node's current state determines whether the work is still needed. If someone
 * attaches a sheet before the worker runs, the worker should not create another.
 * Deleting the puzzle cancels its pending jobs.
 */
export type IntegrationJob = {
	/** Identifies this job across retries, even if another job later targets the same node. */
	id: string;
	nodeId: string;
	target: HuntIntegrationTarget;
	attempts: number;
	/** Whether the node already had this target's association when the job was queued. */
	hadAssociation: boolean;
	/** Resource IDs already recorded for this job (e.g. `sheet`), so retries can reuse them. */
	confirmed: Record<string, string>;
};

/**
 * An integration event records a committed hunt change, such as a puzzle solve or deletion.
 *
 * @remarks
 * Unlike an {@link IntegrationJob}, an event describes what happened, not what the
 * node needs now. For example, a deletion event retains the Discord IDs needed for
 * cleanup even though the deleted node can no longer be read from the hunt.
 */
export type IntegrationEvent = {
	commandId: string;
	/** Zero-based position among events emitted by this command; together with commandId identifies the event. */
	ordinal: number;
	attempts: number;
	/** Captured at commit so delivery uses the original change and logging configuration. */
	payload: {
		event: HuntDocumentEvent;
		configuration: HuntConfiguration;
		/** Captured at enqueue time, including if the round is subsequently deleted. */
		parentName?: string;
	};
};

function boundedLimit(limit: number): number {
	if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
		throw new Error('Integration scan limit must be between 1 and 1000.');
	}
	return limit;
}

// Resolve both parts of the scope in the statement that reads or updates work.
const scopedHunt = '(SELECT id FROM hunts WHERE id = $1 AND guild_id = $2)';

/**
 * Store implementation for worker-only integration bookkeeping.
 * This bookkeeping tracks integration jobs and events, including attempts, failures, and completion status, for integration tasks,
 * e.g. "post a puzzle solved message" or "create google sheet".
 *
 * @remarks
 * Jobs ensure that a node has the external resources its current state calls for.
 * Events record a committed change so the worker can act on it even if the node
 * later changes or disappears. For example, deleting a puzzle cancels its pending
 * provisioning jobs, but its deletion event retains the Discord IDs needed for cleanup.
 *
 * Bookkeeping uses short pooled queries. Run only one active worker per database;
 * attempts and checkpoints do not claim work against competing workers.
 * Running multiple workers therefore risks duplicating integration work and causing inconsistent states.
 *
 * Requires an initialized schema containing the integration columns from the
 * opt-in `schema.sql`. This store does not provide schema-only initialization or a
 * migration runner.
 */
export class PostgresHuntIntegrationStore implements HuntIntegrationClient {
	constructor(private readonly pool: HuntDatabasePool) {}

	/** Enumerate all hunts in an explicitly authorized guild, including inactive hunts. */
	public async discover(
		guildId: string,
		afterHuntId?: string,
		limit = 20
	): Promise<HuntScope[]> {
		if (!guildId) {
			throw new Error('An authorized guild is required.');
		}
		return withConnection(this.pool, async (connection) => {
			const { rows } = await connection.query<{ id: string }>(
				`SELECT id FROM hunts WHERE guild_id = $1
				 AND ($2::uuid IS NULL OR id > $2::uuid) ORDER BY id LIMIT $3`,
				[guildId, afterHuntId ?? null, boundedLimit(limit)]
			);
			return rows.map(({ id }) => ({
				huntId: id,
				guildId: snowflake(guildId),
			}));
		});
	}

	private query<Row extends Record<string, unknown>>(
		scope: HuntScope,
		text: string,
		values: unknown[]
	) {
		validateScope(scope);
		const params = [scope.huntId, scope.guildId, ...values];
		return withConnection(this.pool, (connection) =>
			connection.query<Row>(text, params)
		);
	}

	/**
	 * Complete the job and apply its optional result in one transaction.
	 * Retrying the same completion is safe; a stale result cannot overwrite a newer association.
	 */
	public completeJob(
		scope: HuntScope,
		workId: string,
		result?: HuntIntegrationCommand
	): Promise<HuntCommandResult> {
		return commitHuntCommand(this.pool, scope, workId, result, workId);
	}

	/**
	 * List up to `limit` integration jobs ready to run for this hunt, parents first.
	 *
	 * @remarks
	 * Listing jobs does not claim them or record them attempted.
	 * Only the oldest pending job for each node and target is eligible. If that
	 * job is waiting for a retry, later jobs for the same pair wait too.
	 */
	public async dueJobs(
		scope: HuntScope,
		limit = 50
	): Promise<IntegrationJob[]> {
		const { rows } = await this.query<IntegrationJob>(
			scope,
			`WITH RECURSIVE tree AS (
				SELECT id, 0 AS depth FROM hunt_nodes WHERE hunt_id = ${scopedHunt} AND parent_id IS NULL
				UNION ALL
				SELECT n.id, tree.depth + 1 FROM hunt_nodes n JOIN tree ON n.parent_id = tree.id
				WHERE n.hunt_id = $1
			 )
			 SELECT j.id, j.node_id AS "nodeId", j.target, j.attempts, j.confirmed,
			 (j.payload->'node'->(CASE WHEN j.target = 'discord' THEN 'discord' ELSE 'sheetId' END))
			 IS NOT NULL AS "hadAssociation"
			 FROM integration_jobs j LEFT JOIN tree ON tree.id = j.node_id WHERE j.hunt_id = ${scopedHunt}
			 AND j.completed_at IS NULL AND j.cancelled_at IS NULL
			 AND j.available_at <= clock_timestamp()
			 -- Don't filter older jobs by available_at: even during retry backoff,
			 -- an older job must run first so later work for the same node and target can't overtake it.
			 AND NOT EXISTS (
				SELECT 1 FROM integration_jobs older
				WHERE older.hunt_id = j.hunt_id AND older.node_id = j.node_id AND older.target = j.target
				AND older.completed_at IS NULL AND older.cancelled_at IS NULL
				AND (older.source_revision, older.id) < (j.source_revision, j.id)
			 ) ORDER BY COALESCE(tree.depth, 0), j.source_revision, j.id LIMIT $3`,
			[boundedLimit(limit)]
		);
		return rows;
	}

	/** Record a due attempt and check its target against the current node, not the queued payload. */
	public async startJob(
		scope: HuntScope,
		id: string
	): Promise<{ needsProvisioning: boolean } | undefined> {
		const { rows } = await this.query<{ needsProvisioning: boolean }>(
			scope,
			`UPDATE integration_jobs j SET attempts = attempts + 1
			 WHERE hunt_id = ${scopedHunt} AND id = $3 AND completed_at IS NULL AND cancelled_at IS NULL
			 AND available_at <= clock_timestamp()
			 RETURNING EXISTS (
				SELECT 1 FROM hunt_nodes n
				WHERE n.hunt_id = j.hunt_id AND n.id = j.node_id
				AND ((j.target = 'discord' AND n.discord_channel_id IS NULL)
					OR (j.target = 'google' AND n.type = 'puzzle' AND n.sheet_id IS NULL))
			 ) AS "needsProvisioning"`,
			[id]
		);
		return rows[0];
	}

	/** Keep the diagnostic even if the job was cancelled mid-attempt; only pending jobs retry. */
	public async failJob(
		scope: HuntScope,
		id: string,
		error: string,
		delayMs: number
	): Promise<'retry' | 'inactive'> {
		const { rows } = await this.query<{ pending: boolean }>(
			scope,
			`UPDATE integration_jobs SET last_error = $4,
			 available_at = clock_timestamp() + $5::double precision * interval '1 millisecond'
			 WHERE hunt_id = ${scopedHunt} AND id = $3
			 RETURNING completed_at IS NULL AND cancelled_at IS NULL AS pending`,
			[id, error, delayMs]
		);
		return rows[0]?.pending ? 'retry' : 'inactive';
	}

	/** Only the oldest pending log is eligible; tombstone cleanup is independent. */
	public async dueEvents(
		scope: HuntScope,
		limit = 50
	): Promise<IntegrationEvent[]> {
		const { rows } = await this.query<IntegrationEvent>(
			scope,
			`SELECT e.command_id AS "commandId", e.ordinal, e.attempts, e.payload
			 FROM integration_events e WHERE e.hunt_id = ${scopedHunt} AND e.delivered_at IS NULL
			 AND e.skipped_at IS NULL AND e.available_at <= clock_timestamp()
			 AND (e.payload->'event'->>'type' = 'node-deleted' OR NOT EXISTS (
				SELECT 1 FROM integration_events older
				WHERE older.hunt_id = e.hunt_id AND older.delivered_at IS NULL AND older.skipped_at IS NULL
				AND older.payload->'event'->>'type' <> 'node-deleted'
				AND (older.revision, older.ordinal) < (e.revision, e.ordinal)
			 )) ORDER BY e.revision, e.ordinal LIMIT $3`,
			[boundedLimit(limit)]
		);
		return rows;
	}

	public async completeEvent(
		scope: HuntScope,
		event: IntegrationEvent,
		messageId?: string
	): Promise<void> {
		await this.query(
			scope,
			`UPDATE integration_events SET attempts = attempts + 1, delivered_at = clock_timestamp(), message_id = $5
			 WHERE hunt_id = ${scopedHunt} AND command_id = $3 AND ordinal = $4 AND delivered_at IS NULL AND skipped_at IS NULL`,
			[event.commandId, event.ordinal, messageId ?? null]
		);
	}

	/** Count recorded outcomes, not starts: a crash before this write leaves the log retryable. */
	public async failEvent(
		scope: HuntScope,
		event: IntegrationEvent,
		error: string,
		delayMs: number
	): Promise<'retry' | 'skipped' | 'inactive'> {
		const { rows } = await this.query<{ skipped: boolean }>(
			scope,
			`UPDATE integration_events SET attempts = attempts + 1, last_error = $5,
			 skipped_at = CASE WHEN attempts + 1 >= 3 AND payload->'event'->>'type' <> 'node-deleted'
				THEN clock_timestamp() END,
			 available_at = clock_timestamp() + $6::double precision * interval '1 millisecond'
			 WHERE hunt_id = ${scopedHunt} AND command_id = $3 AND ordinal = $4 AND delivered_at IS NULL AND skipped_at IS NULL
			 RETURNING skipped_at IS NOT NULL AS skipped`,
			[event.commandId, event.ordinal, error, delayMs]
		);
		if (!rows[0]) {
			return 'inactive';
		}
		return rows[0].skipped ? 'skipped' : 'retry';
	}

	/**
	 * Records the ID of a provisioned resource so a retry of this job can reuse it.
	 * This does not complete the job or attach the resource to the hunt node.
	 *
	 * @remarks
	 * Recording the same ID again is safe, but a different ID for the same resource
	 * is rejected. If the job was cancelled during provisioning, the ID is retained
	 * for inspection and is not inherited by a replacement job.
	 */
	public async markResourceProvisioned(
		scope: HuntScope,
		workId: string,
		resource: string,
		id: string
	): Promise<void> {
		if (!id) {
			throw new Error('External operation returned no resource ID.');
		}
		const { rows } = await this.query(
			scope,
			`UPDATE integration_jobs SET
			 confirmed = confirmed || jsonb_build_object($4::text, $5::text)
			 WHERE hunt_id = ${scopedHunt} AND id = $3
			 AND (NOT (confirmed ? $4) OR confirmed->>$4 = $5) RETURNING id`,
			[workId, resource, id]
		);
		if (rows.length !== 1) {
			throw new Error(
				`Cannot checkpoint ${resource} ${id}: job is missing or has a different result.`
			);
		}
	}
}
