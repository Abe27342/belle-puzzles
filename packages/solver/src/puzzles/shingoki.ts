import { registerPuzzle } from '../catalog.js';
import { createCellPathSceneRenderer } from '../lib/scene/path-scene.js';
import {
	DiagramPuzzle,
	outputFactories,
	constant,
	createCellPathConstraintUtils,
	createCellPathModel,
	isEmptyGridCharacter,
	parseNumber,
	parsePearlColor,
	parseFaceClues,
	sightLineSumConstraints,
	type ParsedFaceClues,
	type CellPathModel,
	type CellPathSolution,
	type Solver,
	ContextExtended,
} from '../lib/index.js';

export type ShingokiPuzzleProps = ParsedFaceClues<{
	color: 'black' | 'white';
	length: number;
}>;

export class ShingokiPuzzle extends DiagramPuzzle<CellPathSolution> {
	// https://puzzling.stackexchange.com/questions/104044/a-shingoki-puzzle
	static readonly example = `
.W....
..B...
......
B....W
WB..B.
......

.3....
..2...
......
6....5
22..2.
......
`.trim();

	static {
		registerPuzzle({
			name: 'Shingoki',
			instructions:
				'Enter two equally sized grids separated by a blank line: B/W pearl colors, then numeric lengths at the same positions. Mark missing cells with ~ in both grids.',
			parser: ShingokiPuzzle,
		});
	}

	readonly #pearls: ShingokiPuzzleProps['givens'];

	constructor({ board, givens }: ShingokiPuzzleProps) {
		super(board, outputFactories.cellPathGrid);
		this.#pearls = givens;
		for (const [face, { color }] of givens) {
			this.output.faces.set(
				face,
				constant(color, (c) => (c === 'black' ? 'B' : 'W'))
			);
		}
	}

	/**
	 * @param text Text representation of the Shingoki puzzle grid.
	 * This should come in the form of two grids: first, the colors grid (B/W), then the lengths (digits) grid.
	 * The grids should be separated by one or more blank lines.
	 * Enclose multi-digit lengths in matching braces, brackets, or parentheses.
	 */
	public static fromText(text: string) {
		const props = parseFaceClues(
			text,
			([char, lengthChar], coord) => {
				if (
					isEmptyGridCharacter(char) ||
					isEmptyGridCharacter(lengthChar)
				) {
					throw new Error(`Grids do not match at ${coord}`);
				}
				return {
					color: parsePearlColor(char, coord),
					length: parseNumber(lengthChar, coord),
				};
			},
			{ gridCount: 2, allowHoles: true }
		);
		return new ShingokiPuzzle(props);
	}

	get sceneRenderer() {
		return createCellPathSceneRenderer(
			this.grid,
			Array.from(this.#pearls, ([face, { color, length }]) => [
				face,
				{ kind: 'circle', fill: color, value: length },
			])
		);
	}

	public override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	): CellPathModel {
		const model = createCellPathModel(context, solver, this, [0, 1]);
		const { edges, shingoki } = createCellPathConstraintUtils(
			context,
			model
		);

		for (const [face, { color, length }] of this.#pearls) {
			solver.add(
				color === 'black'
					? shingoki.blackPearl(face)
					: shingoki.whitePearl(face),
				...sightLineSumConstraints(context, face, length + 1, (edge) =>
					edges.getEdgeVar(edge).eq(1)
				)
			);
		}

		// Pick an arbitrary pearl to use for the minimalEnabledVariables.
		const [first] = this.#pearls.keys();
		solver.add(
			model.constraints.isConnectedLoop(
				model.variables,
				first ? model.dual.getVertex(first).incidentEdges() : undefined
			)
		);
		return model;
	}
}
