import { registerPuzzle } from '../catalog.js';
import {
	DiagramPuzzle,
	outputFactories,
	constant,
	createCellPathModel,
	createPolyominoRooms,
	parsePolyominoBoard,
	type ContextExtended,
	type CellPathSolution,
	type GridFace,
	type PolyominoBoardSpec,
	type PolyominoRooms,
	type Solver,
} from '../lib/index.js';
import { createCellPathSceneRenderer } from '../lib/scene/path-scene.js';

export class CountryRoadPuzzle extends DiagramPuzzle<CellPathSolution> {
	// https://www.gmpuzzles.com/blog/2017/02/country-road-bryce-herdt/
	static readonly example = `
AAABBBBAAA
BCCCCDDDDB
BCCCCDDDDB
DDDAAAACCC
DDDAAAACCC
BCCCCDDDDB
BCCCCDDDDB
AAABBBBAAA
AAABBBBAAA
DCCCCDDDDC

1......2..
..........
..........
...1......
..........
.........1
..........
3.........
..........
.....3....
`.trim();

	static {
		registerPuzzle({
			name: 'Country Road',
			instructions:
				'Enter two equally sized grids separated by a blank line: room labels first, then at most one visited-cell count per room. Use dots for empty clues.',
			parser: CountryRoadPuzzle,
		});
	}

	readonly partition: PolyominoRooms;
	readonly roomClues = new Map<
		readonly GridFace[],
		{ face: GridFace; value: number }
	>();

	constructor(props: PolyominoBoardSpec) {
		super(props, outputFactories.cellPathGrid);
		this.partition = createPolyominoRooms(this.grid, props.polyominoGrid);
		for (const { coord, value } of props.givens) {
			const face = this.grid.getFace(coord);
			const room = this.partition.roomOf(face);
			if (this.roomClues.has(room)) {
				throw new Error(`Multiple clues for the room at ${coord}`);
			}
			this.roomClues.set(room, { face, value });
			this.output.faces.set(face, constant(value));
		}
	}

	static fromText(text: string) {
		return new CountryRoadPuzzle(parsePolyominoBoard(text));
	}

	protected createSceneRenderer() {
		return createCellPathSceneRenderer(
			this.grid,
			Array.from(this.roomClues.values(), ({ face, value }) => [
				face,
				{ kind: 'corner-number', value },
			]),
			this.partition
		);
	}

	override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const model = createCellPathModel(context, solver, this, [0, 1]);
		model.renderScene = this.createSceneRenderer();

		const { dual, variables } = model;
		const { isConnectedLoop, degree } = model.constraints;
		const used = (face: GridFace) =>
			degree(dual.getVertex(face), variables).eq(2);
		let smallestRoom: readonly GridFace[] = [];
		for (const room of this.partition.rooms) {
			const crossings = room.flatMap((face) =>
				[...dual.getVertex(face).outgoingEdges()]
					.filter(
						(edge) => !this.partition.sameRoom(face, edge.to.primal)
					)
					.map((edge) => variables.forceGet(edge.toUndirected()))
			);
			solver.add(context.SumArray(crossings).eq(2));
			const clue = this.roomClues.get(room);
			if (clue) {
				solver.add(context.Exactly(room.map(used), clue.value));
			}

			// We track the smallest room to use it as a minimal set for the connected loop constraint.
			if (
				room.length < smallestRoom.length ||
				smallestRoom.length === 0
			) {
				smallestRoom = room;
			}
		}

		solver.add(
			isConnectedLoop(
				variables,
				smallestRoom.flatMap((face) => [
					...dual.getVertex(face).incidentEdges(),
				])
			)
		);

		// Two adjacent unused cells must be part of the same room.
		for (const {
			vertices: [u, v],
		} of dual.edges()) {
			if (!this.partition.sameRoom(v.primal, u.primal)) {
				solver.add(used(v.primal).or(used(u.primal)));
			}
		}
		return model;
	}
}
