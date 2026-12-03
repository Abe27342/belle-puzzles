import {
	IPuzzlehunt,
	IPuzzlehuntSession,
} from '@belle-puzzles/puzzlehunt-model';
import { loadExistingPuzzlehunt } from '@belle-puzzles/puzzlehunt-model/fluid';
import { makeFluidClient } from './fluid/client.js';
import { PuzzlehuntModel } from '@belle-puzzles/puzzlehunt-model/model';
import type {
	HuntDocumentClient,
	HuntScope,
} from '@belle-puzzles/puzzlehunt-model/document';

export type HuntAddress =
	| { backend: 'fluid'; fluidFileId: string }
	| ({ backend: 'postgres' } & HuntScope);

/**
 * Owns cached models and their backend-specific resources.
 *
 * @remarks
 * Fluid sessions and HTTP `PuzzlehuntModel`s remain distinct: an HTTP model is
 * not an `IPuzzlehuntSession`. HTTP cache keys include backend, guild, and hunt;
 * concurrent initial loads share a promise. Before commands/channel events,
 * settlement and refresh use the model's existing queue, without SSE.
 *
 * Uncertain HTTP writes retain their original command IDs and block later
 * mutations on that model. They are never automatically evicted or reconstructed
 * as new commands. The cache is process-local, not a persisted command queue.
 *
 * Closing stops new loads, flushes models, and releases owned Fluid sessions.
 * Settlement failures are surfaced, including retained IDs for uncertain writes;
 * shutdown never automatically retries an uncertain command.
 */
export interface IPuzzlehuntProvider {
	getPuzzlehunt(
		address: HuntAddress,
		onInitialFluidLoad?: (puzzlehunt: IPuzzlehunt) => void
	): Promise<IPuzzlehunt>;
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

// 10 minutes
// TODO: There's nothing stopping a race condition where we close a container while a
// long-running interaction is trying to use it. This probably isn't an issue for now, but could be.
const DEFAULT_TIMEOUT = 1000 * 60 * 10;

class PuzzlehuntProvider implements IPuzzlehuntProvider {
	private closed = false;
	private readonly postgresModels = new Map<
		string,
		Promise<PuzzlehuntModel>
	>();
	private readonly openFiles: Map<
		string,
		{
			session: IPuzzlehuntSession;
			timeoutId: NodeJS.Timeout;
			unsubscribeLifecycle: () => void;
		}
	> = new Map();

	// TODO: Some kind of cache eviction would be nice.
	// By default, keep fluid files open for 10 minutes before disposing.
	constructor(
		private readonly timeout: number = DEFAULT_TIMEOUT,
		private readonly documents?: HuntDocumentClient
	) {}

	public getPuzzlehunt(
		address: HuntAddress,
		onInitialFluidLoad?: (puzzlehunt: IPuzzlehunt) => void
	): Promise<IPuzzlehunt> {
		return address.backend === 'fluid'
			? this.openFluid(address.fluidFileId, onInitialFluidLoad)
			: this.openPostgres({
					guildId: address.guildId,
					huntId: address.huntId,
			  });
	}

	private async openPostgres(scope: HuntScope): Promise<PuzzlehuntModel> {
		if (this.closed)
			throw new Error('Puzzlehunt provider is shutting down.');
		if (!this.documents) throw new Error('PostgreSQL is disabled.');
		const key = `postgres:${scope.guildId}:${scope.huntId}`;
		let loading = this.postgresModels.get(key);
		if (!loading) {
			loading = BotDocumentModel.load(this.documents, scope);
			this.postgresModels.set(key, loading);
			loading.catch(() => this.postgresModels.delete(key));
		}
		const model = await loading;
		if (this.closed)
			throw new Error('Puzzlehunt provider is shutting down.');
		if (model.isPending) await model.flush();
		await model.refresh();
		return model;
	}

	public async close(): Promise<void> {
		this.closed = true;
		const results = await Promise.allSettled([
			...Array.from(this.postgresModels.values(), async (loading) => {
				await (await loading).flush();
			}),
			...Array.from(this.openFiles.values(), async (entry) => {
				clearTimeout(entry.timeoutId);
				entry.unsubscribeLifecycle();
				try {
					await entry.session.puzzlehunt.flush();
				} finally {
					entry.session.close();
				}
			}),
		]);
		this.openFiles.clear();
		const failures = results.filter(
			(result) => result.status === 'rejected'
		);
		if (failures.length)
			throw new AggregateError(
				failures.map((result) => result.reason),
				'Some hunts failed to settle during shutdown.'
			);
		this.postgresModels.clear();
	}

	private async openFluid(
		id: string,
		onInitialLoad?: (puzzlehunt: IPuzzlehunt) => void
	): Promise<IPuzzlehunt> {
		if (this.closed)
			throw new Error('Puzzlehunt provider is shutting down.');
		if (!this.openFiles.has(id)) {
			const session = await loadExistingPuzzlehunt(makeFluidClient(), id);
			if (this.closed) {
				session.close();
				throw new Error('Puzzlehunt provider is shutting down.');
			}
			if (this.openFiles.has(id)) {
				// Another interaction may have attempted to load the same file. If this happened,
				// just use the existing file (session/id/puzzlehunt should all be set reasonably accurately
				// if this has happened) and dispose the one we just loaded to avoid memory leak.
				session.close();
				return this.openFluid(id, onInitialLoad);
			}
			try {
				onInitialLoad?.(session.puzzlehunt);
			} catch (error) {
				session.close();
				throw error;
			}
			this.cacheFile(id, session);
			return session.puzzlehunt;
		} else {
			const { session, timeoutId, unsubscribeLifecycle } =
				this.openFiles.get(id);
			clearTimeout(timeoutId);
			unsubscribeLifecycle();
			this.cacheFile(id, session);
			return session.puzzlehunt;
		}
	}

	private cacheFile(id: string, session: IPuzzlehuntSession): void {
		if (session.state.status === 'failed') {
			throw session.state.error;
		}
		if (session.state.status !== 'open') {
			throw new Error(`Puzzlehunt ${id} is not open.`);
		}
		const timeoutId = setTimeout(() => {
			this.openFiles.delete(id);
			entry.unsubscribeLifecycle();
			console.log(
				`Closing file ${id} due to inactivity for ${this.timeout} ms.`
			);
			void session.puzzlehunt
				.flush()
				.finally(() => session.close())
				.catch((error) => {
					console.error(`Failed to save puzzlehunt ${id}.`, error);
				});
		}, this.timeout);
		const entry = {
			session,
			timeoutId,
			unsubscribeLifecycle: () => {},
		};
		this.openFiles.set(id, entry);
		entry.unsubscribeLifecycle = session.subscribeLifecycle((state) => {
			if (state.status === 'closed' || state.status === 'failed') {
				clearTimeout(timeoutId);
				if (this.openFiles.get(id)?.session === session) {
					this.openFiles.delete(id);
				}
				if (state.status === 'failed') {
					console.error(`Puzzlehunt ${id} failed.`, state.error);
				}
			}
		});
	}
}

export function createPuzzlehuntProvider(
	documents?: HuntDocumentClient
): IPuzzlehuntProvider {
	return new PuzzlehuntProvider(DEFAULT_TIMEOUT, documents);
}
