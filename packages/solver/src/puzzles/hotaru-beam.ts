import { registerPuzzle } from '../catalog.js';
import { createCellPathSceneRenderer } from '../lib/scene/path-scene.js';
import {
	Bool,
	CartesianGridPuzzle,
	connectedConstraints,
	constant,
	createEdgeIndicatorModel,
	Direction,
	GridDirectedEdge,
	isEmptyGridCharacter,
	parseNumber,
	parseTextGrids,
	type ContextExtended,
	type EdgeIndicatorSolution,
	type GridVertex,
	type Point,
	type Solver,
	type VertexGridSizeProps,
} from '../lib/index.js';

type Heading = 'N' | 'S' | 'E' | 'W';
const sceneDirection = { N: 'up', S: 'down', E: 'right', W: 'left' } as const;

export interface HotaruBeamPuzzleProps extends VertexGridSizeProps {
	fireflies: { coord: Point; heading: Heading; turns?: number }[];
}

export class HotaruBeamPuzzle extends CartesianGridPuzzle<EdgeIndicatorSolution> {
	static readonly example = `
E..S
....
.W.W
....

1...
....
...3
....
`.trim();

	static {
		registerPuzzle({
			name: 'Hotaru Beam',
			instructions:
				'Enter two equally sized vertex grids separated by a blank line. In the first, mark each firefly with its beam direction (N, S, E, or W). In the second, enter its turn count if given. Use dots for empty positions.',
			parser: HotaruBeamPuzzle,
		});
	}

	readonly #fireflies = new Map<
		GridVertex,
		{ heading: Heading; turns?: number }
	>();

	constructor(props: HotaruBeamPuzzleProps) {
		super(props);
		for (const { coord, heading, turns } of props.fireflies) {
			const vertex = this.grid.getVertex(coord);
			if (!vertex.isInBounds()) {
				throw new Error(`Firefly at ${coord} is out of bounds`);
			}
			this.#fireflies.set(vertex, { heading, turns });
			this.output.vertices.set(vertex, constant(`${turns ?? 'O'}`));
		}
	}

	public static fromText(text: string) {
		const fireflies: HotaruBeamPuzzleProps['fireflies'] = [];
		const { width, height } = parseTextGrids(
			text,
			([heading, clue], coord) => {
				if (isEmptyGridCharacter(heading)) {
					throw new Error(`Turn count without a firefly at ${coord}`);
				}
				if (
					heading !== 'N' &&
					heading !== 'S' &&
					heading !== 'E' &&
					heading !== 'W'
				) {
					throw new Error(
						`Invalid firefly direction at ${coord}: ${heading}`
					);
				}
				fireflies.push({
					coord,
					heading,
					turns: isEmptyGridCharacter(clue)
						? undefined
						: parseNumber(clue, coord),
				});
			},
			{ gridCount: 2 }
		);
		return new HotaruBeamPuzzle({
			vertexWidth: width,
			vertexHeight: height,
			fireflies,
		});
	}

	public override build(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const model = createEdgeIndicatorModel(context, solver, this);
		model.renderScene = createCellPathSceneRenderer(
			this.grid,
			Array.from(this.#fireflies, ([vertex, { heading, turns }]) => [
				vertex,
				{
					kind: 'circle',
					fill: 'white',
					direction: sceneDirection[heading],
					...(turns !== undefined && { value: turns }),
				},
			])
		);
		// The constraints represent firefly dots being the starting points of paths.
		const directedEdges = context.indicators(this.grid.directedEdges());
		const directedEdgeAssignments = context.ints(
			this.grid.directedEdges(),
			{
				min: -1,
				max: this.#fireflies.size - 1,
			}
		);
		const { Not, And, Or, Iff } = context;

