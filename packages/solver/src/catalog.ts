import type { CartesianGridPuzzle } from './lib/cartesian-grid-puzzle.js';
import type { PuzzleDefinition } from './lib/puzzle.js';

export interface PuzzleParser<TPuzzle = CartesianGridPuzzle<unknown>> {
	/** Example input shared by the catalog and the parser's solver test suite. */
	readonly example: string;
	fromText(text: string): TPuzzle;
}

export type PuzzleRegistration = {
	name: string;
	instructions: string;
} & (
	| { gridFormat?: 'double-resolution' | 'clue-lists'; parser: PuzzleParser }
	| {
			gridFormat: 'plain-text';
			parser: PuzzleParser<PuzzleDefinition<string, unknown>>;
	  }
);

export type AliasedPuzzleRegistration = PuzzleRegistration & {
	aliases?: string[];
};

const registrations: Record<string, PuzzleRegistration> = {};

export const puzzleTypes: Readonly<Record<string, PuzzleRegistration>> =
	registrations;

export function isPuzzleType(value: string): boolean {
	return Object.prototype.hasOwnProperty.call(registrations, value);
}

function registerPuzzleType(definition: PuzzleRegistration): void {
	const type = definition.name;
	if (isPuzzleType(type)) {
		throw new Error(`Puzzle type "${type}" is already registered.`);
	}

	Object.defineProperty(registrations, type, {
		value: Object.freeze(definition),
		enumerable: true,
	});
}

export function registerPuzzle(definition: AliasedPuzzleRegistration): void {
	const { name, aliases, ...rest } = definition;
	registerPuzzleType({ name, ...rest });
	for (const alias of aliases ?? []) {
		registerPuzzleType({ name: alias, ...rest });
	}
}
