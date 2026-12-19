import { ChannelType, type Guild } from 'discord.js';
import { createServerLogger } from '@belle-puzzles/puzzlehunt-service/server-log';
import {
	diffPuzzlehuntViews,
	projectPuzzlehuntView,
} from '@belle-puzzles/puzzlehunt-model/model';
import {
	HuntCommandError,
	snowflake,
	type DocumentNode,
	type HuntScope,
	type HuntSnapshot,
	type HuntIntegrationCommand,
} from '@belle-puzzles/puzzlehunt-model/document';
import {
	type IntegrationEvent,
	type IntegrationJob,
	type PostgresHuntChangeFeed,
	type PostgresHuntIntegrationStore,
	type PostgresPuzzlehuntStore,
} from '@belle-puzzles/puzzlehunt-model/postgres';
import { createGoogleSheet } from '../integrations/google.js';
import type { WorkerHuntModels } from '../puzzlehunt-provider.js';
import {
	createSyncUpdateCounts,
	provisionDiscordResources,
	removeDiscordAssociation,
	resyncHunt,
	ResyncError,
	settleSync,
	syncChannel,
	syncCurrentNode,
	syncRoles,
	type PuzzlehuntSyncContext,
} from './sync.js';
import { calculateChangeWork } from './viewChangeHandler.js';
import {
	puzzleAddedMessage,
	puzzleSolvedMessage,
	puzzleStatusMessage,
} from './logs.js';

type Attempt = {
	work:
		| 'google-sheet'
		| 'discord-resources'
		| 'discord-delete'
		| 'discord-log';
	attempt: number;
};
type WorkerEvents = {
	'discord.sync_summary': ReturnType<typeof createSyncUpdateCounts> & {
		huntId: string;
		fromRevision: number;
		revision: number;
	};
	'worker.retry_scheduled': Attempt & { delayMs: number };
	'worker.event_skipped': Attempt;
	'worker.work_inactive': Attempt;
	'worker.outcome_record_failed': Attempt;
	'worker.pass_failed': Record<string, never>;
	'worker.render_failed': Record<string, never>;
};
const workerLog = createServerLogger<WorkerEvents>('bot');

/** Configures the worker's dependencies, the guilds it serves, and how much work each pass performs. */
export interface DurableIntegrationWorkerOptions {
	/** Stores pending work and its outcomes. Keep its database pool open until the worker stops. */
	readonly integrations: PostgresHuntIntegrationStore;
	/** The same live hunt models used by bot commands and website polls. */
	readonly models: WorkerHuntModels;
	/** Explicit administrative commands still validate the active hunt or delete it in the store. */
	readonly documents: Pick<
		PostgresPuzzlehuntStore,
		'readActive' | 'deleteHunt'
	>;
	/** Returns the currently routed Discord guilds whose hunts the worker may process, including inactive hunts. */
	readonly authorizedGuildIds: () => readonly string[];
	/** Returns the authorized guild with its role and channel caches populated. */
	readonly getGuild: (guildId: string) => Guild | Promise<Guild>;
	/** Optional observer, called after structured reporting with the error and its hunt scope, if known. */
	readonly onError?: (error: Error, scope?: HuntScope) => void;
	/** Optional low-latency hints. The periodic scan remains authoritative for retries and missed changes. */
	readonly createChangeFeed?: (
		wake: (scope: HuntScope) => void
	) => Pick<PostgresHuntChangeFeed, 'start' | 'close'>;
	/** Delay between the end of one scheduled pass and the start of the next. Defaults to 30,000 ms. */
	readonly intervalMs?: number;
	/** Maximum hunts to visit per guild in one pass (1-1000). Defaults to 10. */
	readonly huntsPerGuild?: number;
	/** Maximum provisioning jobs to process per hunt in one pass (1-1000). Defaults to 50. */
	readonly jobsPerHunt?: number;
	/** Maximum historical events to process per hunt in one pass (1-1000). Defaults to 50. */
	readonly eventsPerHunt?: number;
	/** Base delay for exponential backoff after a job or event fails. Defaults to 30,000 ms. */
	readonly retryBaseMs?: number;
	/** Maximum delay before failed work becomes eligible for retry. Defaults to 3,600,000 ms (one hour). */
	readonly retryMaxMs?: number;
	/** Creates a puzzle's Google Sheet. Defaults to {@link createGoogleSheet}; tests can supply a substitute. */
	readonly createSheet?: typeof createGoogleSheet;
}

