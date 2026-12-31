import type { Arith, Context, Expr, Model, Solver } from 'z3-solver';
import type {
	CartesianGraphTypes,
	CartesianGridGraph,
	ConcreteGraphTypes,
} from './graph/index.js';
import type { BuiltPuzzle } from './puzzle.js';
import {
	createGraphOutput,
	GraphOutput,
	RenderBinding,
	variable,
} from './graph-output.js';
import { createForceGetMap, ForceGetMap, oob } from './utils.js';

/**
 * A {@link BuiltPuzzle} model represented by finite integer values assigned to keys of type `TKey`.
 *
 * @remarks
 * Several helper functions provide convenient ways to create and manipulate value models for grid-based puzzles.
 *
 * Common variants include creating indicator variables for each edge or vertex.
 */
export interface ValueModel<
	TKey,
	TValue extends number,
	TGraph extends ConcreteGraphTypes<TGraph>
> extends BuiltPuzzle<TGraph, Map<TKey, TValue>> {
	variables: ForceGetMap<TKey, Arith<string>>;
}

export interface GridValueModelProps {
	grid: CartesianGridGraph;
	output?: GraphOutput<CartesianGraphTypes>;
}

export interface ValueModelOptions<
	TKey,
	TValue extends number,
	TGraph extends ConcreteGraphTypes<TGraph>
> {
	/** All keys for which values will be assigned. */
	keys: Iterable<TKey>;
	/** Domain of possible values to assign. */
	values: readonly TValue[];
	output?: GraphOutput<TGraph>;
	bind(output: GraphOutput<TGraph>, key: TKey, binding: RenderBinding): void;
	/** Name of the variable corresponding to the given key. */
	name(key: TKey): string;
	/** Omit to format decoded values with String instead of a glyph table. */
	glyphs?(key: TKey): Record<TValue, string>;
}

/** Decode evaluated integer numerals against a non-empty finite integer domain. */
export function createValueDecoder<T extends number>(
	values: readonly T[]
): (assignment: Expr<string>) => T {
	const domain = new Set(values);
	if (
		domain.size === 0 ||
		[...domain].some((value) => !Number.isSafeInteger(value))
	) {
		throw new Error('Values must be a non-empty domain of safe integers');
	}
	return (assignment) => {
		if (!assignment.ctx.isIntVal(assignment)) {
			throw new Error('Expected an integer value assignment');
		}
		const decoded = toSafeNumber(assignment.value()) as T;
		if (!domain.has(decoded)) {
			throw new Error(`Invalid value assignment: ${decoded}`);
		}
		return decoded;
	};
}

function toSafeNumber(bigIntVal: bigint) {
	if (
		bigIntVal > BigInt(Number.MAX_SAFE_INTEGER) ||
		bigIntVal < BigInt(Number.MIN_SAFE_INTEGER)
	) {
		throw new RangeError('BigInt exceeds safe Number range');
	}
	return Number(bigIntVal);
}

/** The part of a finite-domain model shared by graph and text outputs. */
export interface ValueVariables<TKey, TValue extends number> {
	variables: ForceGetMap<TKey, Arith<string>>;
	keyAssignments: readonly Expr<string>[];
	decode(assignment: Expr<string>): TValue;
	decodeSolution(model: Model<string>): Map<TKey, TValue>;
}

/** Declare and decode keyed integer values without deciding how to display them. */
export function createValueVariables<TKey, const TValue extends number>(
	context: Context<string>,
	solver: Solver<string>,
	options: {
		keys: Iterable<TKey>;
		values: readonly TValue[];
		name(key: TKey, index: number): string;
	}
): ValueVariables<TKey, TValue> {
	const decode = createValueDecoder(options.values);
	const domain = [...new Set(options.values)].sort((a, b) => a - b);
	const minimum = domain[0];
	const maximum = domain[domain.length - 1];
	const contiguous = domain.every(
		(value, index) => value === minimum + index
	);
	const variables = createForceGetMap<TKey, Arith<string>>();
	let index = 0;
	for (const key of options.keys) {
		const expression = context.Int.const(options.name(key, index++));
		solver.add(
			contiguous
				? expression.ge(minimum).and(expression.le(maximum))
				: context.Or(...domain.map((value) => expression.eq(value)))
		);
		variables.set(key, expression);
	}
	return {
		variables,
		decode,
		keyAssignments: [...variables.values()],
		decodeSolution(model: Model<string>) {
			return new Map(
				Array.from(variables, ([key, expression]) => [
					key,
					decode(model.eval(expression, true)),
				])
			);
		},
	};
}

export function createValueModel<
	TKey,
	const TValue extends number,
	TGraph extends ConcreteGraphTypes<TGraph>
>(
	context: Context<string>,
	solver: Solver<string>,
	options: ValueModelOptions<TKey, TValue, TGraph>
): ValueModel<TKey, TValue, TGraph> {
	const entries = Array.from(options.keys, (key) => ({
		key,
		glyphs: options.glyphs?.(key),
	}));
	if (options.glyphs) {
		for (const { glyphs } of entries) {
			for (const value of options.values) {
				if (typeof glyphs?.[value] !== 'string') {
					throw new Error(`Missing value glyph for value ${value}`);
				}
			}
		}
	}
	const { variables, decode, keyAssignments, decodeSolution } =
		createValueVariables(context, solver, {
			keys: entries.map(({ key }) => key),
			values: options.values,
			name: (key) => options.name(key),
		});
	const output = createGraphOutput<TGraph>(options.output);
	for (const { key, glyphs } of entries) {
		options.bind(
			output,
			key,
			variable(
				variables.forceGet(key),
				decode,
				glyphs === undefined ? undefined : (value) => glyphs[value]
			)
		);
	}
	return { variables, output, keyAssignments, decodeSolution };
}
