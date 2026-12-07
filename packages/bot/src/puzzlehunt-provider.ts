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

	private cached(key: string): BotDocumentModel | undefined {
		const hunt = this.hunts.get(key);
		hunt?.timeout.refresh();
		return hunt?.model;
	}

	private remove({ model, stream, timeout }: CachedHunt): void {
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

	private async open(
		scope: HuntScope,
		seed?: HuntSnapshot
	): Promise<BotDocumentModel> {
		this.ensureOpen();
		const key = keyOf(scope);
		const cached = this.cached(key);
		if (cached) return cached;
		const pending = this.loading.get(key);
		if (pending) return pending;
		if (this.hunts.size + this.loading.size >= MAX_ENTRIES) {
			const oldest = [...this.hunts.values()].find(
				(hunt) => !hunt.model.isPending
			);
			if (!oldest)
				throw new Error(
					'Puzzlehunt cache is full of busy or unsettled hunts.'
				);
			this.remove(oldest);
		}
		const load = (seed ? Promise.resolve(seed) : this.documents.read(scope))
			.then((snapshot) => {
				this.ensureOpen();
				if (keyOf(snapshot) !== key)
					throw new Error(
						'Puzzlehunt read returned a different scope.'
					);
				return this.cache(snapshot);
			})
			.finally(() => this.loading.delete(key));
		this.loading.set(key, load);
		return load;
	}

	private cache(snapshot: HuntSnapshot): BotDocumentModel {
		const model = new BotDocumentModel(this.documents, snapshot);
		const { guildId, huntId } = snapshot;
		const report = (error: unknown) =>
			this.onError(
				error instanceof Error ? error : new Error(String(error)),
				{ guildId, huntId }
			);
		const stream = this.documents.syncModel?.(model, {
			onError: (error) => {
				report(error);
				if (
					error instanceof HuntWatchCredentialError ||
					(error instanceof HuntHttpError && error.status === 401)
				)
					stream?.close();
			},
		});
		// A model with an unacknowledged write must retain its command ID.
		const timeout = setTimeout(() => {
			if (model.isPending) timeout.refresh();
			else this.remove(hunt);
		}, IDLE_MS).unref();
		const hunt = { model, timeout, stream };
		this.hunts.set(keyOf(snapshot), hunt);
		const stopped = () => {
			if (model.isPending) {
				const removeIfSettled = () => {
					if (!model.isPending) this.remove(hunt);
				};
				void model.flush().then(removeIfSettled, removeIfSettled);
			} else this.remove(hunt);
		};
		void stream?.done.then(stopped, (error) => {
			report(error);
			stopped();
		});
		return model;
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
				const cached = this.cached(active);
				if (cached) return cached;
			}
			const lookup =
				typeof active === 'object'
					? active
					: this.documents.readActive(guildId);
			this.active.set(guildId, lookup);
			try {
				const snapshot = await lookup;
				// A concurrent switch must not reinstall the old guild selection.
				if (this.active.get(guildId) !== lookup) continue;
				if (snapshot.guildId !== guildId)
					throw new HuntCommandError(
						'conflict',
						'Active hunt returned a different guild.'
					);
				const model = await this.open(snapshot, snapshot);
				if (this.active.get(guildId) !== lookup) continue;
				if (model.retired)
					throw new Error(
						'Active hunt model is no longer available.'
					);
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
		for (const hunt of hunts) this.remove(hunt);
		await Promise.allSettled([
			...pending,
			...hunts.map((h) => h.stream?.done),
		]);
		const results = await Promise.allSettled(
			hunts.map((h) => h.model.flush())
		);
		const failures = results.filter(
			(result) => result.status === 'rejected'
		);
		if (failures.length)
			throw new AggregateError(
				failures.map((result) => result.reason),
				'Some hunts failed to settle during shutdown.'
			);
	}
}

export function createPuzzlehuntProvider(
	documents: Documents,
	onError: (error: Error, scope: HuntScope) => void = console.error
): IPuzzlehuntProvider {
	return new PuzzlehuntProvider(documents, onError);
}
