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

/** A named operation for a control of type `I`. Each action provides exactly one handler. */
export type Action<I extends Control> = {
	/** First segment of the custom ID. Names must be nonempty and unique within each control kind. */
	name: string;
	/** Exact number of segments after the action name. Defaults to zero. */
	argCount?: number;
} & (
	| {
			/** Runs immediately and owns the initial Discord response, e.g. opening a modal. */
			run: (interaction: I, args: readonly string[]) => Promise<void>;
			runWithHunt?: never;
	  }
	| {
			/** Runs in the guild queue with the active hunt after the dispatcher acknowledges the interaction. */
			runWithHunt: (
				context: PuzzlehuntContext,
				interaction: I,
				args: readonly string[]
			) => Promise<void>;
			/** Defaults to a new private reply. A component on a private message can defer an update to that message instead. */
			acknowledgement?: I extends ModalSubmitInteraction
				? never
				: 'updatePrivateMessage';
			run?: never;
	  }
);
