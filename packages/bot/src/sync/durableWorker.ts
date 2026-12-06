import { ChannelType, type Guild } from 'discord.js';
import {
	diffPuzzlehuntViews,
	PuzzlehuntModel,
	type PuzzlehuntView,
} from '@belle-puzzles/puzzlehunt-model/model';
import {
	HuntCommandError,
	snowflake,
	type DocumentNode,
	type HuntDocumentClient,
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
import {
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

/** Configures the worker's dependencies, the guilds it serves, and how much work each pass performs. */
export interface DurableIntegrationWorkerOptions {
	/** Stores pending work and its outcomes. Keep its database pool open until the worker stops. */
	readonly integrations: PostgresHuntIntegrationStore;
	/** Supplies committed hunt snapshots from the same database, not optimistic client state. */
	readonly documents: HuntDocumentClient &
		Pick<
			PostgresPuzzlehuntStore,
			'readActive' | 'readRevision' | 'deleteInactive'
		>;
	/** Returns the currently routed Discord guilds whose hunts the worker may process, including inactive hunts. */
	readonly authorizedGuildIds: () => readonly string[];
	/** Returns the authorized guild with its role and channel caches populated. */
	readonly getGuild: (guildId: string) => Guild | Promise<Guild>;
	/** Receives worker errors and, when the error is specific to a hunt, its scope. */
	readonly onError: (error: Error, scope?: HuntScope) => void;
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

/**
 * Carries out the Discord and Google Sheets work recorded when a PostgreSQL hunt
 * changes. If someone adds a puzzle while the bot is offline, the worker can create
 * its channel and sheet when the bot comes back.
 * While online, PostgreSQL revision hints wake pending work for just the changed hunt.
 *
 * Changes between observed revisions refresh affected channels, embeds and permissions
 * best-effort. There is no background drift repair or durable embed delivery.
 *
 * @remarks
 * Run only one active worker per database. Stop and drain the old worker before
 * starting its replacement. If an external operation succeeds but the bot stops
 * before recording the result, a retry can create a duplicate resource or message.
 *
 * @example
 * ```ts
 * const worker = createDurableIntegrationWorker({
 *     documents: new PostgresPuzzlehuntStore(pool),
 *     integrations: new PostgresHuntIntegrationStore(pool),
 *     authorizedGuildIds: getRoutedGuildIds,
 *     getGuild: loadAuthorizedGuild,
 *     onError: (error, scope) => console.error(scope, error),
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
	/** Last observed committed views; also retain old parents across coalesced notifications. */
	private readonly lastViews = new Map<
		string,
		{ revision: number; view: PuzzlehuntView }
	>();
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
	}

	/** Await the first bounded catch-up pass, then schedule non-overlapping passes. */
	public async start(): Promise<void> {
		if (this.running) return;
		this.running = true;
		this.stopping = false;
		try {
			this.feed = this.options.createChangeFeed?.((scope) =>
				this.wake(scope)
			);
			// Listen before scanning so a concurrent commit can't fall between the two.
			await this.feed?.start();
			if (this.stopping) return;
			await this.reconcile();
		} catch (error) {
			this.running = false;
			await this.feed?.close();
			throw error;
		}
		this.schedule();
	}

	private schedule(): void {
		if (!this.running) return;
		this.timer = setTimeout(() => {
			void this.reconcile()
				.catch((error) => this.options.onError(asError(error)))
				.finally(() => this.schedule());
		}, this.interval);
	}

	/** Stops admission and settles in-flight external operations/checkpoints. */
	public async stop(): Promise<void> {
		this.running = false;
		this.stopping = true;
		if (this.timer !== undefined) clearTimeout(this.timer);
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
				if (this.tail === next) this.tail = undefined;
			});
		this.tail = next;
		return next;
	}

	private wake(scope: HuntScope): void {
		if (
			!this.running ||
			!this.options.authorizedGuildIds().includes(scope.guildId) ||
			this.queuedHunts.has(scope.huntId)
		)
			return;
		this.queuedHunts.add(scope.huntId);
		void this.enqueue(async () => {
			// A commit during this pass must be able to queue one follow-up.
			this.queuedHunts.delete(scope.huntId);
			if (!this.stopping) await this.processHunt(scope);
		}).catch((error) => {
			// A pre-deletion NOTIFY may reach the queue after the hunt is gone.
			if (error instanceof HuntCommandError && error.code === 'not-found')
				return;
			this.options.onError(asError(error), scope);
		});
	}

	/** A bounded one-shot pass; overlapping calls join the same pass. No hints/cache are required. */
	public reconcile(): Promise<void> {
		if (this.current) return this.current;
		if (this.stopping)
			return Promise.reject(
				new Error(
					'Worker stopped; call start before reconciling again.'
				)
			);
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
			)
				throw new ResyncError('Resync is disabled for this guild.');
			const snapshot = await this.options.documents.readActive(guild.id);
			if (snapshot.huntId !== scope.huntId)
				throw new ResyncError(
					'The active hunt changed; run /resync again.'
				);
			await resyncHunt(this.context(snapshot, guild), guild, channelId);
		});
	}

	/** Don't delete a hunt underneath an in-flight provisioning or log delivery pass. */
	public deleteInactive(scope: HuntScope): Promise<void> {
		return this.enqueue(async () => {
			if (
				this.stopping ||
				!this.options.authorizedGuildIds().includes(scope.guildId)
			)
				throw new HuntCommandError(
					'forbidden',
					'Hunt deletion is disabled for this guild.'
				);
			await this.options.documents.deleteInactive(scope);
			this.lastViews.delete(scope.huntId);
		});
	}

	/** Include inactive hunts in authorized guilds: selecting a new hunt does not cancel existing work. */
	private async scan(): Promise<void> {
		const guilds = new Set(this.options.authorizedGuildIds());
		if (guilds.has(''))
			throw new Error('Authorized guild IDs must not be empty.');
		for (const guildId of guilds) {
			if (this.stopping) break;
			const scopes = await this.options.integrations.discover(
				guildId,
				this.huntCursors.get(guildId),
				this.hunts
			);
			for (const scope of scopes) {
				if (this.stopping) break;
				try {
					await this.processHunt(scope);
				} catch (error) {
					this.options.onError(asError(error), scope);
				}
				this.huntCursors.set(guildId, scope.huntId);
			}
			if (scopes.length < this.hunts) this.huntCursors.delete(guildId);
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
		guild: Guild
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
			puzzlehunt: new PuzzlehuntModel(this.options.documents, snapshot),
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
			if (!parent?.discord) return false;
			parentId = parent.parentId;
		}
		return true;
	}

	private async processHunt(scope: HuntScope): Promise<void> {
		// Routing can change while a hint is queued or a scan is discovering hunts.
		if (!this.options.authorizedGuildIds().includes(scope.guildId)) return;
		const jobs = await this.options.integrations.dueJobs(scope, this.jobs);
		let events = await this.options.integrations.dueEvents(
			scope,
			this.events
		);
		const idle = !jobs.length && !events.length;
		const previous = this.lastViews.get(scope.huntId);
		if (
			idle &&
			previous &&
			(await this.options.documents.readRevision(scope)) === previous.revision
		)
			return;

		// Baseline BEFORE provisioning, even on a cold hint. Only associations
		// created by this pass (and other actual edits) need initial rendering.
		const snapshot = await this.options.documents.read(scope);
		if (!previous) {
			this.lastViews.set(scope.huntId, {
				revision: snapshot.revision,
				view: new PuzzlehuntModel(this.options.documents, snapshot)
					.view,
			});
			if (idle) return;
		}
		const guild = await this.options.getGuild(scope.guildId);
		if (guild.id !== scope.guildId)
			throw new Error(
				'Discord guild does not match the authorized scope.'
			);
		await this.processJobs(scope, guild, jobs);
		let processed = 0;
		while (events.length && !this.stopping) {
			for (const event of events) {
				if (this.stopping) break;
				await this.processEvent(scope, guild, event);
				processed++;
			}
			if (processed >= this.events || this.stopping) break;
			events = await this.options.integrations.dueEvents(
				scope,
				this.events - processed
			);
		}
		if (!this.stopping)
			await this.reconcileNodes(
				scope,
				guild,
				jobs.length
					? await this.options.documents.read(scope)
					: snapshot
			);
	}

	private async processJobs(
		scope: HuntScope,
		guild: Guild,
		jobs: readonly IntegrationJob[]
	): Promise<void> {
		const run = async (pending: Iterable<IntegrationJob>) => {
			for (const job of pending) {
				if (this.stopping) break;
				await this.processJob(scope, guild, job);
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

	/** Read the committed node before provisioning so a retry respects deletions and manual associations. */
	private async processJob(
		scope: HuntScope,
		guild: Guild,
		job: IntegrationJob
	): Promise<void> {
		if (!(await this.options.integrations.startJob(scope, job.id))) return;
		try {
			const snapshot = await this.options.documents.read(scope);
			const node = snapshot.document.nodes[job.nodeId];
			const existing =
				node &&
				(job.target === 'discord'
					? node.discord
					: node.type === 'puzzle' && node.sheetId);
			if (
				!node ||
				existing ||
				job.hadAssociation ||
				(job.target === 'google' && node.type !== 'puzzle')
			) {
				await this.options.integrations.completeJob(scope, job.id);
				return;
			}
			const result = await this.provisionJob(
				scope,
				guild,
				job,
				snapshot,
				node
			);
			await this.options.integrations.completeJob(scope, job.id, result);
		} catch (error) {
			const message = `${job.target} job ${job.id} (node ${
				job.nodeId
			}): ${asError(error).message}`;
			this.options.onError(new Error(message, { cause: error }), scope);
			await this.options.integrations.failJob(
				scope,
				job.id,
				message,
				this.retryDelay(job.attempts)
			);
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
		const current =
			node.type === 'round'
				? context.puzzlehunt.getRound(node.id)
				: context.puzzlehunt.getPuzzle(node.id);
		const ids = await provisionDiscordResources(context, guild, current, {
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
					if (!channel?.isTextBased())
						throw new Error(
							`Logging channel ${log.channelId} is unavailable.`
						);
					messageId = (await channel.send(log.content)).id;
				}
			}
			await this.options.integrations.completeEvent(
				scope,
				item,
				messageId
			);
		} catch (error) {
			const message = `Event ${item.commandId}/${item.ordinal}: ${
				asError(error).message
			}`;
			const skipped = await this.options.integrations.failEvent(
				scope,
				item,
				message,
				this.retryDelay(item.attempts)
			);
			this.options.onError(
				new Error(
					skipped ? `${message} (skipped after 3 failures)` : message,
					{ cause: error }
				),
				scope
			);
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
		if (!channels) return undefined;
		switch (event.type) {
			case 'node-added': {
				if (event.node.type !== 'puzzle') return undefined;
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

	/** Repair existing Discord resources without provisioning missing ones or replaying historical logs. */
	private async reconcileNodes(
		scope: HuntScope,
		guild: Guild,
		snapshot: HuntSnapshot
	): Promise<void> {
		const previous = this.lastViews.get(scope.huntId)!;
		if (previous.revision === snapshot.revision) return;
		const view = new PuzzlehuntModel(this.options.documents, snapshot).view;
		const work = calculateChangeWork(
			diffPuzzlehuntViews(previous.view, view)
		);
		this.lastViews.set(scope.huntId, { revision: snapshot.revision, view });
		const channels = new Set(work.channelsToSync.map((node) => node.id));
		const roles = new Set(work.rolesToSync.map((node) => node.id));
		for (const id of new Set([...channels, ...roles])) {
			if (this.stopping) break;
			try {
				const fresh = await this.options.documents.read(scope);
				const node = fresh.document.nodes[id];
				if (!node?.discord || !this.ancestorsReady(fresh, node))
					continue;
				const current = this.context(fresh, guild);
				const obj =
					node.type === 'round'
						? current.puzzlehunt.getRound(id)
						: current.puzzlehunt.getPuzzle(id);
				if (channels.has(id) && roles.has(id))
					await syncCurrentNode(current, guild, obj);
				else if (channels.has(id))
					await syncChannel(current, guild, obj);
				else await syncRoles(current, guild, obj);
			} catch (error) {
				this.options.onError(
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
	}
}

export function createDurableIntegrationWorker(
	options: DurableIntegrationWorkerOptions
): DurableIntegrationWorker {
	return new DurableIntegrationWorker(options);
}
