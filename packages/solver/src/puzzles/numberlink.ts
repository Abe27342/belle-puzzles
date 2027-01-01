import { registerPuzzle } from '../catalog.js';
import { createCellPathSceneRenderer } from '../lib/scene/path-scene.js';
import {
	DiagramPuzzle,
	outputFactories,
	constant,
	createCellPathModel,
	parseNumber,
	parseFaceClues,
	type ParsedFaceClues,
	type CellPathModel,
	type CellPathSolution,
	type Solver,
	ContextExtended,
	type GridFace,
	createForceGetMap,
	getOrCreate,
} from '../lib/index.js';

export type NumberlinkPuzzleProps = ParsedFaceClues<number>;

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
			instructions: 'Enter paired cell clues. Use ~ for a missing cell.',
			parser: NumberlinkPuzzle,
		});
	}

	#pathToFaces: Map<number, GridFace[]> = createForceGetMap();
	readonly #givens: NumberlinkPuzzleProps['givens'];

	constructor({ board, givens }: NumberlinkPuzzleProps) {
		super(board, outputFactories.cellPathGrid);
		this.#givens = givens;
		for (const [face, assignment] of givens) {
			this.output.faces.set(face, constant(assignment));
			getOrCreate(this.#pathToFaces, assignment, () => []).push(face);
		}

		for (const [assignment, faces] of this.#pathToFaces) {
			if (faces.length !== 2) {
				throw new Error(
					`Numberlink assignment ${assignment} must appear exactly twice`
				);
			}
		}
	}

	public static fromText(text: string) {
		return new NumberlinkPuzzle(
			parseFaceClues(text, ([char], coord) => parseNumber(char, coord), {
				allowHoles: true,
			})
		);
	}

	private get uniquePathCount() {
		return this.#pathToFaces.size;
	}

	get sceneRenderer() {
		return createCellPathSceneRenderer(
			this.grid,
			Array.from(this.#givens, ([face, assignment]) => [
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
					this.#givens.has(vertex.primal) ? 1 : 2
				)
			);
		}

		return model;
	}
}
