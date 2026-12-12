import type { Puzzle } from '@belle-puzzles/puzzlehunt-model';
import { snowflake } from '@belle-puzzles/puzzlehunt-model/document';
import {
	MessageFlags,
	type ButtonInteraction,
	type ModalBuilder,
	type ModalSubmitInteraction,
} from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import {
	puzzleSolve,
	puzzleSolveSubmit,
	puzzleStatus,
	puzzleStatusSubmit,
} from '../interactions/puzzle-forms.js';
import type { PuzzlehuntContext } from '../puzzlehunt-context.js';

const guildId = snowflake('123');
const channelId = snowflake('456');
const puzzle: Puzzle = {
	type: 'puzzle',
	id: crypto.randomUUID(),
	name: 'Cryptic',
	parentId: crypto.randomUUID(),
	position: 0,
	url: '',
	discord: { channelId, roleId: snowflake('789') },
};

function form(action: 'status' | 'solve', value: string) {
	const open = action === 'status' ? puzzleStatus : puzzleSolve;
	const submit = action === 'status' ? puzzleStatusSubmit : puzzleSolveSubmit;
	const puzzlehunt = {
		puzzles: [puzzle],
		updateStatus: vi.fn(),
		clearStatus: vi.fn(),
		solve: vi.fn(),
		flush: vi.fn().mockResolvedValue(undefined),
	};
	const context = {
		address: { guildId, huntId: crypto.randomUUID() },
		puzzlehunt,
	} as unknown as PuzzlehuntContext;
	const token = `${context.address.huntId}:${puzzle.id}`;
	const button = {
		customId: `${open.name}:${token}`,
		showModal: vi.fn<(modal: ModalBuilder) => Promise<void>>(),
		reply: vi.fn(),
	};
	const modal = {
		customId: `${submit.name}:${token}`,
		channelId,
		guildId,
		fields: { getTextInputValue: vi.fn().mockReturnValue(value) },
		editReply: vi.fn(),
	};
	return {
		context,
		button,
		modal,
		puzzlehunt,
		open: () =>
			open.run(
				button as unknown as ButtonInteraction,
				button.customId.split(':').slice(1)
			),
		submit: () =>
			submit.runWithHunt(
				context,
				modal as unknown as ModalSubmitInteraction,
				modal.customId.split(':').slice(1)
			),
	};
}

