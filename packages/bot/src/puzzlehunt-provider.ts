import {
	PuzzlehuntModel,
	type IPuzzlehunt,
} from '@belle-puzzles/puzzlehunt-model/model';
import {
	HuntCommandError,
	snowflake,
	type HuntCollectionClient,
	type HuntCommand,
	type HuntDocumentClient,
	type HuntScope,
	type HuntSnapshot,
} from '@belle-puzzles/puzzlehunt-model/document';
import {
	HuntActiveGuildMismatchError,
	HuntHttpError,
	HuntWatchCredentialError,
	type HttpHuntDocumentClient,
	type HuntChangeSubscription,
} from '@belle-puzzles/puzzlehunt-model/http';
import { LruCache } from '@belle-puzzles/puzzlehunt-model/lruCache';

type Documents = HuntDocumentClient &
	Pick<HuntCollectionClient, 'readActive'> &
	Partial<Pick<HttpHuntDocumentClient, 'syncModel' | 'forgetSnapshot'>>;

const MAX_ENTRIES = 16;
const IDLE_MS = 15 * 60 * 1000;

/**
 * Keep hunt models live so website polls and bot commands can reuse them.
 */
export interface IPuzzlehuntProvider {
	getPuzzlehunt(scope: HuntScope): Promise<IPuzzlehunt>;
	/**
	 * Get the model for the guild's active hunt. Website polls can read its metadata
	 * without waiting for pending commands.
	 */
	getActivePuzzlehunt(guildId: string): Promise<PuzzlehuntModel>;
	/**
	 * Look up the guild's active hunt again on the next request without closing the
	 * previous hunt. Omit the guild ID to invalidate all active selections.
	 */
	invalidateActive(guildId?: string): void;
	close?(): Promise<void>;
}

export class PendingPostgresWriteError extends Error {
	// TODO: Design operator-facing recovery if real incidents show what's needed.
	constructor(huntId: string, commandIds: string[], cause: unknown) {
		super(
			`Write settlement is uncertain for hunt ${huntId}. Do not repeat the original mutation. ` +
				`Inspect database state and bot logs. Pending command IDs: ` +
				commandIds.join(', '),
			{ cause }
		);
	}
}

class BotDocumentModel extends PuzzlehuntModel {
	retired = false;
	/** The guild lookup to invalidate if this model is evicted while still active. */
	activeSelection?: Promise<string>;

	override dispatch(command: HuntCommand): string {
		// A command started before eviction must not write through the old model.
		if (this.retired)
			throw new Error('Puzzlehunt model is no longer cached.');
		return super.dispatch(command);
	}

	override async flush(): Promise<void> {
		try {
			await super.flush();
		} catch (error) {
			const pending = this.pendingChanges;
			if (pending.some((change) => change.status === 'uncertain')) {
				throw new PendingPostgresWriteError(
					this.committedSnapshot.huntId,
					pending.map((change) => change.request.commandId),
					error
				);
			}
			throw error;
		}
	}
}

interface CachedHunt {
	model: BotDocumentModel;
	stream?: HuntChangeSubscription;
	timeout: NodeJS.Timeout;
}

function keyOf(scope: HuntScope): string {
	return `${scope.guildId}:${scope.huntId}`;
}

/**
 * Flush all hunts with {@link BotDocumentModel.flush}, and surface all failures using an aggregate error.
 */
async function flushHunts(hunts: readonly CachedHunt[]): Promise<void> {
	const results = await Promise.allSettled(
		hunts.map(({ model }) => model.flush())
	);
	const failures = results.filter((result) => result.status === 'rejected');
	if (failures.length)
		throw new AggregateError(
			failures.map((result) => result.reason),
			'Some hunts failed to settle during shutdown.'
		);
}

