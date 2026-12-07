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

interface Entry {
	key: string;
	scope: HuntScope;
	loading?: Promise<BotDocumentModel>;
	model?: BotDocumentModel;
	stream?: HuntChangeSubscription;
	timer?: ReturnType<typeof setTimeout>;
	unsubscribe?: () => void;
	users: number;
	idle: boolean;
	syncStopped?: boolean;
}

interface ActiveRead {
	invalidated: boolean;
	result?: Promise<PuzzlehuntModel>;
}

class PuzzlehuntProvider implements IPuzzlehuntProvider {
	private closed = false;
	private closing?: Promise<void>;
	private readonly active = new Map<string, string>();
	private readonly activeReads = new Map<string, ActiveRead>();
	private readonly entries = new LruCache<string, Entry>(MAX_ENTRIES);

	constructor(
		private readonly documents: Documents,
		private readonly onError: (error: Error, scope: HuntScope) => void
	) {}

	private ensureOpen(): void {
		if (this.closed)
			throw new Error('Puzzlehunt provider is shutting down.');
	}

	private canEvict(entry: Entry): boolean {
		return entry.users === 0 && !!entry.model && !entry.model.isPending;
	}

	private remove(entry: Entry): void {
		if (!this.entries.delete(entry.key)) return;
		clearTimeout(entry.timer);
		entry.unsubscribe?.();
		if (entry.model) entry.model.retired = true;
		if (!this.closed) entry.stream?.close();
		if (this.active.get(entry.scope.guildId) === entry.key)
			this.active.delete(entry.scope.guildId);
		this.documents.forgetSnapshot?.(entry.scope);
	}

	private entry(scope: HuntScope, seed?: HuntSnapshot): Entry {
		this.ensureOpen();
		const key = `${scope.guildId}:${scope.huntId}`;
		const existing = this.entries.get(key);
		if (existing) return existing;
		// Scope arguments may themselves be snapshots; don't retain their documents here.
		const entry: Entry = {
			key,
			scope: { guildId: scope.guildId, huntId: scope.huntId },
			users: 0,
			idle: false,
		};
		if (this.entries.size === MAX_ENTRIES) {
			const oldest = Array.from(this.entries.values()).find((item) =>
				this.canEvict(item)
			);
			if (!oldest)
				throw new Error(
					'Puzzlehunt cache is full of busy or unsettled hunts.'
				);
			this.remove(oldest);
		}
		this.entries.set(key, entry);
		entry.loading = this.load(entry, seed).catch((error) => {
			this.remove(entry);
			throw error;
		});
		return entry;
	}

	private async load(
		entry: Entry,
		seed?: HuntSnapshot
	): Promise<BotDocumentModel> {
		const snapshot = seed ?? (await this.documents.read(entry.scope));
		if (
			snapshot.guildId !== entry.scope.guildId ||
			snapshot.huntId !== entry.scope.huntId
		)
			throw new Error('Puzzlehunt read returned a different scope.');
		const model = (entry.model = new BotDocumentModel(
			this.documents,
			snapshot
		));
		if (!this.closed) {
			// A terminal or credential-paused stream must not keep serving a warm
			// stale model forever. Never discard it while it owns an unsettled write.
			const stopped = () => {
				if (this.closed || model.retired) return;
				entry.syncStopped = true;
				if (this.canEvict(entry)) this.remove(entry);
			};
			const report = (error: unknown) => {
				if (
					error instanceof HuntWatchCredentialError ||
					(error instanceof HuntHttpError && error.status === 401)
				)
					stopped();
				this.onError(
					error instanceof Error ? error : new Error(String(error)),
					entry.scope
				);
			};
			entry.stream = this.documents.syncModel?.(model, { onError: report });
			void entry.stream?.done.then(stopped, (error) => {
				stopped();
				report(error);
			});
			entry.unsubscribe = model.subscribe(() => {
				if ((entry.idle || entry.syncStopped) && this.canEvict(entry))
					this.remove(entry);
			});
		}
		return model;
	}

	private async use(entry: Entry, settle = false): Promise<BotDocumentModel> {
		entry.users++;
		entry.idle = false;
		clearTimeout(entry.timer);
		try {
			const model = await entry.loading;
			this.ensureOpen();
			if (settle && model.isPending) await model.flush();
			return model;
		} finally {
			entry.users--;
			if (entry.syncStopped && this.canEvict(entry) && !this.closed) {
				this.remove(entry);
			} else if (
				!this.closed &&
				entry.model &&
				!entry.model.retired &&
				!entry.users
			) {
				entry.timer = setTimeout(() => {
					entry.idle = true;
					if (this.canEvict(entry)) this.remove(entry);
				}, IDLE_MS);
				entry.timer.unref();
			}
		}
	}

	public async getPuzzlehunt(scope: HuntScope): Promise<IPuzzlehunt> {
		return this.use(this.entry(scope), true);
	}

	public async getActivePuzzlehunt(
		guildId: string
	): Promise<PuzzlehuntModel> {
		this.ensureOpen();
		const key = this.active.get(guildId);
		const entry = key && this.entries.get(key);
		if (entry) return this.use(entry);
		const current = this.activeReads.get(guildId);
		if (current) return current.result;
		if (this.activeReads.size >= MAX_ENTRIES)
			throw new Error('Too many concurrent active hunt lookups.');
		const flight: ActiveRead = { invalidated: false };
		this.activeReads.set(guildId, flight);
		return (flight.result = this.readActive(guildId, flight));
	}

	private async readActive(
		guildId: string,
		flight: ActiveRead
	): Promise<PuzzlehuntModel> {
		try {
			for (;;) {
				flight.invalidated = false;
				const snapshot = await this.documents.readActive(guildId);
				this.ensureOpen();
				if (flight.invalidated) continue;
				if (snapshot.guildId !== guildId)
					throw new HuntCommandError(
						'conflict',
						'Active hunt returned a different guild.'
					);
				const entry = this.entry(snapshot, snapshot);
				const model = await this.use(entry);
				this.ensureOpen();
				if (!flight.invalidated) {
					if (model.retired)
						throw new Error(
							'Active hunt model is no longer available.'
						);
					this.active.set(guildId, entry.key);
					return model;
				}
			}
		} catch (error) {
			if (error instanceof HuntActiveGuildMismatchError)
				throw new HuntCommandError('conflict', error.message);
			throw error;
		} finally {
			this.activeReads.delete(guildId);
		}
	}

	public invalidateActive(guildId?: string): void {
		if (guildId === undefined) {
			this.active.clear();
			for (const flight of this.activeReads.values())
				flight.invalidated = true;
		} else {
			this.active.delete(guildId);
			const flight = this.activeReads.get(guildId);
			if (flight) flight.invalidated = true;
		}
	}

	public close(): Promise<void> {
		this.closed = true;
		return (this.closing ??= this.shutdown());
	}

	private async shutdown(): Promise<void> {
		const entries = [...this.entries.values()];
		const selections = [...this.activeReads.values()].map(
			(flight) => flight.result
		);
		// Abort observation before flushing, even if some write settlements fail.
		for (const entry of entries) {
			clearTimeout(entry.timer);
			if (entry.model) entry.model.retired = true;
			entry.stream?.close();
		}
		const results = await Promise.allSettled(
			entries.map(async (entry) => (await entry.loading).flush())
		);
		await Promise.allSettled([
			...selections,
			...entries.map((entry) => entry.stream?.done),
		]);
		for (const entry of entries) this.remove(entry);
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
