import { UnionFind } from './data-structures/union-find.js';
import type { GridType } from './grid/ast.js';
import type { Board, BoardFace } from './grid/board.js';
import { constant, type GraphOutput } from './graph-output.js';
import type {
	CartesianGraphTypes,
	CartesianGridGraph,
	FaceGridSizeProps,
	GridFace,
	Point,
} from './graph/index.js';
import {
	isEmptyGridCharacter,
	parseNumber,
	parseTextGrids,
} from './text-grid.js';
import { createForceGetMap, getOrCreate } from './utils.js';

/** A room-label grid and a numeric clue grid of the same face dimensions. */
export interface PolyominoBoardSpec extends FaceGridSizeProps {
	/** Labels keyed by JSON.stringify([x, y]) in single-grid coordinates. */
	polyominoGrid: Map<string, string>;
	/** Nonempty clues from the second grid. Their meaning is puzzle-specific. */
	givens: {
		/** Zero-based face coordinate, measured from the top left. */
		coord: Point;
		/** Nonnegative integer written at that coordinate, including zero. */
		value: number;
	}[];
}

/** Parse room labels, optionally followed by a second grid of numeric clues (the default). */
export function parsePolyominoBoard(
	text: string,
	{ clueGrid = true } = {}
): PolyominoBoardSpec {
	const polyominoGrid = new Map<string, string>();
	const givens: PolyominoBoardSpec['givens'] = [];
	const { width, height } = parseTextGrids(
		text,
		([label, clue], coord) => {
			polyominoGrid.set(JSON.stringify(coord), label);
			if (clue !== undefined && !isEmptyGridCharacter(clue)) {
				givens.push({ coord, value: parseNumber(clue, coord) });
			}
		},
		{ gridCount: clueGrid ? 2 : 1 }
	);
	return { faceWidth: width, faceHeight: height, polyominoGrid, givens };
}

export interface PolyominoRooms<T = GridFace> {
	/** Maximal edge-connected groups of cells with the same label, in board order. */
	readonly rooms: readonly (readonly T[])[];
	sameRoom(a: T, b: T): boolean;
	/** Returns the member of `rooms` containing this cell. Throws for cells outside this grid. */
	roomOf(cell: T): readonly T[];
}

/** Read each face's label once. Repeated labels separated by a hole or another room stay distinct. */
export function partitionRooms<G extends GridType>(
	board: Board<G>,
	label: (face: BoardFace<G>) => string
): PolyominoRooms<BoardFace<G>> {
	type F = BoardFace<G>;
	const cells: F[] = [...board.graph.faces()];
	const components = new UnionFind(cells);
	const labels = new Map(cells.map((face) => [face, label(face)]));
	for (const edge of board.graph.edges()) {
		const [a, b] = edge.incidentFaces();
		if (a && b && labels.get(a) === labels.get(b)) {
			components.union(a, b);
		}
	}
	const groups = new Map<F, F[]>();
	const byCell = createForceGetMap<F, F[]>();
	for (const cell of cells) {
		const room = getOrCreate(groups, components.find(cell), () => []);
		room.push(cell);
		byCell.set(cell, room);
	}
	return {
		rooms: [...groups.values()],
		sameRoom: (a, b) => byCell.forceGet(a) === byCell.forceGet(b),
		roomOf: (cell) => byCell.forceGet(cell),
	};
}

/** Adapt single-grid coordinate labels from the rectangular text parser. */
export function createPolyominoRooms(
	grid: CartesianGridGraph,
	polyominoGrid: ReadonlyMap<string, string>
): PolyominoRooms {
	return partitionRooms(
		{ gridType: 'square', graph: grid },
		(face) => polyominoGrid.get(JSON.stringify(face.coord())) ?? '.'
	);
}

/** Draw shared room borders in Cartesian text without changing the outer frame. */
export function bindRoomBorders(
	grid: CartesianGridGraph,
	partition: PolyominoRooms,
	output: GraphOutput<CartesianGraphTypes>
) {
	const blank = constant(' ');
	const horizontal = constant('-');
	const vertical = constant('|');
	for (const edge of grid.edges()) {
		const [a, b] = edge.incidentFaces();
		if (a && b) {
			const boundary = edge.isHorizontal ? horizontal : vertical;
			output.edges.set(edge, partition.sameRoom(a, b) ? blank : boundary);
		}
	}
}
