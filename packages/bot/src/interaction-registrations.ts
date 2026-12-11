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
 * A routing entry for one control kind and action name. Discord custom IDs
 * have the form `name:arg1:arg2`. Register only the first segment as `name`.
 * For example, a button with ID `pick:round:next` matches a button registration
 * named `pick` with `argCount: 2`. Its handler receives `['round', 'next']`.
 * A modal can register `pick` separately.
 *
 * A bare ID has zero arguments, the default. The dispatcher checks the exact
 * count before calling the handler. Every colon is a separator, so `pick:`
 * has one empty-string argument. Handlers validate the argument values.
 */
export type Registration =
	| ({ kind: 'button' } & Action<ButtonInteraction>)
	| ({ kind: 'stringSelect' } & Action<StringSelectMenuInteraction>)
	| ({ kind: 'modalSubmit' } & Action<ModalSubmitInteraction>);

/** A named operation for a control of type `I`. */
export interface Action<I extends Control> {
	/** First segment of the custom ID. Names must be nonempty and unique within each control kind. */
	name: string;
	/** Callback the dispatcher invokes when the name and argument count match. */
	run: Handler<I>;
	/** Exact number of segments after the action name. Defaults to zero. */
	argCount?: number;
}

/**
 * The callback for a matched interaction. It receives the Discord payload,
 * the raw custom-ID arguments in order,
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
