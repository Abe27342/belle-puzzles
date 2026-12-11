import type {
	ButtonInteraction,
	ModalSubmitInteraction,
	StringSelectMenuInteraction,
} from 'discord.js';
import type { PuzzlehuntContext } from './puzzlehunt-context.js';

/** A Discord interaction routed by its custom ID, rather than a slash command name. */
export type Control =
	| ButtonInteraction
	| StringSelectMenuInteraction
	| ModalSubmitInteraction;

/** Work that runs inside the guild queue once the active hunt has been loaded. */
type HuntAction = (context: PuzzlehuntContext) => Promise<void>;

/** Hunt access available to a control handler. Neither method runs until called. */
export interface ControlWork {
	/**
	 * Acknowledge before waiting for the guild queue, then load the active hunt
	 * and run the action. If there is no active hunt, the action is not run.
	 * The default is a deferred private reply; pass a callback to acknowledge
	 * differently (for example, to update the original message).
	 */
	withHunt(
		run: HuntAction,
		acknowledge?: () => Promise<unknown>
	): Promise<void>;
	/**
	 * Read the active hunt without acknowledging or entering the guild queue.
	 * Returns undefined if there is no active hunt. Use this when the handler
	 * must choose its own initial response, such as opening a modal.
	 */
	loadHunt(): Promise<PuzzlehuntContext | undefined>;
}

/**
 * Receives the interaction narrowed to its registered kind and the raw segments
 * after the action name: `pick:round:next` passes `['round', 'next']`.
 * A bare `pick` passes `[]`. The handler owns its initial response unless it
 * delegates acknowledgement to {@link ControlWork.withHunt} or {@link inHunt}.
 */
export type Handler<I extends Control> = (
	interaction: I,
	args: readonly string[],
	work: ControlWork
) => Promise<void>;

/** The part of a registration shared by all three kinds of control. */
export interface Action<I extends Control> {
	/** First custom-ID segment: nonempty, colon-free, and unique within this kind. */
	name: string;
	run: Handler<I>;
	/** Exact number of trailing segments; 0 requires a bare ID, omitted accepts any count. */
	argCount?: number;
}

/** Register a button click; `run` receives a ButtonInteraction. */
export function button(
	name: string,
	run: Handler<ButtonInteraction>,
	argCount?: number
) {
	return { kind: 'button' as const, name, run, argCount };
}

/** Register a string select; selected options are on `interaction.values`, not in the ID arguments. */
export function stringSelect(
	name: string,
	run: Handler<StringSelectMenuInteraction>,
	argCount?: number
) {
	return { kind: 'stringSelect' as const, name, run, argCount };
}

/** Register submission of a modal by its custom ID, independently of the button that opened it. */
export function modalSubmit(
	name: string,
	run: Handler<ModalSubmitInteraction>,
	argCount?: number
) {
	return { kind: 'modalSubmit' as const, name, run, argCount };
}

/** An action paired with its Discord kind; a button and a modal may use the same action name. */
export type Registration = ReturnType<
	typeof button | typeof stringSelect | typeof modalSubmit
>;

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
