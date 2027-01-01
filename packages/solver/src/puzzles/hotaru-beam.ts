import { registerPuzzle } from '../catalog.js';
import { createCellPathSceneRenderer } from '../lib/scene/path-scene.js';
import {
	Bool,
	DiagramPuzzle,
	outputFactories,
	type CellPathGraphTypes,
	constant,
	createCellPathModel,
	Direction,
	isEmptyGridCharacter,
	parseNumber,
	parseFaceClues,
	type ContextExtended,
	type CellPathSolution,
	type GridFace,
	type Point,
	type Solver,
	type FaceGridSizeProps,
} from '../lib/index.js';

type Heading = 'N' | 'S' | 'E' | 'W';

export interface HotaruBeamPuzzleProps extends FaceGridSizeProps {
	fireflies: { coord: Point; heading: Heading; turns?: number }[];
}

export class HotaruBeamPuzzle extends DiagramPuzzle<CellPathSolution> {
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
				'Enter two equally sized grids separated by a blank line. In the first, mark each firefly with its beam direction (N, S, E, or W). In the second, enter its turn count if given. Use dots for empty positions.',
			parser: HotaruBeamPuzzle,
		});
	}

	readonly #fireflies = new Map<
		GridFace,
		{ heading: Heading; turns?: number }
	>();

	constructor(props: HotaruBeamPuzzleProps) {
		super(props, outputFactories.cellPathGrid);
		for (const { coord, heading, turns } of props.fireflies) {
			const face = this.grid.getFace(coord);
			if (!face.isInBounds()) {
				throw new Error(`Firefly at ${coord} is out of bounds`);
			}
			this.#fireflies.set(face, { heading, turns });
			this.output.faces.set(face, constant(`${turns ?? 'O'}`));
		}
	}

	public static fromText(text: string) {
		const { givens, ...size } = parseFaceClues(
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
				return {
					heading,
					turns: isEmptyGridCharacter(clue)
						? undefined
						: parseNumber(clue, coord),
				} as const;
			},
			{ gridCount: 2 }
		);
		return new HotaruBeamPuzzle({
			...size,
			fireflies: givens.map(({ coord, value }) => ({ coord, ...value })),
		});
	}

	protected createSceneRenderer() {
		return createCellPathSceneRenderer(
			this.grid,
			Array.from(this.#fireflies, ([face, { heading, turns }]) => [
				face,
				{
					kind: 'circle',
					fill: 'white',
					direction: heading,
					...(turns !== undefined && { value: turns }),
				},
			])
		);
	}

	public override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const model = createCellPathModel(context, solver, this, [0, 1]);
		model.renderScene = this.createSceneRenderer();
		// The constraints represent firefly dots being the starting points of paths.
		const { dual } = model;
		const directedEdges = context.indicators(dual.directedEdges());
		const directedEdgeAssignments = context.ints(dual.directedEdges(), {
			min: -1,
			max: this.#fireflies.size - 1,
		});
		const { Not, And, Or, Iff } = context;

		// Bind directed edges to edges and force only one of them
		for (const edge of dual.directedEdges()) {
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

			const enabled = (edge: CellPathGraphTypes['directedEdge']) =>
				directedEdges.forceGet(edge).eq(1);

			// Edge assignments must be consistent along the path. If this edge terminates in a firefly,
			// it can terminate the path.
			if (!this.#fireflies.has(edge.to.primal)) {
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

		const { inDegree, outDegree, isConnected } = model.constraints;

		for (const vertex of dual.vertices()) {
			solver.add(outDegree(vertex, directedEdges).le(1));

			if (this.#fireflies.has(vertex.primal)) {
				solver.add(outDegree(vertex, directedEdges).eq(1));
			} else {
				solver.add(
					outDegree(vertex, directedEdges).eq(
						inDegree(vertex, directedEdges)
					)
				);
			}
		}

		const pathTurnsOn = (
			v: CellPathGraphTypes['vertex'],
			pathAssignment: number
		) => {
			const possibilities: Bool<string>[] = [];
			for (const outgoing of v.outgoingEdges()) {
				for (const incoming of v.incomingEdges()) {
					if (
						incoming.toUndirected().primal.isHorizontal ===
						outgoing.toUndirected().primal.isHorizontal
					) {
						continue;
					}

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

		const minimalConnected: CellPathGraphTypes['directedEdge'][] = [];

		for (const [assignmentNum, [face, { heading, turns }]] of [
			...this.#fireflies,
		].entries()) {
			const target = face.translate(Direction[heading]);
			const startingEdge = [...dual.getVertex(face).outgoingEdges()].find(
				(edge) => edge.to.primal === target
			);
			if (!startingEdge) {
				solver.add(context.off);
				continue;
			}

			if (minimalConnected.length === 0) {
				minimalConnected.push(startingEdge);
			}

			solver.add(
				isConnected(
					directedEdgeAssignments,
					(v) => v.eq(assignmentNum),
					[startingEdge]
				)
			);

			if (turns !== undefined) {
				solver.add(
					context
						.SumArray(
							Array.from(dual.vertices(), (v) => {
								if (this.#fireflies.has(v.primal)) {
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
			isConnected(directedEdges, (v) => v.eq(1), minimalConnected)
		);
		return model;
	}
}
