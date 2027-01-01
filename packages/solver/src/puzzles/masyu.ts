import { registerPuzzle } from '../catalog.js';
import { createCellPathSceneRenderer } from '../lib/scene/path-scene.js';
import {
	DiagramPuzzle,
	outputFactories,
	constant,
	createCellPathConstraintUtils,
	createCellPathModel,
	parsePearlColor,
	parseFaceClues,
	Point,
	type FaceGridSizeProps,
	type CellPathModel,
	type CellPathSolution,
	type GridFace,
	type Solver,
	ContextExtended,
} from '../lib/index.js';

export interface MasyuPuzzleProps extends FaceGridSizeProps {
	pearls: ConstructionPearl[];
}

interface Pearl {
	face: GridFace;
	color: 'black' | 'white';
}

/**
 * @remarks
 * Used only prior to constructing a {@link MasyuPuzzle}.
 *
 * {@link Pearl} is more convenient to work with once the grid has been constructed.
 */
interface ConstructionPearl {
	coord: Point;
	color: 'black' | 'white';
}

export class MasyuPuzzle extends DiagramPuzzle<CellPathSolution> {
	static readonly example = `
B.W...
..W..W
....B.
.B....
......
....B.
`.trim();

	static {
		registerPuzzle({
			name: 'Masyu',
			instructions:
				'Enter B for black pearls and W for white pearls, one character per cell.',
			parser: MasyuPuzzle,
		});
	}

	#pearls: Pearl[];

	constructor(props: MasyuPuzzleProps) {
		super(props, outputFactories.cellPathGrid);

		this.#pearls = props.pearls.map((p) => ({
			face: this.grid.getFace(p.coord),
			color: p.color,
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

	public static fromText(text: string) {
		const { givens, ...size } = parseFaceClues(text, ([char], coord) =>
			parsePearlColor(char, coord)
		);
		return new MasyuPuzzle({
			...size,
			pearls: givens.map(({ coord, value: color }) => ({ coord, color })),
		});
	}

	protected createSceneRenderer() {
		return createCellPathSceneRenderer(
			this.grid,
			this.#pearls.map(({ face, color }) => [
				face,
				{ kind: 'circle', fill: color },
			])
		);
	}

	public override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	): CellPathModel {
		const model = createCellPathModel(context, solver, this, [0, 1]);
		model.renderScene = this.createSceneRenderer();
		const { masyu } = createCellPathConstraintUtils(context, model);
		for (const { color, face } of this.#pearls) {
			solver.add(
				color === 'black'
					? masyu.blackPearl(face)
					: masyu.whitePearl(face)
			);
		}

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
