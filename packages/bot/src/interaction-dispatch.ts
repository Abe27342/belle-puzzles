import {
	MessageFlags,
	type Interaction,
	type ButtonInteraction,
	type ModalSubmitInteraction,
	type StringSelectMenuInteraction,
} from 'discord.js';
import type { BelleBotClient } from './client.js';
import {
	getHuntContext,
	type PuzzlehuntContext,
} from './puzzlehunt-context.js';

type Control =
	| ButtonInteraction
	| StringSelectMenuInteraction
	| ModalSubmitInteraction;
type HuntAction = (context: PuzzlehuntContext) => Promise<void>;
type Enqueue = (run: () => Promise<void>) => Promise<void>;

export interface ControlWork {
	/** Defer privately (or use the supplied acknowledgement), then load the hunt inside the guild queue. */
	withHunt(
		run: HuntAction,
		acknowledge?: () => Promise<unknown>
	): Promise<void>;
	/** An initial response such as a modal may need to decide how to acknowledge for itself. */
	loadHunt(): Promise<PuzzlehuntContext | undefined>;
}

type Handler<I extends Control> = (
	interaction: I,
	args: readonly string[],
	work: ControlWork
) => Promise<void>;

interface Action<I extends Control> {
	name: string;
	run: Handler<I>;
	argCount?: number;
}

export function button(
	name: string,
	run: Handler<ButtonInteraction>,
	argCount?: number
) {
	return { kind: 'button' as const, name, run, argCount };
}
export function stringSelect(
	name: string,
	run: Handler<StringSelectMenuInteraction>,
	argCount?: number
) {
	return { kind: 'stringSelect' as const, name, run, argCount };
}
export function modalSubmit(
	name: string,
	run: Handler<ModalSubmitInteraction>,
	argCount?: number
) {
	return { kind: 'modalSubmit' as const, name, run, argCount };
}

type Registration = ReturnType<
	typeof button | typeof stringSelect | typeof modalSubmit
>;

export function indexControls(registrations: readonly Registration[]) {
	function byName<I extends Control>(actions: Action<I>[]) {
		const map = new Map<string, Action<I>>();
		for (const action of actions) {
			if (
				!action.name ||
				action.name.includes(':') ||
				map.has(action.name)
			)
				throw new Error(
					`Invalid or duplicate Discord action name: ${action.name}`
				);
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

export function inHunt<I extends Control>(
	run: (
		context: PuzzlehuntContext,
		interaction: I,
		args: readonly string[]
	) => Promise<void>
): Handler<I> {
	return (interaction, args, work) =>
		work.withHunt((context) => run(context, interaction, args));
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
	async function dispatch<I extends Control>(
		control: I,
		actions: ReadonlyMap<string, Action<I>>
	) {
		const [name, ...args] = control.customId.split(':');
		const action = actions.get(name);
		if (!action) return defer();
		if (action.argCount !== undefined && action.argCount !== args.length) {
			await control.reply({
				content: 'This control has invalid arguments.',
				flags: MessageFlags.Ephemeral,
			});
			return;
		}
		await action.run(control, args, work);
	}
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
	} else if (interaction.isButton())
		return dispatch(interaction, client.interactions.buttons);
	else if (interaction.isStringSelectMenu())
		return dispatch(interaction, client.interactions.selects);
	else if (interaction.isModalSubmit())
		return dispatch(interaction, client.interactions.modals);
	// Keep the existing acknowledgement for unregistered interactions.
	await defer();
}
