import type { CartesianGridPuzzle } from './lib/cartesian-grid-puzzle.js';
import type { PuzzleDefinition } from './lib/puzzle.js';
import type { GridType } from './lib/grid/ast.js';
import type { PuzzleScene } from './lib/scene/scene.js';

export interface PuzzleParser<TPuzzle = CartesianGridPuzzle<unknown>> {
	/** Example input shared by the catalog and the parser's solver test suite. */
	readonly example: string;
	fromText(text: string): TPuzzle;
	/** Render givens without building a solver model. */
	preview?(text: string): PuzzleScene;
	/** Align the input without solving it. */
	format?(text: string): string;
}

export interface GridVariant {
	type: GridType;
	instructions: string;
	parser: PuzzleParser<
		CartesianGridPuzzle<unknown> | PuzzleDefinition<string, unknown>
	>;
}

export type PuzzleRegistration = {
	name: string;
	instructions: string;
	/** The existing parser is the default. Variants opt into additional geometries. */
	defaultGrid?: GridType;
	variants?: readonly GridVariant[];
} & (
	| { gridFormat?: 'double-resolution' | 'clue-lists'; parser: PuzzleParser }
	| {
			gridFormat: 'plain-text';
			parser: PuzzleParser<PuzzleDefinition<string, unknown>>;
	  }
);

export function gridVariant(
	definition: PuzzleRegistration,
	type = definition.defaultGrid ?? 'square'
): GridVariant {
	if (type === (definition.defaultGrid ?? 'square')) {
		return {
			type,
			instructions: definition.instructions,
			parser: definition.parser,
		};
	}
	const variant = definition.variants?.find((option) => option.type === type);
	if (!variant) {
		throw new Error(`${definition.name} does not support ${type} grids.`);
	}
	return variant;
}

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
	const types = new Set<GridType>([definition.defaultGrid ?? 'square']);
	for (const { type } of definition.variants ?? []) {
		if (types.has(type)) {
			throw new Error(`Duplicate ${type} grid for ${name}.`);
		}
		types.add(type);
	}
	registerPuzzleType({ name, ...rest });
	for (const alias of aliases ?? []) {
		registerPuzzleType({ name: alias, ...rest });
	}
}
