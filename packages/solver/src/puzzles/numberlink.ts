import { registerPuzzle } from '../catalog.js';
import { createCellPathSceneRenderer } from '../lib/scene/path-scene.js';
import {
	DiagramPuzzle,
	outputFactories,
	constant,
	createCellPathModel,
	parseNumber,
	parseFaceClues,
	Point,
	type FaceGridSizeProps,
	type CellPathModel,
	type CellPathSolution,
	type Solver,
	ContextExtended,
	GridFace,
	createForceGetMap,
	getOrCreate,
	Counter,
} from '../lib/index.js';

export interface NumberlinkPuzzleProps extends FaceGridSizeProps {
	givens: ConstructionGivens[];
}

interface Given {
	face: GridFace;
	/**
	 * The number assigned to this face.
	 */
	assignment: number;
}

/**
 * @remarks
 * Used only prior to constructing a {@link NumberlinkPuzzle}.
 *
 * {@link Given} is more convenient to work with once the grid has been constructed.
 */
interface ConstructionGivens {
	coord: Point;
	/**
	 * The number assigned to this face.
	 */
	assignment: number;
}

export class NumberlinkPuzzle extends DiagramPuzzle<CellPathSolution> {
	// https://en.wikipedia.org/wiki/Numberlink
	static readonly example = `
...4...
.3..25.
...31..
...5...
.......
..1....
2...4..
`.trim();

	static {
		registerPuzzle({
			name: 'Numberlink',
			instructions: 'Enter a rectangular grid of paired cell clues.',
			parser: NumberlinkPuzzle,
		});
	}

	#pathToFaces: Map<number, GridFace[]> = createForceGetMap();
	#givens: Given[];
	#givenFaces: Set<GridFace> = new Set();

	constructor(props: NumberlinkPuzzleProps) {
		super(props, outputFactories.cellPathGrid);

		this.#givens = props.givens.map((p) => ({
			face: this.grid.getFace(p.coord),
			assignment: p.assignment,
		}));
		const assignmentCounts = new Counter<number>();
		for (const given of this.#givens) {
			assignmentCounts.increment(given.assignment);
			if (!given.face.isInBounds()) {
				throw new Error(`Given at ${given.face} is out of bounds`);
			}
			this.output.faces.set(given.face, constant(given.assignment));
			getOrCreate(this.#pathToFaces, given.assignment, () => []).push(
				given.face
			);
			this.#givenFaces.add(given.face);
		}

		for (const [assignment, count] of assignmentCounts) {
			if (count !== 2) {
				throw new Error(
					`Numberlink assignment ${assignment} must appear exactly twice`
				);
			}
		}
	}

	public static fromText(text: string) {
		const { givens, ...size } = parseFaceClues(text, ([char], coord) =>
			parseNumber(char, coord)
		);
		return new NumberlinkPuzzle({
			...size,
			givens: givens.map(({ coord, value: assignment }) => ({
				coord,
				assignment,
			})),
		});
	}

	private get uniquePathCount() {
		return this.#givens.length / 2;
	}

	protected createSceneRenderer() {
		return createCellPathSceneRenderer(
			this.grid,
			this.#givens.map(({ face, assignment }) => [
				face,
				{ kind: 'circle', fill: 'white', value: assignment },
			])
		);
	}

	public override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	): CellPathModel {
		const model = createCellPathModel(context, solver, this, [0, 1]);
		model.renderScene = this.createSceneRenderer();
		const edgeVariables = model.variables;

		const pathAssignments = context.ints(this.grid.faces(), {
			min: 0,
			max: this.uniquePathCount - 1,
		});

		// Each path should have all its faces assigned to the same group.
		const pathEntries = Array.from(this.#pathToFaces.values());
		const { isConnected } = model.constraints;
		for (let i = 0; i < this.uniquePathCount; i++) {
			const faces = pathEntries[i];
			for (const face of faces) {
				solver.add(pathAssignments.forceGet(face).eq(i));
			}

			// All faces assigned to this path must be connected.
			solver.add(
				isConnected(pathAssignments, (v) => v.eq(i), [faces[0]])
			);
		}

		const { Implies } = context;
		// Edges connecting two faces imply that the faces belong to the same path.
		for (const edge of model.dual.edges()) {
			const [a, b] = edge.vertices.map((v) =>
				pathAssignments.forceGet(v.primal)
			);
			solver.add(Implies(edgeVariables.forceGet(edge).eq(1), a.eq(b)));
		}

		for (const vertex of model.dual.vertices()) {
			const incident = Array.from(vertex.incidentEdges(), (edge) =>
				edgeVariables.forceGet(edge).eq(1)
			);
			// TODO: Wikipedia mentions not all variants of numberlink enforce all faces are used.
			// This should be possible to implement by relaxing this constraint to allow degree 0.
			// If doing this, probably makes sense to update the parser to include a config object
			// so that the person using the solver can say whether or not they want the constraint that all cells are used.
			solver.add(
				context.Exactly(
					incident,
					this.#givenFaces.has(vertex.primal) ? 1 : 2
				)
			);
		}

		return model;
	}
}
