import { UnionFind } from './data-structures/union-find.js';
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

/** Parse two blank-line-separated grids: room labels first, numeric clues (or dots) second. */
export function parsePolyominoBoard(text: string): PolyominoBoardSpec {
	const polyominoGrid = new Map<string, string>();
	const givens: PolyominoBoardSpec['givens'] = [];
	const { width, height } = parseTextGrids(
		text,
		([label, clue], coord) => {
			polyominoGrid.set(JSON.stringify(coord), label);
			if (!isEmptyGridCharacter(clue)) {
				givens.push({ coord, value: parseNumber(clue, coord) });
			}
		},
		{ gridCount: 2 }
	);
	return { faceWidth: width, faceHeight: height, polyominoGrid, givens };
}

export interface PolyominoRooms {
	/** Partitions all in-bounds faces into maximal edge-connected regions of one label. */
	readonly rooms: readonly (readonly GridFace[])[];
	/** Whether two faces of this grid belong to the same region, even if not adjacent. */
	sameRoom(a: GridFace, b: GridFace): boolean;
	/** Returns the member of `rooms` containing this face. Throws for faces outside this grid. */
	roomOf(face: GridFace): readonly GridFace[];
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
	const components = new UnionFind(grid.faces());
	const label = (face: GridFace) =>
		polyominoGrid.get(JSON.stringify(face.coord('singleGrid'))) ?? '.';
	for (const face of grid.faces()) {
		const current = label(face);
		for (const neighbor of [face.right, face.down]) {
			if (neighbor.isInBounds() && label(neighbor) === current) {
				components.union(face, neighbor);
			}
		}
	}

	const groups = new Map<GridFace, GridFace[]>();
	const byFace = createForceGetMap<GridFace, GridFace[]>();
	for (const face of grid.faces()) {
		const room = getOrCreate(groups, components.find(face), () => []);
		room.push(face);
		byFace.set(face, room);
	}
	const partition: PolyominoRooms = {
		rooms: [...groups.values()],
		sameRoom: (a, b) => byFace.forceGet(a) === byFace.forceGet(b),
		roomOf: (face) => byFace.forceGet(face),
	};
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
