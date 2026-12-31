import type { Solver } from 'z3-solver';
import type { PlanarGraph } from '../graph/grid.js';
import type { ContextExtended, PuzzleDefinition } from '../puzzle.js';
import { formatDigit } from '../puzzle-numbers.js';
import type { PuzzleScene } from '../scene/scene.js';
import type { ValueVariables } from '../value-model.js';
import type { CellGridType, GridCell, GridDocument } from './ast.js';
import { formatGrid } from './formatter.js';
import {
	createLatticeGrid,
	type LatticeGrid,
	type LatticeGridTypes,
} from './lattice-grid.js';

type Face = LatticeGridTypes['face'];
type Values = ReadonlyMap<Face, number>;

/** Adapt a single layer of numeric cell values to the lattice text and scene outputs. */
export function createLatticeValuePuzzle(
	document: GridDocument<CellGridType>,
	options: {
		parseClue(source: string, cell: GridCell): number | undefined;
		renderer(
			grid: LatticeGrid,
			givens: Values
		): (solution?: Values) => PuzzleScene;
		build(
			context: ContextExtended<string>,
			solver: Solver<string>,
			graph: PlanarGraph<LatticeGridTypes>,
			givens: Values
		): ValueVariables<Face, number>;
	}
): PuzzleDefinition<string, Map<Face, number>> & { preview(): PuzzleScene } {
	if (document.layers.length !== 1) {
		throw new Error('Expected one layer of cell values.');
	}
	const grid = createLatticeGrid(document);
	const givens = new Map<Face, number>();
	for (const [face, [cell]] of grid.cells) {
		const value = options.parseClue(document.source, cell);
		if (value !== undefined) {
			givens.set(face, value);
		}
	}
	const renderScene = options.renderer(grid, givens);
	return {
		preview: () => renderScene(),
		build(context, solver) {
			const model = options.build(context, solver, grid.patch, givens);
			return {
				...model,
				renderScene,
				output: {
					resolve(assignment) {
						const replacements = new Map<GridCell, string>();
						for (const [face, [cell]] of grid.cells) {
							const expression = model.variables.forceGet(face);
							const value = model.decode(
								assignment.eval(expression, true)
							);
							replacements.set(cell, formatDigit(value));
						}
						return formatGrid(document, replacements);
					},
				},
			};
		},
	};
}
