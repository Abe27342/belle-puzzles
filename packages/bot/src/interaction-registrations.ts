import type {
	ButtonInteraction,
	ModalSubmitInteraction,
	StringSelectMenuInteraction,
} from 'discord.js';
import type { PuzzlehuntContext } from './puzzlehunt-context.js';

/** The interaction Discord sends when a user clicks a button, chooses from a string select, or submits a modal. */
export type Control =
	| ButtonInteraction
	| StringSelectMenuInteraction
	| ModalSubmitInteraction;

/**
 * A routing entry that binds a kind of control and an action name to a handler.
 * For example, a button with custom ID `pick:round:next` uses the `button`
 * registration named `pick`. A modal can have its own `pick` registration.
 */
export type Registration = ReturnType<
	typeof button | typeof stringSelect | typeof modalSubmit
>;

/** A named operation for a control of type `I`. */
export interface Action<I extends Control> {
	/** First segment of the custom ID. Names must be nonempty and unique within each control kind. */
	name: string;
	/** Callback the dispatcher invokes when the name and argument count match. */
	run: Handler<I>;
	/** Expected number of colon-separated segments after the name. Zero requires a bare name; omitting the count allows any number. */
	argCount?: number;
}

/**
 * The callback for a matched interaction. It receives the Discord payload,
 * the custom-ID arguments in order (`['round', 'next']` in the `pick` example),
 * and access to the guild's active hunt. It owns the initial response to Discord.
 */
export type Handler<I extends Control> = (
	interaction: I,
	args: readonly string[],
	work: ControlWork
) => Promise<void>;

/** The hunt lookup and scheduling operations available to a handler for this interaction. */
export interface ControlWork {
	/**
	 * Acknowledge the interaction, wait for the guild queue, and call `run` if
	 * the guild has an active hunt. The default acknowledgement defers a private
	 * reply. A handler can supply its own, such as a deferred message update.
	 */
	withHunt(
		run: HuntAction,
		acknowledge?: () => Promise<unknown>
	): Promise<void>;
	/**
	 * Look up the active hunt outside the guild queue. The handler retains
	 * responsibility for the initial response, such as opening a modal.
	 * Returns `undefined` when the guild has no active hunt.
	 */
	loadHunt(): Promise<PuzzlehuntContext | undefined>;
}

/** A callback that receives the active hunt context when its turn in the guild queue begins. */
type HuntAction = (context: PuzzlehuntContext) => Promise<void>;

/** Create a registration for a button click. */
export function button(
	name: string,
	run: Handler<ButtonInteraction>,
	argCount?: number
) {
	return { kind: 'button' as const, name, run, argCount };
}

/** Create a registration for a string select. The user's selections are available in `interaction.values`. */
export function stringSelect(
	name: string,
	run: Handler<StringSelectMenuInteraction>,
	argCount?: number
) {
	return { kind: 'stringSelect' as const, name, run, argCount };
}

/** Create a registration for a modal submission using the modal's custom ID. */
export function modalSubmit(
	name: string,
	run: Handler<ModalSubmitInteraction>,
	argCount?: number
) {
	return { kind: 'modalSubmit' as const, name, run, argCount };
}

/** Adapt a hunt action to a handler that defers privately and executes in the guild queue. */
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