describe('puzzle card forms', () => {
	it.each(['status', 'solve'] as const)(
		'opens %s without deferring or loading a hunt',
		async (action) => {
			const f = form(action, '');
			await f.open();
			const body = f.button.showModal.mock.calls[0][0].toJSON();
			expect(body.custom_id).toBe(f.modal.customId);
			expect(body.custom_id.length).toBeLessThanOrEqual(100);
			expect(body.components).toMatchObject([
				{
					component: {
						custom_id: action === 'status' ? 'status' : 'answer',
						required: action === 'solve',
					},
				},
			]);
			expect(f.button.reply).not.toHaveBeenCalled();
		}
	);

	it('rejects a malformed button as the initial acknowledgement', async () => {
		const f = form('status', '');
		f.button.customId = `puzzleStatus:invalid:${puzzle.id}`;
		await f.open();
		expect(f.button.reply).toHaveBeenCalledWith(
			expect.objectContaining({ flags: MessageFlags.Ephemeral })
		);
		expect(f.button.showModal).not.toHaveBeenCalled();
	});

	it('sets and clears status using the slash command semantics', async () => {
		const f = form('status', 'Need a second pair of eyes');
		await f.submit();
		expect(f.puzzlehunt.updateStatus).toHaveBeenCalledWith(
			puzzle,
			'Need a second pair of eyes'
		);
		f.modal.fields.getTextInputValue.mockReturnValue('');
		await f.submit();
		expect(f.puzzlehunt.clearStatus).toHaveBeenCalledWith(puzzle);
		expect(f.puzzlehunt.flush).toHaveBeenCalledTimes(2);
	});

	it('requires a nonblank answer and preserves the supplied text', async () => {
		const f = form('solve', '  ');
		await f.submit();
		expect(f.puzzlehunt.solve).not.toHaveBeenCalled();
		expect(f.puzzlehunt.flush).not.toHaveBeenCalled();
		expect(f.modal.editReply).toHaveBeenCalledWith(
			'Solve requires a non-empty answer.'
		);
		f.modal.fields.getTextInputValue.mockReturnValue('Mixed Case');
		await f.submit();
		expect(f.puzzlehunt.solve).toHaveBeenCalledWith(
			puzzle.id,
			'Mixed Case'
		);
		expect(f.modal.editReply).toHaveBeenCalledWith(
			'Puzzle solved with "Mixed Case".'
		);
	});

	it.each([
		['removed', []],
		[
			'another puzzle in the same channel',
			[{ ...puzzle, id: crypto.randomUUID() }],
		],
		[
			'remapped channel',
			[
				{
					...puzzle,
					discord: { ...puzzle.discord, channelId: snowflake('999') },
				},
			],
		],
	] as const)(
		'does not overwrite a stale target: %s',
		async (_label, current) => {
			for (const action of ['status', 'solve'] as const) {
				const f = form(action, 'Some text');
				f.puzzlehunt.puzzles = [...current];
				await f.submit();
				expect(f.modal.editReply).toHaveBeenCalledWith(
					expect.stringContaining('out of date')
				);
				expect(f.modal.fields.getTextInputValue).not.toHaveBeenCalled();
				expect(f.puzzlehunt.flush).not.toHaveBeenCalled();
			}
		}
	);

	it('rejects an incorrect guild even if the puzzle and channel match', async () => {
		const f = form('solve', 'Answer');
		f.modal.guildId = snowflake('999');
		await f.submit();
		expect(f.puzzlehunt.solve).not.toHaveBeenCalled();
	});

	it('never confirms an uncertain write', async () => {
		const f = form('solve', 'Answer');
		let reject!: (e: Error) => void;
		f.puzzlehunt.flush.mockReturnValue(
			new Promise<void>((_, no) => (reject = no))
		);
		const work = f.submit();
		expect(f.puzzlehunt.solve).toHaveBeenCalledOnce();
		expect(f.modal.editReply).not.toHaveBeenCalled();
		reject(new Error('uncertain'));
		await expect(work).rejects.toThrow('uncertain');
		expect(f.modal.editReply).not.toHaveBeenCalled();
	});

	it('rejects a matching puzzle copied to a different active hunt', async () => {
		const f = form('status', 'New state');
		f.context.address = { guildId, huntId: crypto.randomUUID() };
		await f.submit();
		expect(f.puzzlehunt.updateStatus).not.toHaveBeenCalled();
	});

	it('saves the submitted answer even if another solver answered first', async () => {
		const f = form('solve', 'Answer');
		f.puzzlehunt.puzzles = [{ ...puzzle, answer: 'First answer' }];
		await f.submit();
		expect(f.puzzlehunt.solve).toHaveBeenCalledWith(puzzle.id, 'Answer');
		expect(f.puzzlehunt.flush).toHaveBeenCalledOnce();
		expect(f.modal.editReply).toHaveBeenCalledExactlyOnceWith(
			'Puzzle solved with "Answer".'
		);
	});

	it('saves an open form normally after another solver edits the status', async () => {
		const f = form('status', 'Latest status');
		const current = {
			...puzzle,
			status: 'Earlier update',
			lastStatusUpdate: 12,
		};
		f.puzzlehunt.puzzles = [current];
		await f.submit();
		expect(f.puzzlehunt.updateStatus).toHaveBeenCalledWith(
			current,
			'Latest status'
		);
		expect(f.puzzlehunt.flush).toHaveBeenCalledOnce();
	});
});
