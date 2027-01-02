import {
	constant,
	givenAt,
	parseDoubledResolutionGrid,
	type Arith,
	type CartesianGridGraph,
	type CellValueModel,
	type CreateOutput,
	type GridEdge,
	type Point,
	type TextGridVisitor,
} from '../index.js';

export type Inequality = '<' | '>' | '^' | 'v';

/** Leave face and vertex syntax to the puzzle; resolve edges after board validation. */
export function parseInequalityGrid(
	text: string,
	faces: TextGridVisitor,
	vertices: TextGridVisitor
) {
	const tokens = new Map<Point, string>();
	const size = parseDoubledResolutionGrid(text, {
		faces,
		vertices,
		edges: ([token], coord) => tokens.set(coord, token),
	});
	return { ...size, tokens };
}

/** Validates placement and binds ASCII clues. Non-sign tokens require a puzzle-specific parser. */
export function bindInequalityEdges<T extends number = never>(
	{
		grid,
		output,
	}: { grid: CartesianGridGraph; output: ReturnType<CreateOutput> },
	tokens: ReadonlyMap<Point, string>,
	options: {
		invalidEdge: (coord: Point) => Error;
		invalidSign: (coord: Point) => Error;
		parseDifference?: (token: string, coord: Point) => T;
	}
) {
	const clues = new Map<GridEdge, Inequality | T>();
	for (const [coord, token] of tokens) {
		const edge = grid.getFromCenter(coord);
		if (edge.type !== 'edge' || edge.isOnBoundary()) {
			throw options.invalidEdge(coord);
		}
		let clue: Inequality | T;
		if (token === '<' || token === '>' || token === '^' || token === 'v') {
			if (edge.isHorizontal !== (token === '^' || token === 'v')) {
				throw options.invalidSign(coord);
			}
			clue = token;
		} else if (options.parseDifference) {
			clue = options.parseDifference(token, coord);
		} else {
			throw options.invalidSign(coord);
		}
		clues.set(edge, clue);
		output.edges.set(edge, constant(clue));
	}
	return clues;
}

export function inequalityMarks(
	clues: ReadonlyMap<GridEdge, Inequality | number>
) {
	return Array.from(clues, ([edge, value]) =>
		givenAt(
			edge.center,
			typeof value === 'number'
				? { kind: 'circle', fill: 'white', value }
				: { kind: 'label', value }
		)
	);
}

/** Left before right, or top before bottom, regardless of edge traversal. */
export function adjacentValues(
	edge: GridEdge,
	variables: CellValueModel<number>['variables']
) {
	return [...edge.incidentFaces()]
		.sort((a, b) => a.center.compare(b.center))
		.map((face) => variables.forceGet(face));
}

/** A strict comparison only: the tip points at the smaller value. */
export function inequality(
	sign: Inequality,
	a: Arith<string>,
	b: Arith<string>
) {
	return sign === '<' || sign === '^' ? a.lt(b) : a.gt(b);
}
