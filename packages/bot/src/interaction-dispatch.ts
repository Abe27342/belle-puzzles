import {
	MessageFlags,
	type Interaction,
	type ButtonInteraction,
	type StringSelectMenuInteraction,
} from 'discord.js';
import type { BelleBotClient } from './client.js';
import {
	getHuntContext,
	type PuzzlehuntContext,
} from './puzzlehunt-context.js';

type Control = Extract<Interaction, { customId: string }>;
type HuntAction = (context: PuzzlehuntContext) => Promise<void>;
type Enqueue = (run: () => Promise<void>) => Promise<void>;

interface ControlWork {
	/** Defer privately (or use the supplied acknowledgement), then load the hunt inside the guild queue. */
	withHunt(
		run: HuntAction,
		acknowledge?: () => Promise<unknown>
	): Promise<void>;
	/** An initial response such as a modal may need to decide how to acknowledge for itself. */
	loadHunt(): Promise<PuzzlehuntContext | undefined>;
}

export interface ControlRoute {
	name: string;
	dispatch(interaction: Control, work: ControlWork): Promise<void>;
}

/** Bare names match exactly; a name ending in ':' owns that custom-ID namespace. */
export function controlRoute<I extends Control>(
	name: string,
	accepts: (interaction: Control) => interaction is I,
	run: (interaction: I, work: ControlWork) => Promise<void>
): ControlRoute {
	return {
		name,
		async dispatch(interaction, work) {
			if (accepts(interaction)) await run(interaction, work);
			else
				await interaction.reply({
					content: 'This control is not valid for this interaction.',
					flags: MessageFlags.Ephemeral,
				});
		},
	};
}

export const isButton = (i: Control): i is ButtonInteraction => i.isButton();
export const isStringSelect = (i: Control): i is StringSelectMenuInteraction =>
	i.isStringSelectMenu();

export function queuedControl<I extends Control>(
	accepts: (interaction: Control) => interaction is I,
	handler: {
		name: string;
		execute(context: PuzzlehuntContext, interaction: I): Promise<void>;
	}
) {
	return controlRoute(handler.name, accepts, (interaction, work) =>
		work.withHunt((context) => handler.execute(context, interaction))
	);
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
		)
			await interaction.deferReply({ flags: MessageFlags.Ephemeral });
	};
	const work: ControlWork = {
		loadHunt: () => getHuntContext(client, interaction.guild),
		async withHunt(run, acknowledge = defer) {
			await acknowledge();
			await enqueue(async () => {
				const context = await getHuntContext(
					client,
					interaction.guild,
					interaction
				);
				if (context) await run(context);
			});
		},
	};
	if (interaction.isChatInputCommand()) {
		const command = client.commands.get(interaction.commandName);
		if (command) {
			if (command.requiresSerializedContext !== false)
				return work.withHunt((context) =>
					command.execute(context, interaction)
				);
			await defer();
			return enqueue(() => command.execute(undefined, interaction));
		}
	} else if (
		interaction.isMessageComponent() ||
		interaction.isModalSubmit()
	) {
		const id = interaction.customId;
		const colon = id.indexOf(':');
		const route = client.interactions.get(
			colon < 0 ? id : id.slice(0, colon + 1)
		);
		if (route) return route.dispatch(interaction, work);
	}
	// Keep the existing acknowledgement for unregistered interactions.
	await defer();
}
