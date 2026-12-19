import {
	ButtonInteraction,
	ComponentType,
	InteractionType,
	MessageFlags,
	ModalSubmitInteraction,
	StringSelectMenuInteraction,
} from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { indexControls } from '../interaction-dispatch.js';
import type { Registration } from '../interaction-registrations.js';
import { usePostgresBotHunts } from './postgresBotHunt.js';

describe('registered Discord controls', () => {
	const setup = usePostgresBotHunts();

	it('acknowledges queued work before waiting and lets an initial response bypass busy guild work', async () => {
		const { client, discord } = await setup();
		function press(customId: string) {
			const button: ButtonInteraction = Reflect.construct(
				ButtonInteraction,
				[
					client,
					{
						type: InteractionType.MessageComponent,
						data: {
							component_type: ComponentType.Button,
							custom_id: customId,
						},
						entitlements: [],
						guild_id: discord.getGuild().id,
						user: { id: '123' },
						message: { id: '456', author: { id: client.user.id } },
					},
				]
			);
			const defer = vi
				.spyOn(button, 'deferReply')
				.mockResolvedValue(undefined);
			const reply = vi
				.spyOn(button, 'reply')
				.mockResolvedValue(undefined);
			client.emit('interactionCreate', button);
			return { defer, reply };
		}
		let release: () => void;
		const blocked = new Promise<void>((resolve) => {
			release = resolve;
		});
		const order: string[] = [];
		client.interactions = indexControls([
			{
				kind: 'button',
				name: 'queued',
				argCount: 1,
				async runWithHunt(_, _interaction, [step]) {
					order.push(step);
					if (step === 'first') {
						await blocked;
					}
				},
			},
			{
				kind: 'button',
				name: 'immediate',
				async run(interaction) {
					await interaction.reply({
						content: 'Ready',
						flags: MessageFlags.Ephemeral,
					});
				},
			},
		]);
		const lookup = vi.spyOn(
			client.puzzlehuntProvider,
			'getActivePuzzlehunt'
		);
		try {
			const first = press('queued:first');
			await vi.waitFor(() => expect(order).toEqual(['first']));
			const second = press('queued:second');
			const fast = press('immediate');
			for (const { defer } of [first, second]) {
				expect(defer).toHaveBeenCalledExactlyOnceWith({
					flags: MessageFlags.Ephemeral,
				});
			}
			expect(fast.reply).toHaveBeenCalledOnce();
			expect(fast.defer).not.toHaveBeenCalled();
			expect(lookup).toHaveBeenCalledTimes(1);
		} finally {
			release();
			await client.ensurePendingWorkProcessed();
		}
		expect(order).toEqual(['first', 'second']);
		expect(lookup).toHaveBeenCalledTimes(2);
	});

	it('dispatches the same action name by kind and passes only the remaining ID segments', async () => {
		const { client, discord } = await setup();
		const hit = vi.fn();
		client.interactions = indexControls([
			{
				kind: 'button',
				name: 'pick',
				async run(i, args) {
					hit('button', i.customId, args);
				},
			},
			{
				kind: 'stringSelect',
				name: 'pick',
				argCount: 2,
				async run(i, args) {
					hit('select', i.values, args);
				},
			},
			{
				kind: 'modalSubmit',
				name: 'pick',
				argCount: 2,
				async run(i, args) {
					hit('modal', i.fields.fields.size, args);
				},
			},
		]);
		const common = {
			guild_id: discord.getGuild().id,
			entitlements: [] as const,
			user: { id: '123' },
			message: { id: '456', author: { id: client.user.id } },
		};
		client.emit(
			'interactionCreate',
			Reflect.construct(ButtonInteraction, [
				client,
				{
					...common,
					type: InteractionType.MessageComponent,
					data: {
						component_type: ComponentType.Button,
						custom_id: 'pick',
					},
				},
			])
		);
		client.emit(
			'interactionCreate',
			Reflect.construct(StringSelectMenuInteraction, [
				client,
				{
					...common,
					type: InteractionType.MessageComponent,
					data: {
						component_type: ComponentType.StringSelect,
						custom_id: 'pick:token:select',
						values: ['choice'],
					},
				},
			])
		);
		client.emit(
			'interactionCreate',
			Reflect.construct(ModalSubmitInteraction, [
				client,
				{
					...common,
					type: InteractionType.ModalSubmit,
					data: { custom_id: 'pick:hunt:', components: [] },
				},
			])
		);
		await client.ensurePendingWorkProcessed();
		expect(hit.mock.calls).toEqual([
			['button', 'pick', []],
			['select', ['choice'], ['token', 'select']],
			['modal', 0, ['hunt', '']],
		]);
	});

	it('rejects duplicate names within a kind at registration', () => {
		const entry: Registration = {
			kind: 'button',
			name: 'pick',
			async run() {},
		};
		expect(() => indexControls([entry, entry])).toThrow(/duplicate.*pick/);
	});

	it('logs an argument count mismatch and replies privately without executing the toggle', async ({
		onTestFinished,
	}) => {
		const { client, discord } = await setup();
		const malformed: ButtonInteraction = Reflect.construct(
			ButtonInteraction,
			[
				client,
				{
					guild_id: discord.getGuild().id,
					entitlements: [],
					user: { id: '123' },
					message: { id: '456', author: { id: client.user.id } },
					type: InteractionType.MessageComponent,
					data: {
						component_type: ComponentType.Button,
						custom_id: 'toggleAll:extra',
					},
				},
			]
		);
		const reply = vi.spyOn(malformed, 'reply').mockResolvedValue(undefined);
		const lookup = vi.spyOn(
			client.puzzlehuntProvider,
			'getActivePuzzlehunt'
		);
		vi.stubEnv('BELLE_LOG_LEVEL', 'debug');
		const log = vi.spyOn(console, 'debug').mockImplementation(() => {});
		onTestFinished(() => {
			log.mockRestore();
			vi.unstubAllEnvs();
		});
		client.emit('interactionCreate', malformed);
		await client.ensurePendingWorkProcessed();
		expect(reply).toHaveBeenCalledExactlyOnceWith({
			content:
				"Belle couldn't complete that action. No changes were made.",
			flags: MessageFlags.Ephemeral,
		});
		expect(log).toHaveBeenCalledOnce();
		expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({
			event: 'discord.control_rejected',
			reason: 'argument_count',
		});
		expect(log.mock.calls[0][0]).not.toContain('toggleAll');
		expect(lookup).not.toHaveBeenCalled();
	});
});
