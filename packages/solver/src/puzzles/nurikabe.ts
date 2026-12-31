import { registerPuzzle } from '../catalog.js';
import {
	Arith,
	CartesianGridPuzzle,
	constant,
	ContextExtended,
	createCellValueModel,
	outputFactories,
	parseNumber,
	parseFaceClues,
	Point,
	type FaceGridSizeProps,
	type GridFace,
	type Solver,
	type CellValueModel,
	type CellValueSolution,
} from '../lib/index.js';

export interface NurikabePuzzleProps extends FaceGridSizeProps {
	givens: ConstructionGiven[];
}

interface Given {
	face: GridFace;
	/**
	 * Value of the Nurikabe cell at this face.
	 */
	value: number;
}

/**
 * @remarks
 * Used only prior to constructing a {@link NurikabePuzzle}.
 *
 * {@link Given} is more convenient to work with once the grid has been constructed.
 */
interface ConstructionGiven {
	coord: Point;
	value: number;
}

type NurikabeModel = CellValueModel<number>;

type NurikabeSolution = CellValueSolution<number>;

export class NurikabePuzzle extends CartesianGridPuzzle<NurikabeSolution> {
	// https://en.wikipedia.org/wiki/Nurikabe_(puzzle)
	static readonly example = `
2........2
......2...
.2..7.....
..........
......3.3.
..2....3..
2..4......
..........
.1....2.4.
`.trim();

	static {
		registerPuzzle({
			name: 'Nurikabe',
			instructions: 'Enter a rectangular grid of numeric cell clues.',
			parser: NurikabePuzzle,
		});
	}

	#givens: Given[];

	constructor(props: NurikabePuzzleProps) {
		super(props, outputFactories.faceOnlyGrid);

		this.#givens = props.givens.map((p) => ({
			face: this.grid.getFace(p.coord),
			value: p.value,
		}));
		for (const given of this.#givens) {
			if (!given.face.isInBounds()) {
				throw new Error(`Given at ${given.face} is out of bounds`);
			}
		}
	}

	/**
	 * @param text Text representation of the Nurikabe puzzle grid.
	 */
	public static fromText(text: string) {
		return new NurikabePuzzle(
			parseFaceClues(text, ([value], coord) => parseNumber(value, coord))
		);
	}

	public override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	): NurikabeModel {
		const grid = this.grid;
		const { And, Or, Bound, If, SumArray } = context;

		const islandIds = Array.from(
			{ length: this.#givens.length + 1 },
			(_, i) => i
		);
		const model = createCellValueModel(context, solver, this, {
			values: islandIds,
			glyphs: Array.from({ length: islandIds.length }, (_, i) =>
				i === this.#givens.length ? '#' : '.'
			),
			scene: {
				tile: (island) =>
					island === this.#givens.length
						? { kind: 'shade' }
						: { kind: 'blank' },
				givens: new Map(
					this.#givens.map(({ face, value }) => [
						face,
						[{ kind: 'number', value }],
					])
				),
			},
		});

		for (const { face, value } of this.#givens) {
			model.output.faces.set(face, constant(value));
		}

		// face is assigned to island i iff it is part of the island at this.#givens[i].
		const islandAssignments = model.variables;
		const isSea = (v: Arith<string>) => v.eq(this.#givens.length);

		let max = 0;
		const givenFaces = new Set<GridFace>();
		for (const [i, given] of this.#givens.entries()) {
			givenFaces.add(given.face);
			max = Math.max(max, given.value);
			solver.add(islandAssignments.forceGet(given.face).eq(i));

			const facesWithThisAssignment = Array.from(grid.faces(), (v) =>
				If(islandAssignments.forceGet(v).eq(i), 1, 0)
			);
			solver.add(SumArray(facesWithThisAssignment).eq(given.value));
		}

		// A cell touching two clues must be sea to keep their islands separate.
		let simplyDeducedSea: GridFace | undefined;
		for (const face of grid.faces()) {
			let adjacentClues = 0;
			for (const neighbor of face.neighbors()) {
				if (givenFaces.has(neighbor)) {
					adjacentClues++;
				}
			}
			if (adjacentClues > 1) {
				simplyDeducedSea = face;
				break;
			}
		}
		solver.add(
			context
				.graphConstraints(grid)
				.isConnected(
					islandAssignments,
					isSea,
					simplyDeducedSea ? [simplyDeducedSea] : undefined
				)
		);

		// Sea does not have 2x2 squares
		solver.add(
			context
				.gridConstraints(grid)
				.noTwoByTwoSatisfies('face', (v) =>
					isSea(islandAssignments.forceGet(v))
				)
		);

		const distanceToRoot = context.ints(grid.faces(), {
			min: 0,
			max,
			name: 'distanceToRoot',
		});

		for (const face of grid.faces()) {
			const distance = distanceToRoot.forceGet(face);
			// Givens are at distance 0.
			// All others have distance greater than 0 and at least one neighbor with a smaller distance.
			if (givenFaces.has(face)) {
				solver.add(distance.eq(0));
			} else {
				solver.add(Bound(distance, 1, max));
				solver.add(
					Or(
						isSea(islandAssignments.forceGet(face)),
						...Array.from(face.neighbors()).map((neighbor) =>
							And(
								islandAssignments
									.forceGet(neighbor)
									.eq(islandAssignments.forceGet(face)),
								distanceToRoot.forceGet(neighbor).lt(distance)
							)
						)
					)
				);
			}
		}

		for (const edge of grid.edges()) {
			const [first, second] = edge.incidentFaces();
			if (!second) {
				continue;
			}
			const a = islandAssignments.forceGet(first);
			const b = islandAssignments.forceGet(second);
			solver.add(Or(a.eq(b), isSea(a), isSea(b)));
		}

		return model;
	}
}