		// Bind directed edges to edges and force only one of them
		for (const edge of this.grid.directedEdges()) {
			solver.add(
				Not(
					And(
						directedEdges.forceGet(edge).eq(1),
						directedEdges.forceGet(edge.invert()).eq(1)
					)
				)
			);

			solver.add(
				Iff(
					model.variables.forceGet(edge.toUndirected()).eq(1),
					Or(
						directedEdges.forceGet(edge).eq(1),
						directedEdges.forceGet(edge.invert()).eq(1)
					)
				)
			);

			// Force edge assignments to align with edge indicators, and enforce they are identical on path.
			solver.add(
				Iff(
					directedEdges.forceGet(edge).eq(1),
					directedEdgeAssignments.forceGet(edge).ge(0)
				)
			);

			const enabled = (edge: GridDirectedEdge) =>
				directedEdges.forceGet(edge).eq(1);

			// Edge assignments must be consistent along the path. If this edge terminates in a firefly,
			// it can terminate the path.
			if (!this.#fireflies.has(edge.to)) {
				for (const successor of edge.successors()) {
					solver.add(
						context.Implies(
							And(enabled(edge), enabled(successor)),
							directedEdgeAssignments
								.forceGet(edge)
								.eq(directedEdgeAssignments.forceGet(successor))
						)
					);
				}
			}
		}

		const fireflyToAssignment = new Map<GridVertex, number>();
		let assignmentIndex = 0;
		for (const vertex of this.#fireflies.keys()) {
			fireflyToAssignment.set(vertex, assignmentIndex++);
		}

		const { inDegree, outDegree } = context.graphConstraints(this.grid);

		for (const vertex of this.grid.vertices()) {
			solver.add(outDegree(vertex, directedEdges).le(1));

			if (this.#fireflies.has(vertex)) {
				solver.add(outDegree(vertex, directedEdges).eq(1));
			} else {
				solver.add(
					outDegree(vertex, directedEdges).eq(
						inDegree(vertex, directedEdges)
					)
				);
			}
		}

		const pathTurnsOn = (v: GridVertex, pathAssignment: number) => {
			const possibilities: Bool<string>[] = [];
			for (const outgoing of v.outgoingEdges()) {
				const edgeDirection = outgoing.center.subtract(v.center);
				for (const orthogonalDirection of Direction.cardinals.filter(
					(d) => d.dot(edgeDirection) === 0
				)) {
					const from = v.translate(orthogonalDirection);
					if (!from.isInBounds()) {
						continue;
					}
					const incoming = this.grid.getDirectedEdge(from, v);

					possibilities.push(
						And(
							...[incoming, outgoing].map((e) =>
								directedEdgeAssignments
									.forceGet(e)
									.eq(pathAssignment)
							)
						)
					);
				}
			}
			return Or(...possibilities);
		};

		const minimalConnected: GridDirectedEdge[] = [];

		for (const [vertex, { heading, turns }] of this.#fireflies.entries()) {
			const startingEdge = this.grid.getDirectedEdge(
				vertex,
				vertex.translate(Direction[heading])
			);

			if (minimalConnected.length === 0) {
				minimalConnected.push(startingEdge);
			}

			const assignmentNum = fireflyToAssignment.get(vertex);
			if (assignmentNum === undefined) {
				throw new Error(
					`No assignment number for firefly at ${vertex}`
				);
			}

			solver.add(
				...connectedConstraints(
					context,
					directedEdgeAssignments,
					[startingEdge],
					(v) => v.eq(assignmentNum)
				)
			);

			if (turns !== undefined) {
				solver.add(
					context
						.SumArray(
							Array.from(this.grid.vertices(), (v) => {
								if (this.#fireflies.has(v)) {
									// Paths can return to their own firefly, but doing so should not count as a turn.
									return context.zero;
								}
								return context.If(
									pathTurnsOn(v, assignmentNum),
									1,
									0
								);
							})
						)
						.eq(turns)
				);
			}
		}

		solver.add(
			...connectedConstraints(
				context,
				directedEdges,
				minimalConnected,
				(v) => v.eq(1)
			)
		);
		return model;
	}
}
