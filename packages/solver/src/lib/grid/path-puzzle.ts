import type { Model, Solver } from 'z3-solver';
import { DualGraph, type DualGraphTypes } from '../graph/index.js';
import type { PolyominoRooms } from '../polyomino-rooms.js';
import type {
	ContextExtended,
	PuzzleDefinition,
	PuzzleModel,
} from '../puzzle.js';
import { renderBoardPath } from '../scene/path-scene.js';
import type { CellTile, PuzzleScene } from '../scene/scene.js';
import { createValueVariables } from '../value-model.js';
import type { GridType } from './ast.js';
import type {
	BoardFace,
	BoardGraph,
	BoardGraphTypes,
	ParsedBoard,
} from './board.js';
import { renderLatticePath } from './path-output.js';
import { RoomGraph } from './room-graph.js';

type Edge<G extends GridType> = BoardGraphTypes<G>['edge'];
type Solution<K> = Map<K, 0 | 1>;

/** Binary paths keyed by primal sides or dual links, displayed on the primal board. */
export abstract class PathPuzzle<
	G extends GridType,
	K,
	V extends string | number = number
> implements PuzzleDefinition<Solution<K>>
{
	readonly grid: BoardGraph<G>;
	readonly clues = new Map<BoardFace<G>, CellTile>();

	constructor(
		readonly board: ParsedBoard<G>,
		readonly givens: ReadonlyMap<BoardFace<G>, V>,
		tile: (value: V) => CellTile,
		private readonly placement: 'along' | 'across',
		private readonly primal: (key: K) => Edge<G>,
		readonly partition?: PolyominoRooms<BoardFace<G>>
	) {
		this.grid = board.graph;
		for (const [face, value] of givens) {
			this.clues.set(face, tile(value));
		}
	}

	static preview(
		this: { fromText(text: string): { preview(): PuzzleScene } },
		text: string
	) {
		return this.fromText(text).preview();
	}

	preview() {
		return this.sceneRenderer();
	}

	private activeEdges(solution?: Solution<K>) {
		const active = new Set<Edge<G>>();
		for (const [key, value] of solution ?? []) {
			if (value) {
				active.add(this.primal(key));
			}
		}
		return active;
	}

	get sceneRenderer() {
		return (solution?: Solution<K>) =>
			renderBoardPath<G>(
				this.board,
				this.clues,
				this.partition,
				this.placement,
				this.activeEdges(solution)
			);
	}

	protected indicators(
		context: ContextExtended<string>,
		solver: Solver<string>,
		keys: Iterable<K>
	) {
		const model = createValueVariables<K, 0 | 1>(context, solver, {
			keys,
			values: [0, 1],
			name: (_, i) => `path_${i}`,
		});
		return {
			variables: model.variables,
			keyAssignments: model.keyAssignments,
			renderScene: this.sceneRenderer,
			resolve: (assignment: Model<string>) => {
				const solution = model.decodeSolution(assignment);
				return {
					solution,
					output: renderLatticePath<G>(
						this.board,
						this.givens,
						this.placement,
						this.activeEdges(solution)
					),
				};
			},
		};
	}

	abstract buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	): PuzzleModel<Solution<K>>;

	build(context: ContextExtended<string>, solver: Solver<string>) {
		return this.buildModel(context, solver);
	}
}

type Link<G extends GridType> = DualGraphTypes<BoardGraphTypes<G>>['edge'];

export abstract class CenterPathPuzzle<
	G extends GridType,
	V extends string | number = number
> extends PathPuzzle<G, Link<G>, V> {
	constructor(
		board: ParsedBoard<G>,
		givens: ReadonlyMap<BoardFace<G>, V>,
		tile: (value: V) => CellTile,
		partition?: PolyominoRooms<BoardFace<G>>
	) {
		super(board, givens, tile, 'across', (edge) => edge.primal, partition);
	}

	protected pathModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const dual = new DualGraph<BoardGraphTypes<G>>(this.grid);
		return {
			...this.indicators(context, solver, dual.edges()),
			dual,
			constraints:
				context.graphConstraints<DualGraphTypes<BoardGraphTypes<G>>>(
					dual
				),
		};
	}

	/** A single loop that enters and leaves each room exactly once. */
	protected roomLoopModel(
		context: ContextExtended<string>,
		solver: Solver<string>,
		partition: PolyominoRooms<BoardFace<G>>
	) {
		const model = this.pathModel(context, solver);
		const { dual, variables, constraints } = model;
		const rooms = new RoomGraph<G>(partition, dual);
		const used = (face: BoardFace<G>) =>
			constraints.degree(dual.getVertex(face), variables).eq(2);
		let roots: Link<G>[] | undefined;
		for (const room of rooms.vertices()) {
			const crossings = Array.from(rooms.incidentEdges(room)).flatMap(
				(edge) => edge.crossings
			);
			solver.add(
				context
					.SumArray(crossings.map((link) => variables.forceGet(link)))
					.eq(2)
			);
			// Every room has a used crossing, so the smallest boundary suffices for loop roots.
			if (!roots || crossings.length < roots.length) {
				roots = crossings;
			}
		}
		solver.add(constraints.isConnectedLoop(variables, roots));
		return { ...model, rooms, used };
	}
}
