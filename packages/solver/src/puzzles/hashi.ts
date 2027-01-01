import { registerPuzzle } from '../catalog.js';
import { createCellPathSceneRenderer } from '../lib/scene/path-scene.js';
import {
	DiagramPuzzle,
	outputFactories,
	constant,
	createCellPathConstraintUtils,
	createCellPathModel,
	parseNumber,
	parseFaceClues,
	Point,
	type FaceGridSizeProps,
	type CellPathModel,
	type CellPathSolution,
	type GridFace,
	type Solver,
	ContextExtended,
} from '../lib/index.js';

export interface HashiPuzzleProps extends FaceGridSizeProps {
	givens: ConstructionGiven[];
}

interface Given {
	face: GridFace;
	/**
	 * Number of bridges that must exit this face.
	 */
	count: number;
}

/**
 * @remarks
 * Used only prior to constructing a {@link HashiPuzzle}.
 *
 * {@link Given} is more convenient to work with once the grid has been constructed.
 */
interface ConstructionGiven {
	coord: Point;
	count: number;
}

export class HashiPuzzle extends DiagramPuzzle<CellPathSolution<0 | 1 | 2>> {
	static readonly example = `
23.4.2.
......2
11..133
2..8.52
3.3...1
..2..34
3..31.2
`.trim();

	static {
		registerPuzzle({
			name: 'Hashi',
			aliases: ['Hashiwokakero'],
			instructions:
				'Enter a rectangular grid of islands, using digits 1-8 for their bridge counts.',
			parser: HashiPuzzle,
		});
	}

	#givens: Given[];

	constructor(props: HashiPuzzleProps) {
		super(props, outputFactories.cellPathGrid);

		this.#givens = props.givens.map((p) => ({
			face: this.grid.getFace(p.coord),
			count: p.count,
		}));
		for (const given of this.#givens) {
			if (!given.face.isInBounds()) {
				throw new Error(`Island at ${given.face} is out of bounds`);
			}
			this.output.faces.set(given.face, constant(given.count, String));
		}
	}

	/**
	 * @param text Text representation of the Hashi puzzle grid.
	 */
	public static fromText(text: string) {
		const { givens, ...size } = parseFaceClues(text, ([count], coord) =>
			parseNumber(count, coord)
		);
		return new HashiPuzzle({
			...size,
			givens: givens.map(({ coord, value: count }) => ({ coord, count })),
		});
	}

	protected createSceneRenderer() {
		return createCellPathSceneRenderer(
			this.grid,
			this.#givens.map(({ face, count }) => [
				face,
				{ kind: 'circle', fill: 'white', value: count },
			])
		);
	}

	public override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	): CellPathModel<0 | 1 | 2> {
		const model = createCellPathModel(context, solver, this, [0, 1, 2]);
		model.renderScene = this.createSceneRenderer();

		const edgeVariables = model.variables;

		const { And, Not } = context;

		const gridUtils = createCellPathConstraintUtils(context, model);
		const { degree, isConnected } = model.constraints;

		const islandFaces = new Set<GridFace>();
		const { getEdgeVar, goesHorizontallyThrough, goesVerticallyThrough } =
			gridUtils.edges;
		for (const { face, count } of this.#givens) {
			solver.add(
				degree(model.dual.getVertex(face), edgeVariables).eq(count)
			);
			islandFaces.add(face);
		}

		for (const v of this.grid.faces()) {
			if (!islandFaces.has(v)) {
				// Non-island faces must have equal opposite edges and cannot have both horizontal and vertical edges.
				const { top, bottom, left, right } = v.namedEdges;
				solver.add(
					getEdgeVar(top).eq(getEdgeVar(bottom)),
					getEdgeVar(left).eq(getEdgeVar(right))
				);
				solver.add(
					// (this doesn't in isolation prevent T junctions, but with the immediately prior constraint it is sufficient)
					Not(
						And(
							goesHorizontallyThrough(v),
							goesVerticallyThrough(v)
						)
					)
				);
			}
		}

		const selectedGiven = this.#givens.find((given) => given.count > 0);
		solver.add(
			isConnected(
				edgeVariables,
				(v) => v.gt(0),
				selectedGiven
					? model.dual.getVertex(selectedGiven.face).incidentEdges()
					: undefined
			)
		);

		return model;
	}
}
