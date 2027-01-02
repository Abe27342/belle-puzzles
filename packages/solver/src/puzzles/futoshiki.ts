import { registerPuzzle } from '../catalog.js';
import { LatinPuzzle } from '../lib/grid/latin-model.js';
import {
	constant,
	givenAt,
	outputFactories,
	parseDoubledResolutionGrid,
	parseNumber,
	rectangularBoard,
	type ContextExtended,
	type GridEdge,
	type Point,
	type Solver,
} from '../lib/index.js';

export class FutoshikiPuzzle extends LatinPuzzle {
	static readonly example = `
.-.-.-.
|#<#<#|
.-.^.-.
|#|#>#|
.^.-.-.
|3|#|#|
.-.-.-.
`.trim();

	static {
		registerPuzzle({
			name: 'Futoshiki',
			syntax: 'double-resolution',
			instructions:
				'Enter a square grid with numbers or # in cells. On internal edges use <, >, ^ or v pointing at the smaller number. Each row and column contains 1 through the side length.',
			parser: FutoshikiPuzzle,
		});
	}

	readonly inequalities = new Map<GridEdge, string>();

	static fromText(text: string) {
		const numbers = new Map<Point, number>();
		const signs = new Map<Point, string>();
		const { width, height } = parseDoubledResolutionGrid(text, {
			faces: ([token], coord) =>
				numbers.set(coord, parseNumber(token, coord)),
			edges: ([token], coord) => signs.set(coord, token),
			vertices: (_, coord) => {
				throw new Error(`Unexpected vertex clue at ${coord}`);
			},
		});
		const board = rectangularBoard({
			faceWidth: width,
			faceHeight: height,
		});
		const givens = new Map(
			Array.from(
				numbers,
				([{ x, y }, value]) =>
					[
						board.graph.getFace([(x - 1) / 2, (y - 1) / 2]),
						value,
					] as const
			)
		);
		const puzzle = new FutoshikiPuzzle(
			board,
			givens,
			width,
			outputFactories.linedGrid
		);
		for (const [coord, sign] of signs) {
			const edge = puzzle.grid.getFromCenter(coord);
			if (
				edge.type !== 'edge' ||
				edge.isOnBoundary() ||
				!(edge.isHorizontal ? /^[\^v]$/ : /^[<>]$/).test(sign)
			) {
				throw new Error(
					`Expected an inequality between adjacent cells at ${coord}`
				);
			}
			puzzle.inequalities.set(edge, sign);
			puzzle.output.edges.set(edge, constant(sign));
		}
		return puzzle;
	}

	override get cellGivens() {
		return {
			givens: this.givens,
			marks: Array.from(this.inequalities, ([edge, value]) =>
				givenAt(edge.center, { kind: 'label', value })
			),
		};
	}

	override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const model = super.buildModel(context, solver);
		for (const [edge, sign] of this.inequalities) {
			const [a, b] = [...edge.incidentFaces()]
				.sort((a, b) => a.center.compare(b.center))
				.map((face) => model.variables.forceGet(face));
			solver.add(sign === '<' || sign === '^' ? a.lt(b) : a.gt(b));
		}
		return model;
	}
}