export const maxConcurrentSheetJobs = 5;

const asError = (error: unknown): Error =>
	error instanceof Error ? error : new Error(String(error));

/** Look up provisioning targets directly. Only rendering or manual resync needs the whole view. */
function committedHunt(
	snapshot: HuntSnapshot,
	view?: ReturnType<typeof projectPuzzlehuntView>
): PuzzlehuntSyncContext['puzzlehunt'] {
	return {
		guildId: snapshot.guildId,
		get rounds() {
			return (view ??= projectPuzzlehuntView(snapshot.document)).rounds;
		},
		get puzzles() {
			return (view ??= projectPuzzlehuntView(snapshot.document)).puzzles;
		},
		getRound(id) {
			const round = snapshot.document.nodes[id];
			if (round?.type !== 'round') {
				throw new HuntCommandError('not-found', 'Round not found.');
			}
			return round;
		},
	};
}

/**
 * Carries out the Discord and Google Sheets work recorded when a PostgreSQL hunt
 * changes. If someone adds a puzzle while the bot is offline, the worker can create
 * its channel and sheet when the bot comes back.
 * While online, PostgreSQL revision hints wake pending work for just the changed hunt.
 *
 * Committed changes to live models refresh affected channels, embeds and permissions
 * best-effort. An idle scan doesn't open a hunt just to repair its display.
 *
 * @remarks
 * Run only one active worker per database. Stop and drain the old worker before
 * starting its replacement. If an external operation succeeds but the bot stops
 * before recording the result, a retry can create a duplicate resource or message.
 *
 * @example
 * ```ts
 * const worker = createDurableIntegrationWorker({
 *     models: provider,
 *     documents: new PostgresPuzzlehuntStore(pool),
 *     integrations: new PostgresHuntIntegrationStore(pool),
 *     authorizedGuildIds: getRoutedGuildIds,
 *     getGuild: loadAuthorizedGuild,
 * });
 * await worker.start(); // Run the first pass, then schedule periodic passes.
 * // await worker.reconcile(); // Request an extra pass or join the one in progress.
 * await worker.stop(); // Drain the worker before closing the pool.
 * ```
 *
 * @privateRemarks
 * The hunt cursors only distribute work across bounded passes; they are
 * not delivery checkpoints. Restarting a scan from the beginning is safe because
 * job progress and event outcomes are stored in PostgreSQL, not in the cursors.
 */
export class DurableIntegrationWorker {
	private readonly huntCursors = new Map<string, string>();
	/** Only holds changes waiting to render, not a second cache of hunts. */
	private readonly renders = new Map<
		string,
		{ before: HuntSnapshot; after: HuntSnapshot }
	>();
	private unsubscribe?: () => void;
	private current: Promise<void> | undefined;
	private tail?: Promise<void>;
	private readonly queuedHunts = new Set<string>();
	private feed: Pick<PostgresHuntChangeFeed, 'start' | 'close'> | undefined;
	private timer: ReturnType<typeof setTimeout> | undefined;
	private running = false;
	private stopping = false;
	private readonly interval: number;
	private readonly hunts: number;
	private readonly jobs: number;
	private readonly events: number;
	private readonly retryBase: number;
	private readonly retryMax: number;

	private reportError<E extends keyof WorkerEvents>(
		level: 'warn' | 'error',
		event: E,
		fields: WorkerEvents[E],
		error: unknown,
		scope?: HuntScope
	): void {
		workerLog(level, event, fields, error);
		this.options.onError?.(asError(error), scope);
	}

