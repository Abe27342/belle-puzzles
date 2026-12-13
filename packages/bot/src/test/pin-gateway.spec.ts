import {
	ButtonInteraction,
	ComponentType,
	InteractionType,
	MessageFlags,
	ModalSubmitInteraction,
	StringSelectMenuInteraction,
	type ModalBuilder,
} from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { usePostgresBotHunts } from './postgresBotHunt.js';
import {
	chooseChannels,
	pickerButton,
	pickerSelect,
} from '../interactions/channel-picker.js';
import { channelFormSubmit } from '../interactions/channel-picker-form.js';

describe('pin interaction dispatch', () => {
	const createHunt = usePostgresBotHunts();

	it('persists the last answer when another solver answers while the modal is open', async () => {
		const { client, discord, getContext, reconcile, documents } =
			await createHunt();
		const { puzzlehunt, address } = await getContext();
		const round = puzzlehunt.addRound('Opening round', '');
		const puzzle = puzzlehunt.addPuzzle('Cryptic', '', round);
		await puzzlehunt.flush();
		await reconcile();
		const channelId = puzzlehunt.getPuzzle(puzzle.id).discord.channelId;
		const message = discord.serverState.messages
			.get(channelId)
			.find((m) => m.pinned);
		const container = message.components[0];
		if (container.type !== ComponentType.Container) {
			throw new Error('Expected puzzle card');
		}
		const solve = container.components
			.filter((c) => c.type === ComponentType.ActionRow)
			.flatMap((c) => c.components)
			.find(
				(c) =>
					'custom_id' in c && c.custom_id.startsWith('puzzleSolve:')
			);
		if (!solve || !('custom_id' in solve)) {
			throw new Error('Missing Solve button');
		}
		const fromPuzzleChannel = {
			entitlements: [] as const,
			guild_id: discord.getGuild().id,
			user: { id: '123' },
			channel: { id: channelId },
			message,
		};
		const button = Reflect.construct(ButtonInteraction, [
			client,
			{
				...fromPuzzleChannel,
				type: InteractionType.MessageComponent,
				data: {
					component_type: ComponentType.Button,
					custom_id: solve.custom_id,
				},
			},
		]);
		const show = vi.spyOn(button, 'showModal').mockResolvedValue(undefined);
		const deferred = vi
			.spyOn(button, 'deferReply')
			.mockResolvedValue(undefined);
		client.emit('interactionCreate', button);
		await client.ensurePendingWorkProcessed();
		expect(deferred).not.toHaveBeenCalled();
		expect(show).toHaveBeenCalledOnce();
		const modalId = (show.mock.calls[0][0] as ModalBuilder).toJSON()
			.custom_id;
		puzzlehunt.solve(puzzle.id, 'FIRST');
		await puzzlehunt.flush();
		const submit = Reflect.construct(ModalSubmitInteraction, [
			client,
			{
				...fromPuzzleChannel,
				type: InteractionType.ModalSubmit,
				data: {
					custom_id: modalId,
					components: [
						{
							type: ComponentType.Label,
							component: {
								type: ComponentType.TextInput,
								custom_id: 'answer',
								value: 'BINGO',
							},
						},
					],
				},
			},
		]);
		const ack = vi.spyOn(submit, 'deferReply').mockResolvedValue(undefined);
		const confirmation = vi
			.spyOn(submit, 'editReply')
			.mockResolvedValue(undefined);
		client.emit('interactionCreate', submit);
		await client.ensurePendingWorkProcessed();
		expect(ack).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
		expect(confirmation).toHaveBeenCalledWith(
			'Puzzle solved with "BINGO".'
		);
		expect(
			(await documents.read(address)).document.nodes[puzzle.id]
		).toMatchObject({ answer: 'BINGO' });
	});

	it('lets the round button open a modal and only updates ephemeral picker messages', async ({
		onTestFinished,
	}) => {
		const { client, discord } = await createHunt();
		const open = vi
			.spyOn(chooseChannels, 'run')
			.mockResolvedValue(undefined);
		const pageButton = vi
			.spyOn(pickerButton, 'runWithHunt')
			.mockResolvedValue(undefined);
		const select = vi
			.spyOn(pickerSelect, 'runWithHunt')
			.mockResolvedValue(undefined);

		async function press(
			customId: string,
			flags: number,
			values?: string[]
		) {
			const interaction = Reflect.construct(
				values ? StringSelectMenuInteraction : ButtonInteraction,
				[
					client,
					{
						type: InteractionType.MessageComponent,
						data: {
							component_type: values
								? ComponentType.StringSelect
								: ComponentType.Button,
							custom_id: customId,
							values,
						},
						entitlements: [],
						guild_id: discord.getGuild().id,
						user: { id: '123' },
						message: {
							id: '456',
							author: { id: client.user.id },
							flags,
						},
					},
				]
			);
			const deferReply = vi
				.spyOn(interaction, 'deferReply')
				.mockResolvedValue(undefined);
			const deferUpdate = vi
				.spyOn(interaction, 'deferUpdate')
				.mockResolvedValue(undefined);
			const reply = vi
				.spyOn(interaction, 'reply')
				.mockResolvedValue(undefined);
			client.emit('interactionCreate', interaction);
			await client.ensurePendingWorkProcessed();
			return { deferReply, deferUpdate, reply };
		}

		const entry = await press(
			'chooseChannels',
			MessageFlags.IsComponentsV2
		);
		expect(entry.deferReply).not.toHaveBeenCalled();
		expect(open).toHaveBeenCalledOnce();
		open.mockRestore();
		const submit = Reflect.construct(ModalSubmitInteraction, [
			client,
			{
				type: InteractionType.ModalSubmit,
				data: { custom_id: 'channelFormSubmit:123', components: [] },
				entitlements: [],
				guild_id: discord.getGuild().id,
				user: { id: '123' },
			},
		]);
		const ack = vi.spyOn(submit, 'deferReply').mockResolvedValue(undefined);
		const save = vi
			.spyOn(channelFormSubmit, 'runWithHunt')
			.mockResolvedValue(undefined);
		client.emit('interactionCreate', submit);
		await client.ensurePendingWorkProcessed();
		expect(ack).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
		expect(save).toHaveBeenCalledOnce();
		const page = await press('picker:123:next', MessageFlags.Ephemeral);
		expect(page.deferUpdate).toHaveBeenCalledOnce();
		expect(pageButton).toHaveBeenCalledOnce();
		const choices = await press(
			'picker:123:select',
			MessageFlags.Ephemeral,
			['p0']
		);
		expect(choices.deferUpdate).toHaveBeenCalledOnce();
		expect(select).toHaveBeenCalledOnce();
		const lookup = vi.spyOn(
			client.puzzlehuntProvider,
			'getActivePuzzlehunt'
		);
		const log = vi.spyOn(console, 'log').mockImplementation(() => {});
		onTestFinished(() => {
			log.mockRestore();
		});
		const misplaced = await press('picker:123:next', 0);
		expect(misplaced.deferUpdate).not.toHaveBeenCalled();
		expect(misplaced.reply).toHaveBeenCalledExactlyOnceWith({
			content:
				"Belle couldn't complete that action. No changes were made.",
			flags: MessageFlags.Ephemeral,
		});
		expect(log).toHaveBeenCalledWith(
			'Discord control expected a private message',
			{
				control: 'ButtonInteraction',
				action: 'picker',
			}
		);
		expect(lookup).not.toHaveBeenCalled();
		expect(pageButton).toHaveBeenCalledOnce();
	});
});
