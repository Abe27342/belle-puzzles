import type { PuzzleDefinition } from './lib/puzzle.js';
import type { GridDocument, GridType } from './lib/grid/ast.js';
import { parseGrid } from './lib/grid/parser.js';
import { formatGrid } from './lib/grid/formatter.js';
import type { PuzzleScene } from './lib/scene/scene.js';

type CatalogPuzzle = PuzzleDefinition<unknown>;

export interface PuzzleParser<TPuzzle extends CatalogPuzzle = CatalogPuzzle> {
	/** Example input shared by the catalog and the parser's solver test suite. */
	readonly example: string;
	fromText(text: string): TPuzzle;
	/** Render givens without building a solver model. */
	preview?(text: string): PuzzleScene;
	/** Align the input without solving it. */
	format?(text: string): string;
}

export interface PuzzleInput<TPuzzle extends CatalogPuzzle = CatalogPuzzle> {
	geometry?: GridType;
	instructions: string;
	parser: PuzzleParser<TPuzzle>;
}

export interface PuzzleRegistration<
	TPuzzle extends CatalogPuzzle = CatalogPuzzle
> {
	name: string;
	syntax: 'grid' | 'double-resolution' | 'clue-lists' | 'plain-text';
	/** All solvers provide text. Some also provide diagrams. */
	diagrams: boolean;
	/** The first input is the default. */
	inputs: readonly PuzzleInput<TPuzzle>[];
}

/** Resolve the input controls and solver parser from the same catalog entry. */
export function puzzleInput<TPuzzle extends CatalogPuzzle>(
	definition: PuzzleRegistration<TPuzzle>,
	type?: GridType
): PuzzleInput<TPuzzle> {
	if (type === undefined) {
		return definition.inputs[0];
	}
	const variant = definition.inputs.find((input) => input.geometry === type);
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
	diagrams?: boolean;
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

/** Provide text parsing and formatting for each supported geometry. */
export function registerGridPuzzle<
	T extends GridType,
	TPuzzle extends CatalogPuzzle
>({
	name,
	aliases,
	diagrams = true,
	instructions,
	grids,
	parser,
	preview,
	layerCount = 1,
}: GridPuzzleRegistration<T, TPuzzle>) {
	const inputs: PuzzleInput<TPuzzle>[] = [];
	for (const type in grids) {
		if (!Object.hasOwn(grids, type)) {
			continue;
		}
		const entry = grids[type];
		const fromText = (text: string) =>
			parser.fromGrid(parseGrid(text, type, layerCount));
		inputs.push({
			geometry: type,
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
	if (!inputs.length) {
		throw new Error(`Expected at least one grid for ${name}.`);
	}
	const registration: PuzzleRegistration<TPuzzle> = {
		name,
		syntax: 'grid',
		diagrams,
		inputs,
	};
	registerWithAliases(registration, aliases);
	return registration;
}
export interface AliasedPuzzleRegistration {
	name: string;
	aliases?: string[];
	syntax?: PuzzleRegistration['syntax'];
	diagrams?: boolean;
	instructions: string;
	parser: PuzzleParser;
}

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

function registerWithAliases(
	definition: PuzzleRegistration,
	aliases: string[] = []
) {
	registerPuzzleType(definition);
	for (const name of aliases) {
		registerPuzzleType({ ...definition, name });
	}
}

export function registerPuzzle({
	name,
	aliases,
	syntax = 'grid',
	diagrams = true,
	instructions,
	parser,
}: AliasedPuzzleRegistration): void {
	const geometry = syntax === 'plain-text' ? undefined : 'square';
	registerWithAliases(
		{
			name,
			syntax,
			diagrams,
			inputs: [{ geometry, instructions, parser }],
		},
		aliases
	);
}