	constructor(private readonly options: DurableIntegrationWorkerOptions) {
		const positive = (value: number, maximum = Number.MAX_SAFE_INTEGER) => {
			if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
				throw new Error(
					'Worker limits and intervals must be positive bounded integers.'
				);
			}
			return value;
		};
		this.interval = positive(options.intervalMs ?? 30000, 2147483647);
		this.hunts = positive(options.huntsPerGuild ?? 10, 1000);
		this.jobs = positive(options.jobsPerHunt ?? 50, 1000);
		this.events = positive(options.eventsPerHunt ?? 50, 1000);
		this.retryBase = positive(options.retryBaseMs ?? 30000);
		this.retryMax = positive(options.retryMaxMs ?? 3600000);
		this.observeModels();
	}

	/** Queue display work as soon as a live model observes a commit, including its first command. */
	private observeModels(): void {
		this.unsubscribe ??= this.options.models.subscribeCommitted(
			(before, after) => {
				if (
					this.stopping ||
					!this.options.authorizedGuildIds().includes(after.guildId)
				) {
					return;
				}
				const queued = this.renders.get(after.huntId);
				if (queued) {
					queued.after = after;
					return;
				}
				this.renders.set(after.huntId, { before, after });
				void this.enqueue(() => this.renderChanges(after.huntId)).catch(
					(error) =>
						this.reportError(
							'error',
							'worker.render_failed',
							{},
							error,
							{
								huntId: after.huntId,
								guildId: after.guildId,
							}
						)
				);
			}
		);
	}

	/** Await the first bounded catch-up pass, then schedule non-overlapping passes. */
	public async start(): Promise<void> {
		if (this.running) {
			return;
		}
		this.running = true;
		this.stopping = false;
		this.observeModels();
		try {
			this.feed = this.options.createChangeFeed?.((scope) =>
				this.wake(scope)
			);
			// Listen before scanning so a concurrent commit can't fall between the two.
			await this.feed?.start();
			if (this.stopping) {
				return;
			}
			await this.reconcile();
		} catch (error) {
			this.running = false;
			await this.feed?.close();
			throw error;
		}
		this.schedule();
	}

	private schedule(): void {
		if (!this.running) {
			return;
		}
		this.timer = setTimeout(() => {
			void this.reconcile()
				.catch((error) =>
					this.reportError('error', 'worker.pass_failed', {}, error)
				)
				.finally(() => this.schedule());
		}, this.interval);
	}

	/** Stops admission and settles in-flight external operations/checkpoints. */
	public async stop(): Promise<void> {
		this.running = false;
		this.stopping = true;
		this.unsubscribe?.();
		this.unsubscribe = undefined;
		this.renders.clear();
		if (this.timer !== undefined) {
			clearTimeout(this.timer);
		}
		try {
			await this.feed?.close();
		} finally {
			await this.tail;
		}
	}

	private enqueue(work: () => Promise<void>): Promise<void> {
		// Serialize hinted work with both manual and scheduled scans, even if the preceding pass failed.
		const next = (this.tail ?? Promise.resolve())
			.then(work, work)
			.finally(() => {
				if (this.tail === next) {
					this.tail = undefined;
				}
			});
		this.tail = next;
		return next;
	}

	private wake(scope: HuntScope): void {
		if (
			!this.running ||
			!this.options.authorizedGuildIds().includes(scope.guildId) ||
			this.queuedHunts.has(scope.huntId)
		) {
			return;
		}
		this.queuedHunts.add(scope.huntId);
		void this.enqueue(async () => {
			// A commit during this pass must be able to queue one follow-up.
			this.queuedHunts.delete(scope.huntId);
			if (!this.stopping) {
				await this.processHunt(scope);
			}
		}).catch((error) => {
			// A pre-deletion NOTIFY may reach the queue after the hunt is gone.
			if (
				error instanceof HuntCommandError &&
				error.code === 'not-found'
			) {
				return;
			}
			this.reportError('error', 'worker.pass_failed', {}, error, scope);
		});
	}

	/** A bounded one-shot pass; overlapping calls join the same pass. No hints/cache are required. */
	public reconcile(): Promise<void> {
		if (this.current) {
			return this.current;
		}
		if (this.stopping) {
			return Promise.reject(
				new Error(
					'Worker stopped; call start before reconciling again.'
				)
			);
		}
		this.current = this.enqueue(() => this.scan()).finally(() => {
			this.current = undefined;
		});
		return this.current;
	}

	/** Serialize explicit repairs with live updates; never discover or drain durable work here. */
	public resync(
		scope: HuntScope,
		guild: Guild,
		channelId?: string
	): Promise<void> {
		return this.enqueue(async () => {
			if (
				this.stopping ||
				guild.id !== scope.guildId ||
				!this.options.authorizedGuildIds().includes(guild.id)
			) {
				throw new ResyncError('Resync is disabled for this guild.');
			}
			const snapshot = await this.options.documents.readActive(guild.id);
			if (snapshot.huntId !== scope.huntId) {
				throw new ResyncError(
					'The active hunt changed; run /resync again.'
				);
			}
			await resyncHunt(this.context(snapshot, guild), guild, channelId);
		});
	}

	/** Don't delete a hunt underneath an in-flight provisioning or log delivery pass. */
	public deleteHunt(scope: HuntScope): Promise<void> {
		return this.enqueue(async () => {
			if (
				this.stopping ||
				!this.options.authorizedGuildIds().includes(scope.guildId)
			) {
				throw new HuntCommandError(
					'forbidden',
					'Hunt deletion is disabled for this guild.'
				);
			}
			await this.options.documents.deleteHunt(scope);
			this.renders.delete(scope.huntId);
		});
	}

	/** Include inactive hunts in authorized guilds: selecting a new hunt does not cancel existing work. */
	private async scan(): Promise<void> {
		const guilds = new Set(this.options.authorizedGuildIds());
		if (guilds.has('')) {
			throw new Error('Authorized guild IDs must not be empty.');
		}
		for (const guildId of guilds) {
			if (this.stopping) {
				break;
			}
			const scopes = await this.options.integrations.discover(
				guildId,
				this.huntCursors.get(guildId),
				this.hunts
			);
			for (const scope of scopes) {
				if (this.stopping) {
					break;
				}
				try {
					await this.processHunt(scope);
				} catch (error) {
					this.reportError(
						'error',
						'worker.pass_failed',
						{},
						error,
						scope
					);
				}
				this.huntCursors.set(guildId, scope.huntId);
			}
			if (scopes.length < this.hunts) {
				this.huntCursors.delete(guildId);
			}
		}
	}

	private retryDelay(attempts: number): number {
		return Math.min(
			this.retryMax,
			this.retryBase * 2 ** Math.min(attempts, 20)
		);
	}

	private context(
		snapshot: HuntSnapshot,
		guild: Guild,
		view?: ReturnType<typeof projectPuzzlehuntView>
	): PuzzlehuntSyncContext {
		const { googleFolderId, indexId, allPuzzlesRoleId } =
			snapshot.document.configuration;
		if (!googleFolderId || !indexId || !allPuzzlesRoleId) {
			throw new Error(
				'Hunt is not configured: googleFolderId, indexId and allPuzzlesRoleId are required.'
			);
		}
		if (
			guild.channels.cache.get(indexId)?.type !==
				ChannelType.GuildCategory ||
			!guild.roles.cache.has(allPuzzlesRoleId)
		) {
			throw new Error(
				'Configured index category or all-puzzles role is unavailable in this guild.'
			);
		}
		return {
			puzzlehunt: committedHunt(snapshot, view),
			address: { guildId: snapshot.guildId, huntId: snapshot.huntId },
			googleFolderId,
			indexId,
			allPuzzlesRoleId,
		};
	}

	private ancestorsReady(
		snapshot: HuntSnapshot,
		node: DocumentNode
	): boolean {
		let parentId = node.parentId;
		while (parentId !== undefined) {
			const parent = snapshot.document.nodes[parentId];
			if (!parent?.discord) {
				return false;
			}
			parentId = parent.parentId;
		}
		return true;
	}

	private async processHunt(scope: HuntScope): Promise<void> {
		// Routing can change while a hint is queued or a scan is discovering hunts.
		if (!this.options.authorizedGuildIds().includes(scope.guildId)) {
			return;
		}
		const jobs = await this.options.integrations.dueJobs(scope, this.jobs);
		let events = await this.options.integrations.dueEvents(
			scope,
			this.events
		);
		if (!jobs.length && !events.length) {
			return;
		}
		const guild = await this.options.getGuild(scope.guildId);
		if (guild.id !== scope.guildId) {
			throw new Error(
				'Discord guild does not match the authorized scope.'
			);
		}
		await this.processJobs(scope, guild, jobs);
		let processed = 0;
		while (events.length && !this.stopping) {
			for (const event of events) {
				if (this.stopping) {
					break;
				}
				await this.processEvent(scope, guild, event);
				processed++;
			}
			if (processed >= this.events || this.stopping) {
				break;
			}
			events = await this.options.integrations.dueEvents(
				scope,
				this.events - processed
			);
		}
	}

	private async processJobs(
		scope: HuntScope,
		guild: Guild,
		jobs: readonly IntegrationJob[]
	): Promise<void> {
		// A child job can use its parent's completion before the SSE notification arrives.
		const batch: { latest?: HuntSnapshot } = {};
		const run = async (pending: Iterable<IntegrationJob>) => {
			for (const job of pending) {
				if (this.stopping) {
					break;
				}
				await this.processJob(scope, guild, job, batch);
			}
		};
		// Keep Discord's parent-first order. Sheet runners share one iterator:
		// each takes the next independent job only after its last one finishes.
		const sheets = jobs.filter((job) => job.target === 'google');
		const pendingSheets = sheets.values();
		await settleSync([
			run(jobs.filter((job) => job.target === 'discord')),
			...Array.from(
				{ length: Math.min(maxConcurrentSheetJobs, sheets.length) },
				() => run(pendingSheets)
			),
		]);
	}

	/** Provision only work still needed in PostgreSQL; use the live hunt for names and ancestry. */
	private async processJob(
		scope: HuntScope,
		guild: Guild,
		job: IntegrationJob,
		batch: { latest?: HuntSnapshot }
	): Promise<void> {
		const attempt = await this.options.integrations.startJob(scope, job.id);
		if (!attempt) {
			return;
		}
		try {
			if (!attempt.needsProvisioning || job.hadAssociation) {
				await this.options.integrations.completeJob(scope, job.id);
				return;
			}
			const model = await this.options.models.getHuntModel(scope);
			const snapshot =
				batch.latest &&
				batch.latest.revision > model.committedSnapshot.revision
					? batch.latest
					: model.committedSnapshot;
			const node = snapshot.document.nodes[job.nodeId];
			if (!node || (job.target === 'google' && node.type !== 'puzzle')) {
				throw new Error(
					'The live hunt has not observed the node to provision yet.'
				);
			}
			if (
				job.target === 'discord'
					? node.discord
					: node.type === 'puzzle' && node.sheetId
			) {
				throw new Error(
					'The live hunt and provisioning job disagree about the current association.'
				);
			}
			const result = await this.provisionJob(
				scope,
				guild,
				job,
				snapshot,
				node
			);
			const completed = await this.options.integrations.completeJob(
				scope,
				job.id,
				result
			);
			if (
				!batch.latest ||
				completed.snapshot.revision > batch.latest.revision
			) {
				batch.latest = completed.snapshot;
			}
		} catch (error) {
			const failure = new Error(
				`${job.target} job ${job.id} (node ${job.nodeId}): ${
					asError(error).message
				}`,
				{ cause: error }
			);
			const fields: Attempt = {
				work:
					job.target === 'google'
						? 'google-sheet'
						: 'discord-resources',
				attempt: job.attempts + 1,
			};
			const delayMs = this.retryDelay(job.attempts);
			let outcome;
			try {
				outcome = await this.options.integrations.failJob(
					scope,
					job.id,
					failure.message,
					delayMs
				);
			} catch (storeError) {
				this.reportError(
					'error',
					'worker.outcome_record_failed',
					fields,
					failure,
					scope
				);
				throw storeError;
			}
			this.reportOutcome(outcome, scope, fields, delayMs, failure);
		}
	}

	private async provisionJob(
		scope: HuntScope,
		guild: Guild,
		job: IntegrationJob,
		snapshot: HuntSnapshot,
		node: DocumentNode
	): Promise<HuntIntegrationCommand> {
		const context = this.context(snapshot, guild);
		if (job.target === 'google') {
			let sheetId = job.confirmed.sheet;
			if (sheetId === undefined) {
				sheetId = await (this.options.createSheet ?? createGoogleSheet)(
					node.name,
					context.googleFolderId,
					{ timeout: 30000 }
				);
				await this.options.integrations.markResourceProvisioned(
					scope,
					job.id,
					'sheet',
					sheetId
				);
			}
			return {
				type: 'set-property',
				nodeId: node.id,
				property: 'sheetId',
				value: sheetId,
			};
		}

		if (!this.ancestorsReady(snapshot, node)) {
			throw new Error(
				'Waiting for committed ancestor Discord associations.'
			);
		}
		const ids = await provisionDiscordResources(context, guild, node, {
			existing: job.confirmed,
			onCreated: (resource, id) =>
				this.options.integrations.markResourceProvisioned(
					scope,
					job.id,
					resource,
					id
				),
		});
		return {
			type: 'set-property',
			nodeId: node.id,
			property: 'discord',
			value: {
				channelId: snowflake(ids.channel),
				roleId: snowflake(ids.role),
				...('indexChannel' in ids
					? { indexChannelId: snowflake(ids.indexChannel) }
					: {}),
			},
		};
	}

	/**
	 * Deliver the recorded change. A log is skipped after three recorded failures so
	 * later logs can proceed. Discord deletion retries independently and leaves Google Sheets intact.
	 */
	private async processEvent(
		scope: HuntScope,
		guild: Guild,
		item: IntegrationEvent
	): Promise<void> {
		try {
			const { event } = item.payload;
			let messageId: string | undefined;
			if (event.type === 'node-deleted') {
				await removeDiscordAssociation(guild, event.node);
			} else {
				const log = this.eventLog(item.payload);
				if (log !== undefined) {
					const channel = guild.channels.cache.get(log.channelId);
					if (!channel?.isTextBased()) {
						throw new Error(
							`Logging channel ${log.channelId} is unavailable.`
						);
					}
					messageId = (await channel.send(log.content)).id;
				}
			}
			await this.options.integrations.completeEvent(
				scope,
				item,
				messageId
			);
		} catch (error) {
			const failure = new Error(
				`Event ${item.commandId}/${item.ordinal}: ${
					asError(error).message
				}`,
				{ cause: error }
			);
			const fields: Attempt = {
				work:
					item.payload.event.type === 'node-deleted'
						? 'discord-delete'
						: 'discord-log',
				attempt: item.attempts + 1,
			};
			const delayMs = this.retryDelay(item.attempts);
			let outcome;
			try {
				outcome = await this.options.integrations.failEvent(
					scope,
					item,
					failure.message,
					delayMs
				);
			} catch (storeError) {
				this.reportError(
					'error',
					'worker.outcome_record_failed',
					fields,
					failure,
					scope
				);
				throw storeError;
			}
			this.reportOutcome(outcome, scope, fields, delayMs, failure);
		}
	}

	private reportOutcome(
		outcome: 'retry' | 'skipped' | 'inactive',
		scope: HuntScope,
		fields: Attempt,
		delayMs: number,
		failure: Error
	): void {
		switch (outcome) {
			case 'retry':
				this.reportError(
					'warn',
					'worker.retry_scheduled',
					{ ...fields, delayMs },
					failure,
					scope
				);
				break;
			case 'skipped':
				this.reportError(
					'error',
					'worker.event_skipped',
					fields,
					new Error(`${failure.message} (skipped after 3 failures)`, {
						cause: failure.cause,
					}),
					scope
				);
				break;
			case 'inactive':
				this.reportError(
					'warn',
					'worker.work_inactive',
					fields,
					failure,
					scope
				);
				break;
		}
	}

	private eventLog({
		event,
		configuration,
		parentName,
	}: IntegrationEvent['payload']):
		| { channelId: string; content: string }
		| undefined {
		const channels = configuration.loggingChannelIds;
		if (!channels) {
			return undefined;
		}
		switch (event.type) {
			case 'node-added': {
				if (event.node.type !== 'puzzle') {
					return undefined;
				}
				return {
					channelId: channels.puzzleAdd,
					content: puzzleAddedMessage(
						parentName ?? 'unknown round',
						event.node.name
					),
				};
			}
			case 'puzzle-solved':
				return event.node.answer === undefined
					? undefined
					: {
							channelId: channels.puzzleSolve,
							content: puzzleSolvedMessage(
								event.node.name,
								event.node.answer
							),
					  };
			case 'puzzle-status-updated':
				return {
					channelId: channels.puzzleStatusUpdate,
					content: puzzleStatusMessage(
						event.node.name,
						event.node.status
					),
				};
			case 'node-deleted':
				return undefined;
		}
	}

	/** Render live edits from one committed view; provisioning and historical logs are separate. */
	private async renderChanges(huntId: string): Promise<void> {
		const queued = this.renders.get(huntId);
		this.renders.delete(huntId);
		if (!queued || this.stopping) {
			return;
		}
		const { before, after } = queued;
		const scope = { huntId, guildId: after.guildId };
		if (!this.options.authorizedGuildIds().includes(scope.guildId)) {
			return;
		}
		const view = projectPuzzlehuntView(after.document);
		const work = calculateChangeWork(
			diffPuzzlehuntViews(projectPuzzlehuntView(before.document), view)
		);
		const channels = new Set(work.channelsToSync.map((node) => node.id));
		const roles = new Set(work.rolesToSync.map((node) => node.id));
		const nodes = [...new Set([...channels, ...roles])]
			.map((id) => after.document.nodes[id])
			.filter(
				(node) => node?.discord && this.ancestorsReady(after, node)
			);
		if (!nodes.length) {
			return;
		}
		const guild = await this.options.getGuild(scope.guildId);
		if (guild.id !== scope.guildId) {
			throw new Error(
				'Discord guild does not match the authorized scope.'
			);
		}
		const current = this.context(after, guild, view);
		const counts = createSyncUpdateCounts();
		current.recordUpdate = (kind) => {
			counts[kind]++;
		};
		for (const node of nodes) {
			if (this.stopping) {
				break;
			}
			const id = node.id;
			try {
				if (channels.has(id) && roles.has(id)) {
					await syncCurrentNode(current, guild, node);
				} else if (channels.has(id)) {
					await syncChannel(current, guild, node);
				} else {
					await syncRoles(current, guild, node);
				}
			} catch (error) {
				this.reportError(
					'error',
					'worker.render_failed',
					{},
					new Error(
						`Reconciliation for node ${id}: ${
							asError(error).message
						}`,
						{ cause: error }
					),
					scope
				);
			}
		}
		if (Object.values(counts).some((count) => count > 0)) {
			workerLog('info', 'discord.sync_summary', {
				huntId,
				fromRevision: before.revision,
				revision: after.revision,
				...counts,
			});
		}
	}
}

export function createDurableIntegrationWorker(
	options: DurableIntegrationWorkerOptions
): DurableIntegrationWorker {
	return new DurableIntegrationWorker(options);
}
