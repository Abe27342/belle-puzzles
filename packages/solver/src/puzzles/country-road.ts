import { registerPuzzle } from '../catalog.js';
import {
	CartesianGridPuzzle,
	connectedLoopConstraints,
	constant,
	createEdgeIndicatorModel,
	createVertexPolyominoRooms,
	GridEdge,
	parsePolyominoBoard,
	type ContextExtended,
	type EdgeIndicatorSolution,
	type GridVertex,
	type PolyominoBoardSpec,
	type PolyominoRooms,
	type Solver,
} from '../lib/index.js';
import { createCellPathSceneRenderer } from '../lib/scene/path-scene.js';

export class CountryRoadPuzzle extends CartesianGridPuzzle<EdgeIndicatorSolution> {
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

	readonly partition: PolyominoRooms<GridVertex>;
	readonly roomClues = new Map<
		readonly GridVertex[],
		{ vertex: GridVertex; value: number }
	>();

	constructor(props: PolyominoBoardSpec) {
		super({ vertexWidth: props.faceWidth, vertexHeight: props.faceHeight });
		this.partition = createVertexPolyominoRooms(
			this.grid,
			props.polyominoGrid
		);
		for (const { coord, value } of props.givens) {
			const vertex = this.grid.getVertex(coord);
			const room = this.partition.roomOf(vertex);
			if (this.roomClues.has(room)) {
				throw new Error(`Multiple clues for the room at ${coord}`);
			}
			this.roomClues.set(room, { vertex, value });
			this.output.vertices.set(vertex, constant(value));
		}
	}

	static fromText(text: string) {
		return new CountryRoadPuzzle(parsePolyominoBoard(text));
	}

	override build(context: ContextExtended<string>, solver: Solver<string>) {
		const model = createEdgeIndicatorModel(context, solver, this);
		model.renderScene = createCellPathSceneRenderer(
			this.grid,
			Array.from(this.roomClues.values(), ({ vertex, value }) => [
				vertex,
				{ kind: 'corner-number', value },
			]),
			this.partition
		);

		let smallestRoom: readonly GridVertex[] = [];
		for (const room of this.partition.rooms) {
			const edgesCrossingRooms: GridEdge[] = [];
			for (const vertex of room) {
				for (const edge of vertex.incidentEdges()) {
					const [v1, v2] = edge.vertices;
					if (!this.partition.sameRoom(v1, v2)) {
						edgesCrossingRooms.push(edge);
					}
				}
			}

			// Loop enters and exits the room exactly once
			solver.add(
				context
					.SumArray(
						edgesCrossingRooms.map((e) =>
							model.variables.forceGet(e)
						)
					)
					.eq(2)
			);

			// When this room requires a specific number of visited cells, enforce that.
			const desiredVertexSum = this.roomClues.get(room)?.value;
			if (desiredVertexSum !== undefined) {
				const edgeSum = desiredVertexSum * 2;
				solver.add(
					context
						.SumArray(
							room
								.flatMap((v) => [...v.incidentEdges()])
								.map((e) => model.variables.forceGet(e))
						)
						.eq(edgeSum)
				);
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
			...connectedLoopConstraints(
				context,
				this.grid,
				model.variables,
				smallestRoom.flatMap((v) => [...v.incidentEdges()])
			)
		);

		const isUsed = (v: GridVertex) =>
			context
				.graphConstraints(this.grid)
				.degree(v, model.variables)
				.eq(2);
		// Two adjacent unused cells must be part of the same room.
		// (implemented as: if two vertices are not in the same room, at least one of them must be used)
		for (const edge of this.grid.edges()) {
			const [u, v] = edge.vertices;
			if (!this.partition.sameRoom(v, u)) {
				solver.add(isUsed(v).or(isUsed(u)));
			}
		}
		return model;
	}
}
