import {
	PuzzlehuntModel,
	type IPuzzlehunt,
} from '@belle-puzzles/puzzlehunt-model/model';
import {
	HuntCommandError,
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

/** Owns one cached document model per guild and hunt, including its pending writes. */
export interface IPuzzlehuntProvider {
	getPuzzlehunt(scope: HuntScope): Promise<IPuzzlehunt>;
	/** Read-only callers can inspect committed state without settling an uncertain write. */
	getActivePuzzlehunt(guildId: string): Promise<PuzzlehuntModel>;
	/** Drop the selection, not the fixed-scope model or any of its pending commands. */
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

	override dispatch(command: HuntCommand): string {
		// A command may still hold a reference after its owner has been evicted.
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

/** Let every hunt finish its writes before reporting any shutdown failures. */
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
	/** Guild -> hunt key, or the lookup currently resolving that key. */
	private readonly active = new Map<string, string | Promise<HuntSnapshot>>();

	constructor(
		private readonly documents: Documents,
		private readonly onError: (error: Error, scope: HuntScope) => void
	) {}

	private ensureOpen(): void {
		if (this.closing)
			throw new Error('Puzzlehunt provider is shutting down.');
	}

	/** Only caller access renews the idle timer; background SSE traffic does not. */
	private touchCachedHunt(key: string): BotDocumentModel | undefined {
		const hunt = this.hunts.get(key);
		hunt?.timeout.refresh();
		return hunt?.model;
	}

	/** Release the model and its stream without disturbing a newer active selection. */
	private evict({ model, stream, timeout }: CachedHunt): void {
		if (model.retired) return;
		model.retired = true;
		const scope = model.committedSnapshot;
		const key = keyOf(scope);
		this.hunts.delete(key);
		if (this.active.get(scope.guildId) === key)
			this.active.delete(scope.guildId);
		clearTimeout(timeout);
		stream?.close();
		this.documents.forgetSnapshot?.({
			guildId: scope.guildId,
			huntId: scope.huntId,
		});
	}

	/** Concurrent callers share one load and subscription for this guild/hunt pair. */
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

	/** In-flight loads count toward capacity. Never evict a model that still owns a write. */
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

	/** Reuse the snapshot from active-hunt discovery rather than reading the hunt twice. */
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

	/** Defer idle eviction while the model owns an unacknowledged command ID. */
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

	/** Let SSE recover from transient errors. Close a credential-paused stream so the next load can reopen it. */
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
	 * A stopped stream is no longer live. The command caller handles write errors;
	 * eviction only needs to know whether the model still owns an unsettled write.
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
		for (;;) {
			this.ensureOpen();
			const active = this.active.get(guildId);
			if (typeof active === 'string') {
				const cached = this.touchCachedHunt(active);
				if (cached) return cached;
			}
			const lookup =
				typeof active === 'object'
					? active
					: this.documents.readActive(guildId);
			this.active.set(guildId, lookup);
			const selected = await this.openCurrentSelection(guildId, lookup);
			if (selected) return selected;
		}
	}

	/** Publish only if this lookup still owns the guild selection. Otherwise retry
	 * against the active map: the guild switched or another caller installed the model. */
	private async openCurrentSelection(
		guildId: string,
		lookup: Promise<HuntSnapshot>
	): Promise<BotDocumentModel | undefined> {
		try {
			const snapshot = await lookup;
			if (this.active.get(guildId) !== lookup) return;
			if (snapshot.guildId !== guildId)
				throw new HuntCommandError(
					'conflict',
					'Active hunt returned a different guild.'
				);
			const model = await this.open(snapshot, snapshot);
			if (this.active.get(guildId) !== lookup) return;
			if (model.retired)
				throw new Error('Active hunt model is no longer available.');
			this.active.set(guildId, keyOf(snapshot));
			return model;
		} catch (error) {
			if (this.active.get(guildId) === lookup)
				this.active.delete(guildId);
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
