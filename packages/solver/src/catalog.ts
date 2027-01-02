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
	/** Align the input without solving it. */
	format?(text: string): string;
}

export interface GridParser<TPuzzle extends CatalogPuzzle = CatalogPuzzle>
	extends PuzzleParser<TPuzzle> {
	/** Render givens without building a solver model. */
	preview(text: string): PuzzleScene;
}

type GridSyntax = 'grid' | 'double-resolution' | 'clue-lists';

export interface GridInput<TPuzzle extends CatalogPuzzle = CatalogPuzzle> {
	geometry: GridType;
	instructions: string;
	parser: GridParser<TPuzzle>;
}

interface TextInput<TPuzzle extends CatalogPuzzle> {
	geometry?: undefined;
	instructions: string;
	parser: PuzzleParser<TPuzzle>;
}

export type PuzzleInput<TPuzzle extends CatalogPuzzle = CatalogPuzzle> =
	| GridInput<TPuzzle>
	| TextInput<TPuzzle>;

export function isGridInput<TPuzzle extends CatalogPuzzle>(
	input: PuzzleInput<TPuzzle>
): input is GridInput<TPuzzle> {
	return input.geometry !== undefined;
}

export type PuzzleRegistration<TPuzzle extends CatalogPuzzle = CatalogPuzzle> =
	{
		name: string;
	} & (
		| { syntax: GridSyntax; inputs: readonly GridInput<TPuzzle>[] }
		| { syntax: 'plain-text'; inputs: readonly TextInput<TPuzzle>[] }
	);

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

type GridPuzzle = CatalogPuzzle & { preview(): PuzzleScene };

/** Clue lists define the board themselves, without a grid document or formatter. */
export function registerClueLists<T extends GridType>(
	name: string,
	aliases: string[],
	grids: Record<
		T,
		{
			example: string;
			instructions: string;
			fromText(text: string): GridPuzzle;
		}
	>
) {
	const inputs: GridInput<GridPuzzle>[] = [];
	for (const geometry in grids) {
		const { example, instructions, fromText } = grids[geometry];
		inputs.push({
			geometry,
			instructions,
			parser: {
				example,
				fromText,
				preview: (text) => fromText(text).preview(),
			},
		});
	}
	const registration = { name, syntax: 'clue-lists' as const, inputs };
	registerWithAliases(registration, aliases);
	return registration;
}

/** Declare grid syntax once. The first geometry is the default. */
export interface GridPuzzleRegistration<
	T extends GridType,
	TPuzzle extends GridPuzzle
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
}

/** Provide text parsing and formatting for each supported geometry. */
export function registerGridPuzzle<
	T extends GridType,
	TPuzzle extends GridPuzzle
>({
	name,
	aliases,
	instructions,
	grids,
	parser,
	layerCount = 1,
}: GridPuzzleRegistration<T, TPuzzle>) {
	const inputs: GridInput<TPuzzle>[] = [];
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
				preview: (text) => fromText(text).preview(),
			},
		});
	}
	if (!inputs.length) {
		throw new Error(`Expected at least one grid for ${name}.`);
	}
	const registration: PuzzleRegistration<TPuzzle> = {
		name,
		syntax: 'grid',
		inputs,
	};
	registerWithAliases(registration, aliases);
	return registration;
}
export type AliasedPuzzleRegistration = {
	name: string;
	aliases?: string[];
	instructions: string;
} & (
	| { syntax?: GridSyntax; parser: GridParser }
	| { syntax: 'plain-text'; parser: PuzzleParser }
);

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
	syntax,
	instructions,
	parser,
}: AliasedPuzzleRegistration): void {
	registerWithAliases(
		syntax === 'plain-text'
			? { name, syntax, inputs: [{ instructions, parser }] }
			: {
					name,
					syntax: syntax ?? 'grid',
					inputs: [{ geometry: 'square', instructions, parser }],
			  },
		aliases
	);
}
