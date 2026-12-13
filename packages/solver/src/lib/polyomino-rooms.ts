import { UnionFind } from './data-structures/union-find.js';
import { constant, type GraphOutput } from './graph-output.js';
import type {
	CartesianGraphTypes,
	CartesianGridGraph,
	FaceGridSizeProps,
	GridFace,
	GridVertex,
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
	/** Maximal orthogonally connected groups of cells with the same label. */
	readonly rooms: readonly (readonly T[])[];
	sameRoom(a: T, b: T): boolean;
	/** Returns the member of `rooms` containing this cell. Throws for cells outside this grid. */
	roomOf(cell: T): readonly T[];
}

function partitionRooms<
	T extends { coord(): Point; right: T; down: T; isInBounds(): boolean }
>(cells: readonly T[], labels: ReadonlyMap<string, string>): PolyominoRooms<T> {
	const components = new UnionFind(cells);
	const label = (cell: T) => labels.get(JSON.stringify(cell.coord())) ?? '.';
	for (const cell of cells) {
		const current = label(cell);
		for (const neighbor of [cell.right, cell.down]) {
			if (neighbor.isInBounds() && label(neighbor) === current) {
				components.union(cell, neighbor);
			}
		}
	}
	const groups = new Map<T, T[]>();
	const byCell = createForceGetMap<T, T[]>();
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

/** Partition the displayed cells of a center-to-center path puzzle using its solver vertices. */
export function createVertexPolyominoRooms(
	grid: CartesianGridGraph,
	labels: ReadonlyMap<string, string>
): PolyominoRooms<GridVertex> {
	return partitionRooms(Array.from(grid.vertices()), labels);
}

/**
 * Resolve labels on the puzzle's own grid so room queries use its face identities.
 * @param output If supplied, render shared edges as spaces within a room and
 * as "-" or "|" between rooms. Leave the outer border unchanged.
 */
export function createPolyominoRooms(
	grid: CartesianGridGraph,
	polyominoGrid: ReadonlyMap<string, string>,
	output?: GraphOutput<CartesianGraphTypes>
): PolyominoRooms {
	const partition = partitionRooms(Array.from(grid.faces()), polyominoGrid);
	if (output) {
		const blank = constant(' ');
		const horizontal = constant('-');
		const vertical = constant('|');
		for (const edge of grid.edges()) {
			const [a, b] = edge.incidentFaces();
			if (a && b) {
				const boundary = edge.isHorizontal ? horizontal : vertical;
				output.edges.set(
					edge,
					partition.sameRoom(a, b) ? blank : boundary
				);
			}
		}
	}
	return partition;
}
