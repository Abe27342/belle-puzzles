import {
	ButtonInteraction,
	ComponentType,
	InteractionType,
	MessageFlags,
} from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import {
	controlRoute,
	isButton,
	queuedControl,
} from '../interaction-dispatch.js';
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
		const queued = queuedControl(isButton, {
			name: 'queued:',
			async execute(_, button) {
				order.push(button.customId);
				if (button.customId === 'queued:first') await blocked;
			},
		});
		const immediate = controlRoute(
			'immediate',
			isButton,
			async (button) => {
				await button.reply({
					content: 'Ready',
					flags: MessageFlags.Ephemeral,
				});
			}
		);
		client.interactions.set(queued.name, queued);
		client.interactions.set(immediate.name, immediate);
		const lookup = vi.spyOn(
			client.puzzlehuntProvider,
			'getActivePuzzlehunt'
		);
		try {
			const first = press('queued:first');
			await vi.waitFor(() => expect(order).toEqual(['queued:first']));
			const second = press('queued:second');
			const fast = press('immediate');
			for (const { defer } of [first, second])
				expect(defer).toHaveBeenCalledExactlyOnceWith({
					flags: MessageFlags.Ephemeral,
				});
			expect(fast.reply).toHaveBeenCalledOnce();
			expect(fast.defer).not.toHaveBeenCalled();
			expect(lookup).toHaveBeenCalledTimes(1);
		} finally {
			release();
			await client.ensurePendingWorkProcessed();
		}
		expect(order).toEqual(['queued:first', 'queued:second']);
		expect(lookup).toHaveBeenCalledTimes(2);
	});
});
