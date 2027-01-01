import type { Solver } from 'z3-solver';
import { outputFactories } from '../cartesian-grid-puzzle.js';
import {
	CartesianGridGraph,
	DualGraph,
	GridEdge,
	type DualGraphTypes,
} from '../graph/index.js';
import {
	constant,
	createGraphOutput,
	type GraphOutput,
} from '../graph-output.js';
import type { PolyominoRooms } from '../polyomino-rooms.js';
import type {
	BuiltPuzzle,
	ContextExtended,
	PuzzleDefinition,
} from '../puzzle.js';
import { renderBoardPath } from '../scene/path-scene.js';
import type { CellTile, PuzzleScene } from '../scene/scene.js';
import { createValueModel } from '../value-model.js';
import type { GridType } from './ast.js';
import type {
	BoardFace,
	BoardGraph,
	BoardGraphTypes,
	ParsedBoard,
} from './board.js';
import { withBoardTextOutput } from './board-output.js';

type Edge<G extends GridType> = BoardGraphTypes<G>['edge'];
type Solution<K> = Map<K, 0 | 1>;

/** Binary paths keyed by primal sides or dual links, displayed on the primal board. */
export abstract class PathPuzzle<G extends GridType, K>
	implements PuzzleDefinition<Solution<K>>
{
	readonly grid: BoardGraph<G>;
	readonly output: GraphOutput<BoardGraphTypes<G>>;
	readonly clues = new Map<BoardFace<G>, CellTile>();

	constructor(
		readonly board: ParsedBoard<G>,
		readonly givens: ReadonlyMap<BoardFace<G>, number>,
		tile: (value: number) => CellTile,
		private readonly placement: 'along' | 'across',
		private readonly primal: (key: K) => Edge<G>,
		readonly partition?: PolyominoRooms<BoardFace<G>>
	) {
		this.grid = board.graph;
		this.output =
			this.grid instanceof CartesianGridGraph
				? (placement === 'along'
						? outputFactories.linedGrid
						: outputFactories.cellPathGrid)(this.grid)
				: createGraphOutput<BoardGraphTypes<G>>();
		for (const [face, value] of givens) {
			this.clues.set(face, tile(value));
			this.output.faces.set(face, constant(value));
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

	get sceneRenderer() {
		return (solution?: Solution<K>) => {
			const active = new Set<Edge<G>>();
			for (const [key, value] of solution ?? []) {
				if (value) {
					active.add(this.primal(key));
				}
			}
			return renderBoardPath<G>(
				this.board,
				this.clues,
				this.partition,
				this.placement,
				active
			);
		};
	}

	protected indicators(
		context: ContextExtended<string>,
		solver: Solver<string>,
		keys: Iterable<K>
	) {
		const model = createValueModel<K, 0 | 1, BoardGraphTypes<G>>(
			context,
			solver,
			{
				keys,
				values: [0, 1],
				output: this.output,
				name: (_, i) => `path_${i}`,
				bind: (output, key, binding) =>
					output.edges.set(this.primal(key), binding),
				glyphs: (key) => {
					const edge = this.primal(key);
					if (!(edge instanceof GridEdge)) {
						return ['0', '1'];
					}
					return [
						' ',
						edge.isHorizontal === (this.placement === 'along')
							? '-'
							: '|',
					];
				},
			}
		);
		model.renderScene = this.sceneRenderer;
		return model;
	}

	abstract buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	): BuiltPuzzle<BoardGraphTypes<G>, Solution<K>>;

	build(context: ContextExtended<string>, solver: Solver<string>) {
		return withBoardTextOutput(
			this.board,
			this.buildModel(context, solver),
			(face, display) => {
				// List active side indices on both incident cells, even for shared sides.
				const digits = [...face.incidentEdges()]
					.map((edge, i) =>
						display.edges.get(edge) === '1' ? String(i) : ''
					)
					.join('');
				return digits ? `[${digits}]` : '.';
			}
		);
	}
}

type Link<G extends GridType> = DualGraphTypes<BoardGraphTypes<G>>['edge'];

export abstract class CenterPathPuzzle<G extends GridType> extends PathPuzzle<
	G,
	Link<G>
> {
	constructor(
		board: ParsedBoard<G>,
		givens: ReadonlyMap<BoardFace<G>, number>,
		tile: (value: number) => CellTile,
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
}
