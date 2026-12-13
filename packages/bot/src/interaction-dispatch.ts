import {
	MessageFlags,
	type Interaction,
	type ButtonInteraction,
	type ModalSubmitInteraction,
	type StringSelectMenuInteraction,
} from 'discord.js';
import type { BelleBotClient } from './client.js';
import type {
	Action,
	Control,
	Registration,
} from './interaction-registrations.js';
import {
	getHuntContext,
	type PuzzlehuntContext,
} from './puzzlehunt-context.js';

/** Schedule work on the originating guild's queue and resolve when it finishes. */
type Enqueue = (run: () => Promise<void>) => Promise<void>;

const controlFailureReply = {
	content: "Belle couldn't complete that action. No changes were made.",
	flags: MessageFlags.Ephemeral,
} as const;

export function indexControls(registrations: readonly Registration[]) {
	function byName<I extends Control>(actions: Action<I>[]) {
		const map = new Map<string, Action<I>>();
		for (const action of actions) {
			if (
				!action.name ||
				action.name.includes(':') ||
				map.has(action.name)
			) {
				throw new Error(
					`Invalid or duplicate Discord action name: ${action.name}`
				);
			}
			map.set(action.name, action);
		}
		return map;
	}
	return {
		buttons: byName<ButtonInteraction>(
			registrations.filter((r) => r.kind === 'button')
		),
		selects: byName<StringSelectMenuInteraction>(
			registrations.filter((r) => r.kind === 'stringSelect')
		),
		modals: byName<ModalSubmitInteraction>(
			registrations.filter((r) => r.kind === 'modalSubmit')
		),
	};
}

export async function dispatchInteraction(
	client: BelleBotClient,
	interaction: Interaction,
	enqueue: Enqueue
): Promise<void> {
	const defer = async () => {
		if (
			interaction.isRepliable() &&
			!interaction.deferred &&
			!interaction.replied
		) {
			await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		}
	};
	async function enqueueWithHunt(
		run: (context: PuzzlehuntContext) => Promise<void>
	) {
		await enqueue(async () => {
			const context = await getHuntContext(
				client,
				interaction.guild,
				interaction
			);
			if (context) {
				await run(context);
			}
		});
	}
	async function dispatch<I extends Control>(
		control: I,
		actions: ReadonlyMap<string, Action<I>>
	) {
		const [name, ...args] = control.customId.split(':');
		const action = actions.get(name);
		if (!action) {
			return defer();
		}
		const expected = action.argCount ?? 0;
		if (args.length !== expected) {
			console.log('Discord control argument count mismatch', {
				control: control.constructor.name,
				action: name,
				expected,
				received: args.length,
			});
			await control.reply(controlFailureReply);
			return;
		}
		if (action.run) {
			return action.run(control, args);
		}
		if (
			'acknowledgement' in action &&
			action.acknowledgement === 'updatePrivateMessage'
		) {
			if (
				!control.isMessageComponent() ||
				!control.message.flags.has(MessageFlags.Ephemeral)
			) {
				console.log('Discord control expected a private message', {
					control: control.constructor.name,
					action: name,
				});
				await control.reply(controlFailureReply);
				return;
			}
			await control.deferUpdate();
		} else {
			await defer();
		}
		return enqueueWithHunt((context) =>
			action.runWithHunt(context, control, args)
		);
	}
	if (interaction.isChatInputCommand()) {
		const command = client.commands.get(interaction.commandName);
		if (command) {
			await defer();
			if (command.requiresSerializedContext !== false) {
				return enqueueWithHunt((context) =>
					command.execute(context, interaction)
				);
			}
			return enqueue(() => command.execute(undefined, interaction));
		}
	} else if (interaction.isButton()) {
		return dispatch(interaction, client.interactions.buttons);
	} else if (interaction.isStringSelectMenu()) {
		return dispatch(interaction, client.interactions.selects);
	} else if (interaction.isModalSubmit()) {
		return dispatch(interaction, client.interactions.modals);
	}
	// Keep the existing acknowledgement for unregistered interactions.
	await defer();
}
