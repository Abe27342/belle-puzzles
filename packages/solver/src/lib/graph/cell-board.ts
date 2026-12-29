import {
	layoutCells,
	type CellAddress,
	type GridLayout,
	type GridType,
} from '../grid-layout.js';
import type { GridToken } from '../text-grid.js';
import type { PlanarGraph } from './grid.js';
import { Point } from './point.js';
import { getOrCreate } from '../utils.js';

export interface BoardGraphTypes {
	coord: Point;
	vertex: BoardVertex;
	edge: BoardEdge;
	directedEdge: BoardStep;
	face: BoardCell;
}

export class BoardVertex {
	readonly type = 'vertex';
	readonly outgoing: BoardStep[] = [];
	constructor(readonly point: Point) {}
	outgoingEdges() {
		return this.outgoing;
	}
	incomingEdges() {
		return this.outgoing.map((step) => step.invert());
	}
	incidentEdges() {
		return this.outgoing.map((step) => step.edge);
	}
	neighbors() {
		return this.outgoing.map((step) => step.to);
	}
	toString() {
		return this.point.toString();
	}
}

export class BoardStep {
	readonly type = 'directedEdge';
	constructor(
		readonly edge: BoardEdge,
		readonly from: BoardVertex,
		readonly to: BoardVertex
	) {}
	invert(): BoardStep {
		return this === this.edge.forward
			? this.edge.reverse
			: this.edge.forward;
	}
	toUndirected() {
		return this.edge;
	}
	successors() {
		return this.to.outgoingEdges();
	}
	predecessors() {
		return this.from.incomingEdges();
	}
	neighbors() {
		return [...this.predecessors(), ...this.successors()];
	}
}

export class BoardEdge {
	readonly type = 'edge';
	readonly cells: BoardCell[] = [];
	readonly forward: BoardStep;
	readonly reverse: BoardStep;
	constructor(readonly vertices: [BoardVertex, BoardVertex]) {
		const [a, b] = vertices;
		this.forward = new BoardStep(this, a, b);
		this.reverse = new BoardStep(this, b, a);
		a.outgoing.push(this.forward);
		b.outgoing.push(this.reverse);
	}
	neighbors() {
		return this.vertices
			.flatMap((v) => v.incidentEdges())
			.filter((e) => e !== this);
	}
}

export class BoardCell {
	readonly type = 'face';
	constructor(
		readonly address: CellAddress,
		readonly tokens: GridToken[],
		readonly vertices: BoardVertex[],
		readonly edges: BoardEdge[],
		readonly node: BoardVertex
	) {}
	incidentEdges() {
		return this.edges;
	}
	incidentVertices() {
		return this.vertices;
	}
	neighbors(): BoardCell[] {
		return this.edges
			.flatMap((edge) => edge.cells)
			.filter((cell) => cell !== this);
	}
}

/** A finite graph with shared vertices and one pair of directed steps per edge. */
export class BoardGraph implements PlanarGraph<BoardGraphTypes> {
	private readonly points = new Map<string, BoardVertex>();
	private readonly links: BoardEdge[] = [];
	protected readonly cells: BoardCell[] = [];
	vertices() {
		return this.points.values();
	}
	edges() {
		return this.links.values();
	}
	faces() {
		return this.cells.values();
	}
	*directedEdges() {
		for (const edge of this.links) {
			yield edge.forward;
			yield edge.reverse;
		}
	}
	vertex(point: Point) {
		return getOrCreate(
			this.points,
			point.toString(),
			() => new BoardVertex(point)
		);
	}
	connect(a: BoardVertex, b: BoardVertex) {
		const existing = a.outgoing.find((step) => step.to === b);
		if (existing) {
			return existing.edge;
		}
		const edge = new BoardEdge([a, b]);
		this.links.push(edge);
		return edge;
	}
}

// In the integer embedding the generators are (2,0) and (1,3).
// The down triangle's center is offset by (1,-1) from its paired up triangle.
function cellCenter(type: GridType, { x, y, representative }: CellAddress) {
	if (type === 'square') {
		return new Point(x, y);
	}
	const offset = representative?.up === false ? 1 : 0;
	return new Point(2 * x + y + offset, 3 * y - offset);
}

function corners(
	type: GridType,
	{ x, y }: Point,
	address: CellAddress
): Point[] {
	switch (type) {
		case 'hexagonal':
			return [
				[0, -2],
				[1, -1],
				[1, 1],
				[0, 2],
				[-1, 1],
				[-1, -1],
			].map(([dx, dy]) => new Point(x + dx, y + dy));
		case 'triangular':
			return address.representative?.up
				? [
						new Point(x, y - 2),
						new Point(x + 1, y + 1),
						new Point(x - 1, y + 1),
				  ]
				: [
						new Point(x - 1, y - 1),
						new Point(x + 1, y - 1),
						new Point(x, y + 2),
				  ];
		case 'square':
			return [
				new Point(x, y),
				new Point(x + 1, y),
				new Point(x + 1, y + 1),
				new Point(x, y + 1),
			];
	}
}

/** The boundary mesh and its cell adjacency graph share no exterior or hole nodes. */
export class CellBoard extends BoardGraph {
	readonly adjacency = new BoardGraph();
	constructor(readonly layout: GridLayout) {
		super();
		for (const { address, tokens } of layoutCells(layout)) {
			const center = cellCenter(layout.type, address);
			const vertices = corners(layout.type, center, address).map(
				(point) => this.vertex(point)
			);
			const edges = vertices.map((vertex, i) =>
				this.connect(vertex, vertices[(i + 1) % vertices.length])
			);
			const node = this.adjacency.vertex(center);
			const cell = new BoardCell(address, tokens, vertices, edges, node);
			this.cells.push(cell);
			for (const edge of edges) {
				const neighbor = edge.cells[0];
				if (neighbor) {
					this.adjacency.connect(neighbor.node, node);
				}
				edge.cells.push(cell);
			}
		}
	}
}
