import type { CartesianGridPuzzle } from './lib/cartesian-grid-puzzle.js';
import type { PuzzleDefinition } from './lib/puzzle.js';
import type { GridDocument, GridType } from './lib/grid/ast.js';
import { parseGrid } from './lib/grid/parser.js';
import { formatGrid } from './lib/grid/formatter.js';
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

type CatalogPuzzle =
	| CartesianGridPuzzle<unknown>
	| PuzzleDefinition<string, unknown>;

export interface GridVariant<TPuzzle extends CatalogPuzzle = CatalogPuzzle> {
	type: GridType;
	instructions: string;
	parser: PuzzleParser<TPuzzle>;
}

export type PuzzleRegistration = {
	name: string;
	instructions: string;
} & (
	| { gridFormat?: 'double-resolution' | 'clue-lists'; parser: PuzzleParser }
	| {
			gridFormat: 'grid';
			grids: readonly GridVariant[];
			parser: PuzzleParser<CatalogPuzzle>;
	  }
	| {
			gridFormat: 'plain-text';
			parser: PuzzleParser<PuzzleDefinition<string, unknown>>;
	  }
);

/** Resolve the input controls and solver parser from the same catalog entry. */
export function puzzleInput(
	definition: PuzzleRegistration,
	type?: GridType
): Pick<GridVariant, 'instructions' | 'parser'> {
	if (
		type === undefined ||
		(type === 'square' &&
			definition.gridFormat !== 'grid' &&
			definition.gridFormat !== 'plain-text')
	) {
		return definition;
	}
	const variant =
		definition.gridFormat === 'grid' &&
		definition.grids.find((option) => option.type === type);
	if (!variant) {
		throw new Error(`${definition.name} does not support ${type} grids.`);
	}
	return variant;
}

/** Declare grid syntax once. The first geometry is the default. */
export interface GridPuzzleRegistration<
	T extends GridType,
	TPuzzle extends CatalogPuzzle
> {
	name: string;
	aliases?: string[];
	instructions: string;
	grids: Record<T, { example: string; instructions?: string }>;
	layerCount?: number;
	/** The document discriminant can select entirely different puzzle implementations. */
	parser: {
		fromGrid(document: GridDocument<T>): TPuzzle;
	};
	/** Optional preview of a parsed puzzle, before building a model. */
	preview?(puzzle: TPuzzle): PuzzleScene;
}

/** Adapt document-based puzzles to the same text entry points as legacy parsers. */
export function registerGridPuzzle<
	T extends GridType,
	TPuzzle extends CatalogPuzzle
>({
	name,
	aliases,
	instructions,
	grids,
	parser,
	preview,
	layerCount = 1,
}: GridPuzzleRegistration<T, TPuzzle>) {
	const variants: GridVariant<TPuzzle>[] = [];
	for (const type in grids) {
		if (!Object.hasOwn(grids, type)) {
			continue;
		}
		const entry = grids[type];
		const fromText = (text: string) =>
			parser.fromGrid(parseGrid(text, type, layerCount));
		variants.push({
			type,
			instructions: entry.instructions ?? instructions,
			parser: {
				example: entry.example,
				fromText,
				format: (text) =>
					formatGrid(parseGrid<GridType>(text, type, layerCount)),
				preview: preview && ((text) => preview(fromText(text))),
			},
		});
	}
	const first = variants[0];
	if (!first) {
		throw new Error(`Expected at least one grid for ${name}.`);
	}
	const registration = {
		name,
		aliases,
		gridFormat: 'grid',
		grids: variants,
		instructions: first.instructions,
		parser: first.parser,
	} satisfies AliasedPuzzleRegistration;
	registerPuzzle(registration);
	return registration;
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
	registerPuzzleType({ name, ...rest });
	for (const alias of aliases ?? []) {
		registerPuzzleType({ name: alias, ...rest });
	}
}