class PuzzlehuntProvider implements IPuzzlehuntProvider {
	private closing?: Promise<void>;
	private readonly hunts = new LruCache<string, CachedHunt>(MAX_ENTRIES);
	private readonly loading = new Map<string, Promise<BotDocumentModel>>();
	/** Each guild's active hunt ID, shared by website polls and bot commands. */
	private readonly active = new Map<string, Promise<string>>();

	constructor(
		private readonly documents: Documents,
		private readonly onError: (error: Error, scope: HuntScope) => void
	) {}

	private ensureOpen(): void {
		if (this.closing)
			throw new Error('Puzzlehunt provider is shutting down.');
	}

	/**
	 * Refresh the idle timer for the cached hunt identified by the given key.
	 * @returns a cached hunt model if it exists, otherwise undefined.
	 */
	private touchCachedHunt(key: string): BotDocumentModel | undefined {
		const hunt = this.hunts.get(key);
		hunt?.timeout.refresh();
		return hunt?.model;
	}

	/**
	 * Evict a hunt from the cache. This cleans up all associated resources.
	 */
	private evict({ model, stream, timeout }: CachedHunt): void {
		if (model.retired) return;
		model.retired = true;
		const scope = model.committedSnapshot;
		this.hunts.delete(keyOf(scope));
		if (
			model.activeSelection &&
			this.active.get(scope.guildId) === model.activeSelection
		)
			this.active.delete(scope.guildId);
		clearTimeout(timeout);
		stream?.close();
		this.documents.forgetSnapshot?.({
			guildId: scope.guildId,
			huntId: scope.huntId,
		});
	}

	/**
	 * Open the given hunt, reusing the same model if it is already cached or being loaded.
	 */
	private async open(
		scope: HuntScope,
		seed?: HuntSnapshot
	): Promise<BotDocumentModel> {
		this.ensureOpen();
		const key = keyOf(scope);
		const cached = this.touchCachedHunt(key);
		if (cached) return cached;
		const pending = this.loading.get(key);
		if (pending) return pending;
		this.makeRoomForLoad();
		const load = this.loadHunt(scope, seed).finally(() =>
			this.loading.delete(key)
		);
		this.loading.set(key, load);
		return load;
	}

	/**
	 * Free a cache slot if needed by evicting the least recently used hunt without pending changes.
	 * @throws if the cache is full and every hunt is still loading or saving changes.
	 */
	private makeRoomForLoad(): void {
		if (this.hunts.size + this.loading.size < MAX_ENTRIES) return;
		const oldest = [...this.hunts.values()].find(
			(hunt) => !hunt.model.isPending
		);
		if (!oldest)
			throw new Error(
				'Puzzlehunt cache is full of busy or unsettled hunts.'
			);
		this.evict(oldest);
	}

	/**
	 * Load a hunt into the cache and keep it up to date.
	 * @param seed - a snapshot the caller already has, to avoid reading the hunt again.
	 */
	private async loadHunt(
		scope: HuntScope,
		seed?: HuntSnapshot
	): Promise<BotDocumentModel> {
		const snapshot = await (seed ?? this.documents.read(scope));
		this.ensureOpen();
		if (keyOf(snapshot) !== keyOf(scope))
			throw new Error('Puzzlehunt read returned a different scope.');

		const model = new BotDocumentModel(this.documents, snapshot);
		const stream = this.subscribeToChanges(model);
		const hunt: CachedHunt = {
			model,
			stream,
			timeout: setTimeout(
				() => this.expireIdleHunt(hunt),
				IDLE_MS
			).unref(),
		};
		this.hunts.set(keyOf(scope), hunt);
		if (stream) void this.retireWhenStreamEnds(hunt, stream);
		return model;
	}

	/**
	 * Evict an unused hunt, or give it more time if it still has pending changes.
	 */
	private expireIdleHunt(hunt: CachedHunt): void {
		if (hunt.model.isPending) hunt.timeout.refresh();
		else this.evict(hunt);
	}

