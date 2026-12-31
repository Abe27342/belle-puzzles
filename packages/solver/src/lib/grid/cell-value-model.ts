import type { Context, Solver } from 'z3-solver';
import {
	outputFactories,
	renderCartesianGrid,
} from '../cartesian-grid-puzzle.js';
import { variable, type RenderBinding } from '../graph-output.js';
import type { PuzzleModel } from '../puzzle.js';
import { formatDigit } from '../puzzle-numbers.js';
import { createValueVariables, type ValueVariables } from '../value-model.js';
import type { GridCell } from './ast.js';
import type { CellFace, CellGrid } from './cell-grid.js';
import { formatGrid } from './formatter.js';

export interface CellValueModel<V extends number>
	extends PuzzleModel<Map<CellFace, V>> {
	variables: ValueVariables<CellFace, V>['variables'];
}

/** Declare one integer per cell and bind it to the board's text display. */
export function createCellValueModel<const V extends number>(
	context: Context<string>,
	solver: Solver<string>,
	grid: CellGrid,
	{
		values,
		fixedValues,
		separateRegions = false,
	}: {
		values: readonly V[];
		fixedValues?: Iterable<readonly [CellFace, number]>;
		/** Omit square text dividers between equal neighbors. */
		separateRegions?: boolean;
	}
): CellValueModel<V> {
	const model = createValueVariables<CellFace, V>(context, solver, {
		keys: grid.cells.keys(),
		values,
		name: (_, index) => `cell_${index}`,
	});
	for (const [face, value] of fixedValues ?? []) {
		solver.add(model.variables.forceGet(face).eq(value));
	}
	const { variables, keyAssignments, decodeSolution } = model;
	const output = cellOutput(grid, model, separateRegions);
	return {
		variables,
		keyAssignments,
		resolve(assignment) {
			return {
				output: output.resolve(assignment),
				solution: decodeSolution(assignment),
			};
		},
	};
}

function cellOutput(
	grid: CellGrid,
	model: ValueVariables<CellFace, number>,
	separateRegions: boolean
): RenderBinding {
	if (grid.gridType !== 'square') {
		return {
			resolve(assignment) {
				const replacements = new Map<GridCell, string>();
				for (const [face, [cell]] of grid.cells) {
					const expression = model.variables.forceGet(face);
					replacements.set(
						cell,
						formatDigit(
							model.decode(assignment.eval(expression, true))
						)
					);
				}
				return formatGrid(grid.document, replacements);
			},
		};
	}
	const output = outputFactories.linedGrid(grid.patch);
	for (const face of grid.patch.faces()) {
		output.faces.set(
			face,
			variable(model.variables.forceGet(face), model.decode)
		);
	}
	if (separateRegions) {
		for (const edge of grid.patch.edges()) {
			const [a, b] = edge.incidentFaces();
			if (b) {
				const boundary = model.variables
					.forceGet(a)
					.neq(model.variables.forceGet(b));
				output.edges.set(
					edge,
					variable(
						boundary,
						(value) => value.ctx.isTrue(value),
						(divider) =>
							divider ? (edge.isHorizontal ? '-' : '|') : ' '
					)
				);
			}
		}
	}
	return {
		resolve: (assignment) =>
			renderCartesianGrid(grid.patch, output.resolve(assignment)),
	};
}
