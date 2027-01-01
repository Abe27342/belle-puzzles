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
	Point,
	type FaceGridSizeProps,
	type CellPathModel,
	type CellPathSolution,
	type GridFace,
	type Solver,
	ContextExtended,
} from '../lib/index.js';

export interface ShingokiPuzzleProps extends FaceGridSizeProps {
	pearls: ConstructionPearl[];
}

interface Pearl {
	face: GridFace;
	color: 'black' | 'white';
	length: number;
}

/**
 * @remarks
 * Used only prior to constructing a {@link ShingokiPuzzle}.
 *
 * {@link Pearl} is more convenient to work with once the grid has been constructed.
 */
interface ConstructionPearl {
	coord: Point;
	length: number;
	color: 'black' | 'white';
}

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
				'Enter two equally sized grids separated by a blank line: B/W pearl colors, then numeric lengths at the same positions.',
			parser: ShingokiPuzzle,
		});
	}

	#pearls: Pearl[];

	constructor(props: ShingokiPuzzleProps) {
		super(props, outputFactories.cellPathGrid);

		this.#pearls = props.pearls.map((p) => ({
			face: this.grid.getFace(p.coord),
			color: p.color,
			length: p.length,
		}));
		for (const pearl of this.#pearls) {
			if (!pearl.face.isInBounds()) {
				throw new Error(`Pearl at ${pearl.face} is out of bounds`);
			}
			this.output.faces.set(
				pearl.face,
				constant(pearl.color, (color) =>
					color === 'black' ? 'B' : 'W'
				)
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
		const { givens, ...size } = parseFaceClues(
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
			{
				gridCount: 2,
			}
		);
		return new ShingokiPuzzle({
			...size,
			pearls: givens.map(({ coord, value }) => ({ coord, ...value })),
		});
	}

	protected createSceneRenderer() {
		return createCellPathSceneRenderer(
			this.grid,
			this.#pearls.map(({ face, color, length }) => [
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
		model.renderScene = this.createSceneRenderer();
		const { edges, shingoki } = createCellPathConstraintUtils(
			context,
			model
		);

		for (const { face, color, length } of this.#pearls) {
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
		const first = this.#pearls[0];
		solver.add(
			model.constraints.isConnectedLoop(
				model.variables,
				first
					? model.dual.getVertex(first.face).incidentEdges()
					: undefined
			)
		);
		return model;
	}
}
