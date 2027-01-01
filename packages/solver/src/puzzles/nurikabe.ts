import { registerGridPuzzle } from '../catalog.js';
import type { GridDocument, GridType } from '../lib/grid/ast.js';
import { formatDigit, numericGivens } from '../lib/puzzle-numbers.js';
import {
	type Arith,
	constant,
	type ContextExtended,
	createCellValueModel,
	renderCellGivens,
	materializeBoard,
	withBoardTextOutput,
	outputFactories,
	type BoardFace,
	type BoardGraphTypes,
	type ParsedBoard,
	type PuzzleDefinition,
	type Solver,
	type CellValueSolution,
} from '../lib/index.js';

export class NurikabePuzzle
	implements PuzzleDefinition<CellValueSolution<number, GridType>>
{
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

	static readonly registration = registerGridPuzzle({
		name: 'Nurikabe',
		instructions:
			'Enter island sizes. The sea must be connected and cannot completely surround a vertex.',
		parser: NurikabePuzzle,
		preview: (puzzle) => puzzle.preview(),
		grids: {
			square: {
				example: NurikabePuzzle.example,
				instructions: 'Enter a rectangular grid of numeric cell clues.',
			},
			hexagonal: {
				example: `  | 1 . 3
 < . . . .
< 2 . . . .
 > . . 5 .
  > . . .`,
			},
			triangular: {
				example: `* - * - * - *
~ ~ . . 1 ~ ~
~ . . . . 3 ~
2 . . . . . .
~ . . 5 . . ~`,
			},
		},
	});

	static fromGrid(document: GridDocument): NurikabePuzzle {
		const board = materializeBoard(document);
		return new NurikabePuzzle(board, numericGivens(board));
	}

	constructor(
		readonly board: ParsedBoard,
		readonly givens: ReadonlyMap<BoardFace, number>
	) {}

	get cellGivens() {
		return { givens: this.givens };
	}

	preview() {
		return renderCellGivens(this.board, this.cellGivens);
	}

	build(context: ContextExtended<string>, solver: Solver<string>) {
		const grid = this.board.graph;
		const { And, Or, Bound, If, SumArray } = context;

		const sea = this.givens.size;
		const islandIds = Array.from({ length: sea + 1 }, (_, i) => i);
		const output =
			this.board.gridType === 'square'
				? outputFactories.faceOnlyGrid(this.board.graph)
				: undefined;
		const model = createCellValueModel(
			context,
			solver,
			{ board: this.board, cellGivens: this.cellGivens, output },
			{
				values: islandIds,
				glyphs: islandIds.map((i) => (i === sea ? '#' : '.')),
				scene: {
					tile: (island) =>
						island === sea ? { kind: 'shade' } : { kind: 'blank' },
				},
			}
		);

		const islandAssignments = model.variables;
		const isSea = (v: Arith<string>) => v.eq(sea);

		const faces = Array.from<BoardFace>(grid.faces());
		let max = 0;
		for (const [i, [face, value]] of Array.from(this.givens).entries()) {
			model.output.faces.set(
				face,
				constant(
					value,
					this.board.gridType === 'square' ? String : formatDigit
				)
			);
			max = Math.max(max, value);
			solver.add(islandAssignments.forceGet(face).eq(i));

			const facesWithThisAssignment = faces.map((v) =>
				If(islandAssignments.forceGet(v).eq(i), 1, 0)
			);
			solver.add(SumArray(facesWithThisAssignment).eq(value));
		}

		// A cell touching two clues must be sea to keep their islands separate.
		let simplyDeducedSea: BoardFace | undefined;
		for (const face of faces) {
			let adjacentClues = 0;
			for (const neighbor of face.neighbors()) {
				if (this.givens.has(neighbor)) {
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
				.graphConstraints<BoardGraphTypes>(grid)
				.isConnected(
					islandAssignments,
					isSea,
					simplyDeducedSea ? [simplyDeducedSea] : undefined
				)
		);

		// A complete ring of sea around a vertex is a 2x2 pool on squares.
		for (const vertex of grid.vertices()) {
			if (vertex.isInterior()) {
				const ring = [...vertex.incidentFaces()];
				solver.add(
					Or(
						...ring.map((face) =>
							islandAssignments.forceGet(face).neq(sea)
						)
					)
				);
			}
		}

		const distanceToRoot = context.ints(faces, {
			min: 0,
			max,
			name: 'distanceToRoot',
		});

		for (const face of faces) {
			const distance = distanceToRoot.forceGet(face);
			// Givens are at distance 0.
			// All others have distance greater than 0 and at least one neighbor with a smaller distance.
			if (this.givens.has(face)) {
				solver.add(distance.eq(0));
			} else {
				solver.add(Bound(distance, 1, max));
				solver.add(
					Or(
						isSea(islandAssignments.forceGet(face)),
						...[...face.neighbors()].map((neighbor) =>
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

		return withBoardTextOutput(this.board, model);
	}
}
