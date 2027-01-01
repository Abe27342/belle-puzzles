import { UnionFind } from './data-structures/union-find.js';
import type { GridType } from './grid/ast.js';
import { materializeBoard, type Board, type BoardFace } from './grid/board.js';
import { parseGrid } from './grid/parser.js';
import { constant, type GraphOutput } from './graph-output.js';
import type {
	CartesianGraphTypes,
	CartesianGridGraph,
	GridFace,
	Point,
} from './graph/index.js';
import {
	isEmptyGridCharacter,
	parseNumber,
	type ParsedFaceClues,
} from './text-grid.js';
import { createForceGetMap, getOrCreate } from './utils.js';

export interface PolyominoBoardSpec<T = number> extends ParsedFaceClues<T> {
	partition: PolyominoRooms;
}

export function parseRoomClues<T>(
	text: string,
	decode?: (token: string, coord: Point) => T
): PolyominoBoardSpec<T> {
	const { gridType, graph, cells } = materializeBoard(
		parseGrid(text, 'square', decode ? 2 : 1)
	);
	const board = { gridType, graph };
	const givens = new Map<GridFace, T>();
	if (decode) {
		for (const [face, [, clue]] of cells) {
			if (!isEmptyGridCharacter(clue.value)) {
				givens.set(face, decode(clue.value, face.coord()));
			}
		}
	}
	const partition = partitionRooms(
		board,
		(face) => cells.get(face)![0].value
	);
	return { board, partition, givens };
}

/** Parse room labels, optionally followed by a second grid of numeric clues (the default). */
export function parsePolyominoBoard(
	text: string,
	{ clueGrid = true } = {}
): PolyominoBoardSpec {
	return parseRoomClues(text, clueGrid ? parseNumber : undefined);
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
