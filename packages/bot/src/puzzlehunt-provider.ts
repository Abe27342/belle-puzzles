import {
	PuzzlehuntModel,
	type IPuzzlehunt,
} from '@belle-puzzles/puzzlehunt-model/model';
import type {
	HuntDocumentClient,
	HuntScope,
} from '@belle-puzzles/puzzlehunt-model/document';

/** Owns one cached document model per guild and hunt, including its pending writes. */
export interface IPuzzlehuntProvider {
	getPuzzlehunt(scope: HuntScope): Promise<IPuzzlehunt>;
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

class PuzzlehuntProvider implements IPuzzlehuntProvider {
	private closed = false;
	private readonly models = new Map<string, Promise<PuzzlehuntModel>>();

	constructor(private readonly documents: HuntDocumentClient) {}

	public async getPuzzlehunt(scope: HuntScope): Promise<IPuzzlehunt> {
		if (this.closed)
			throw new Error('Puzzlehunt provider is shutting down.');
		const key = `${scope.guildId}:${scope.huntId}`;
		let loading = this.models.get(key);
		if (!loading) {
			loading = BotDocumentModel.load(this.documents, scope);
			this.models.set(key, loading);
			loading.catch(() => this.models.delete(key));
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
		const results = await Promise.allSettled(
			Array.from(this.models.values(), async (loading) => {
				await (await loading).flush();
			})
		);
		const failures = results.filter(
			(result) => result.status === 'rejected'
		);
		if (failures.length)
			throw new AggregateError(
				failures.map((result) => result.reason),
				'Some hunts failed to settle during shutdown.'
			);
		this.models.clear();
	}
}

export function createPuzzlehuntProvider(
	documents: HuntDocumentClient
): IPuzzlehuntProvider {
	return new PuzzlehuntProvider(documents);
}