	private reportSyncError(
		{ guildId, huntId }: HuntScope,
		error: unknown
	): void {
		this.onError(
			error instanceof Error ? error : new Error(String(error)),
			{ guildId, huntId }
		);
	}

	/**
	 * Subscribe the model to changes from the puzzlehunt service.
	 * @returns the subscription, or undefined if the document client does not support live updates.
	 */
	private subscribeToChanges(
		model: BotDocumentModel
	): HuntChangeSubscription | undefined {
		const stream = this.documents.syncModel?.(model, {
			onError: (error) => {
				this.reportSyncError(model.committedSnapshot, error);
				if (
					error instanceof HuntWatchCredentialError ||
					(error instanceof HuntHttpError && error.status === 401)
				)
					stream?.close();
			},
		});
		return stream;
	}

	/**
	 * Evict a hunt when it stops receiving live updates so the next caller can reopen it.
	 * Keep the model if a write still needs confirmation.
	 */
	private async retireWhenStreamEnds(
		hunt: CachedHunt,
		stream: HuntChangeSubscription
	): Promise<void> {
		try {
			await stream.done;
		} catch (error) {
			this.reportSyncError(hunt.model.committedSnapshot, error);
		}
		if (hunt.model.isPending)
			await Promise.allSettled([hunt.model.flush()]);
		if (!hunt.model.isPending) this.evict(hunt);
	}

	public async getPuzzlehunt(scope: HuntScope): Promise<IPuzzlehunt> {
		const model = await this.open(scope);
		if (model.isPending) await model.flush();
		return model;
	}

	public async getActivePuzzlehunt(
		guildId: string
	): Promise<PuzzlehuntModel> {
		this.ensureOpen();
		const huntId = await (
			this.active.get(guildId) ?? this.discoverActiveHunt(guildId)
		);
		return this.open({ guildId: snowflake(guildId), huntId });
	}

	/** Share one lookup until the guild switches hunts, the model is evicted, or the lookup fails. */
	private discoverActiveHunt(guildId: string): Promise<string> {
		const selection: Promise<string> = this.openActiveHunt(guildId)
			.then((model) => {
				if (model.retired)
					throw new Error('Active hunt model is no longer available.');
				if (this.active.get(guildId) === selection)
					model.activeSelection = selection;
				return model.committedSnapshot.huntId;
			})
			.catch((error: unknown) => {
				if (this.active.get(guildId) === selection)
					this.active.delete(guildId);
				throw error;
			});
		this.active.set(guildId, selection);
		return selection;
	}

	/**
	 * Look up the guild's active hunt and reuse the returned snapshot to open its model.
	 */
	private async openActiveHunt(guildId: string): Promise<BotDocumentModel> {
		try {
			const snapshot = await this.documents.readActive(guildId);
			if (snapshot.guildId !== guildId)
				throw new HuntCommandError(
					'conflict',
					'Active hunt returned a different guild.'
				);
			return await this.open(snapshot, snapshot);
		} catch (error) {
			if (error instanceof HuntActiveGuildMismatchError)
				throw new HuntCommandError('conflict', error.message);
			throw error;
		}
	}

	public invalidateActive(guildId?: string): void {
		if (guildId === undefined) this.active.clear();
		else this.active.delete(guildId);
	}

	public close(): Promise<void> {
		return (this.closing ??= this.shutdown());
	}

	private async shutdown(): Promise<void> {
		const hunts = [...this.hunts.values()];
		const pending = [...this.active.values(), ...this.loading.values()];
		this.active.clear();
		for (const hunt of hunts) this.evict(hunt);
		await Promise.allSettled([
			...pending,
			...hunts.map((h) => h.stream?.done),
		]);
		await flushHunts(hunts);
	}
}

export function createPuzzlehuntProvider(
	documents: Documents,
	onError: (error: Error, scope: HuntScope) => void = console.error
): IPuzzlehuntProvider {
	return new PuzzlehuntProvider(documents, onError);
}
