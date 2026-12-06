import { describe, expect, it, vi } from 'vitest';
import { createPuzzlehuntProvider } from '../puzzlehunt-provider.js';
import {
	applyHuntCommand,
	HuntCommandError,
	snowflake,
	type HuntDocumentClient,
	type HuntSnapshot,
} from '@belle-puzzles/puzzlehunt-model/document';

function documentFixture() {
	let snapshot: HuntSnapshot = {
		huntId: crypto.randomUUID(),
		guildId: snowflake('guild'),
		schemaVersion: 1,
		revision: 0,
		document: { name: 'HTTP hunt', configuration: {}, nodes: {} },
	};
	const documents = {
		read: vi.fn<HuntDocumentClient['read']>(async (scope) => ({
			...snapshot,
			...scope,
		})),
		submit: vi.fn<HuntDocumentClient['submit']>(async (_scope, request) => {
			snapshot = {
				...snapshot,
				revision: snapshot.revision + 1,
				document: applyHuntCommand(
					snapshot.document,
					request.command,
					Date.now()
				).document,
			};
			return {
				snapshot,
				receipt: {
					commandId: request.commandId,
					committedRevision: snapshot.revision,
				},
				replayed: false,
			};
		}),
	};
	return { documents, snapshot };
}

describe('HTTP model ownership', () => {
	function fixture() {
		const { documents, snapshot } = documentFixture();
		return {
			snapshot,
			address: {
				guildId: snapshot.guildId,
				huntId: snapshot.huntId,
			},
			documents,
			provider: createPuzzlehuntProvider(documents),
		};
	}

	it('shares concurrent initial loads and scopes cached models by guild and hunt', async () => {
		const { provider, address, snapshot, documents } = fixture();
		let release: () => void;
		documents.read.mockImplementationOnce(async () => {
			await new Promise<void>((resolve) => {
				release = resolve;
			});
			return snapshot;
		});
		const first = provider.getPuzzlehunt(address);
		const second = provider.getPuzzlehunt(address);
		expect(documents.read).toHaveBeenCalledOnce();
		release();
		const [a, b] = await Promise.all([first, second]);
		expect(a).toBe(b);
		expect(
			await provider.getPuzzlehunt({
				...address,
				guildId: snowflake('other-guild'),
			})
		).not.toBe(a);
		expect(
			await provider.getPuzzlehunt({
				...address,
				huntId: crypto.randomUUID(),
			})
		).not.toBe(a);
		await provider.close();
	});

	it('keeps uncertain command IDs across inactivity and reports them on shutdown', async () => {
		const { provider, address, documents } = fixture();
		const model = await provider.getPuzzlehunt(address);
		documents.submit.mockRejectedValueOnce(new Error('Lost response'));
		model.addRound('Pending', '');
		const settlement = model.flush();
		await expect(settlement).rejects.toThrow(
			`uncertain for hunt ${address.huntId}`
		);
		const commandId = documents.submit.mock.calls[0][1].commandId;
		await expect(settlement).rejects.toThrow(commandId);
		vi.useFakeTimers();
		try {
			await vi.advanceTimersByTimeAsync(1000 * 60 * 11);
			await expect(provider.getPuzzlehunt(address)).rejects.toThrow(
				commandId
			);
			await expect(provider.close()).rejects.toMatchObject({
				errors: [
					expect.objectContaining({
						message: expect.stringContaining(commandId),
					}),
				],
			});
			expect(documents.submit).toHaveBeenCalledOnce();
			await expect(provider.getPuzzlehunt(address)).rejects.toThrow(
				'shutting down'
			);
		} finally {
			vi.useRealTimers();
		}
	});

	it('refreshes after a definitive rejection instead of trapping the model on the last failed drain', async () => {
		const { provider, address, documents } = fixture();
		const model = await provider.getPuzzlehunt(address);
		documents.submit.mockRejectedValueOnce(
			new HuntCommandError('not-found', 'Concurrent deletion')
		);
		model.addRound('Rejected', '');
		await expect(model.flush()).rejects.toThrow(
			'Puzzlehunt changes failed.'
		);
		expect(await provider.getPuzzlehunt(address)).toBe(model);
		model.addRound('Next command', '');
		await model.flush();
		expect(Array.from(model.rounds, (round) => round.name)).toEqual([
			'Next command',
		]);
		await provider.close();
	});
	it('allows a new load after an initial read failure', async () => {
		const { provider, address, documents } = fixture();
		const error = new Error('Service unavailable');
		documents.read.mockRejectedValueOnce(error);
		await expect(provider.getPuzzlehunt(address)).rejects.toBe(error);
		const model = await provider.getPuzzlehunt(address);
		expect(model.guildId).toBe(address.guildId);
		await provider.close();
	});
});
