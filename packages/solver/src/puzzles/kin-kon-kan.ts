import { registerPuzzle } from '../catalog.js';
import { renderFramedScene, parseFramedGrid } from '../lib/grid/framed-grid.js';
import {
	PreviewPuzzle,
	cellRoomBorders,
	createCellValueModel,
	givenAt,
	getOrCreate,
	GridEdge,
	outputFactories,
	parseNumber,
	partitionRooms,
	Point,
	type Bool,
	type ContextExtended,
	type GridFace,
	type PolyominoRooms,
	type CartesianScene,
	type Solver,
	type CellValueSolution,
} from '../lib/index.js';

export enum Mirror {
	Empty,
	Slash,
	Backslash,
}

interface Endpoint {
	edge: GridEdge;
	gutter: Point;
	reflections?: number;
}

interface BeamPair {
	label: string;
	ends: readonly [Endpoint, Endpoint];
	reflections?: number;
}

export class KinKonKanPuzzle extends PreviewPuzzle<CellValueSolution<Mirror>> {
	// https://madmahoganypuzzles.wordpress.com/2020/11/10/puzzle-19-kinkonkan/
	static readonly example = `
 .[F3][B2][B2].[G3]...
    +---------+
    |GGHHHGGGG|
[E3]|GGHHHGGGG|
[A2]|GGHHHIJJJ|
[A2]|GGKKKIJJJ|
[G3]|HHHLMIJJJ|[H2]
[H2]|HHHLNNNOO|[C2]
    |HHHLPPPOO|[C2]
    |QQQQPPPOO|[F3]
    |QQQQPPPOO|
    +---------+
	 .....[D2][D2][E3].
`.trim();

	static {
		registerPuzzle({
			name: 'Kin-Kon-Kan',
			instructions:
				'Frame the room labels with + at the corners, one - per column above and below, and | on both sides. Omit the top or bottom gutter if it has no clues; otherwise enter one clue or dot per column. Beside each room row, enter a clue, a dot, or nothing on each side. Each beam letter must appear twice. Use [A2] for two reflections or A for an unspecified count.',
			parser: KinKonKanPuzzle,
		});
	}

	readonly partition: PolyominoRooms;
	readonly pairs: BeamPair[] = [];

	private constructor({
		board,
		gutters,
	}: ReturnType<typeof parseFramedGrid>) {
		const { faceWidth: width, faceHeight: height } = board.graph;
		super(board, outputFactories.faceOnlyGrid);
		const ends = new Map<string, Endpoint[]>();
		for (const [coord, token] of gutters) {
			const [x, y] = coord;
			const match = /^([A-Za-z])(\d*)$/.exec(token);
			if (!match) {
				throw new Error(
					`Invalid Kin-Kon-Kan clue at ${coord}: ${token}`
				);
			}
			const label = match[1];
			const horizontalGutter = y === -1 || y === height;
			const column = x === -1 ? 0 : width;
			const row = y === -1 ? 0 : height;
			const edge = horizontalGutter
				? this.grid.getEdge([x, row], [x + 1, row])
				: this.grid.getEdge([column, y], [column, y + 1]);
			const endpoints = ends.get(label) ?? [];
			endpoints.push({
				edge,
				gutter: coord,
				reflections: match[2]
					? parseNumber(match[2], coord)
					: undefined,
			});
			ends.set(label, endpoints);
		}
		for (const [label, endpoints] of ends) {
			if (endpoints.length !== 2) {
				throw new Error(`Expected exactly two endpoints for ${label}`);
			}
			const [a, b] = endpoints;
			if (
				a.reflections !== undefined &&
				b.reflections !== undefined &&
				a.reflections !== b.reflections
			) {
				throw new Error(`Conflicting reflection counts for ${label}`);
			}
			this.pairs.push({
				label,
				ends: [a, b],
				reflections: a.reflections ?? b.reflections,
			});
		}
		this.partition = partitionRooms(
			board,
			(face) => board.cells.get(face)![0].value
		);
	}

	static fromText(text: string) {
		return new KinKonKanPuzzle(parseFramedGrid(text));
	}

	override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const { isConnected } = context.graphConstraints(this.grid);
		const model = createCellValueModel(context, solver, this, {
			values: [Mirror.Empty, Mirror.Slash, Mirror.Backslash],
			glyphs: {
				[Mirror.Empty]: '.',
				[Mirror.Slash]: '/',
				[Mirror.Backslash]: '\\',
			},
		});
		const internalEdges = [...this.grid.edges()].filter(
			(edge) => !edge.isOnBoundary()
		);
		const beams = new Map(
			this.pairs.map((pair) => [
				pair,
				context.bools(internalEdges, {
					name: `beam_${pair.label}`,
				}),
			])
		);

		const mirrors = model.variables;
		const { And, Or, Implies } = context;
		// Whether a face is used by any beam pair.
		const usedByFace = new Map<GridFace, Bool<string>[]>(
			Array.from(this.grid.faces(), (v) => [v, []])
		);
		const { off, on } = context;

		for (const [pair, edgeIndicators] of beams) {
			const reflections: Bool<string>[] = [];
			// Builds connectivity constraints conditional on mirror presence/absence.
			// See 'distinguishes a five-bounce revisit from a disconnected four-bounce cycle touching the same mirror'
			// for why this is necessary.
			const links = new Map<
				GridEdge,
				{ neighbor: GridEdge; when: Bool<string> }[]
			>();
			const link = (a: GridEdge, b: GridEdge, when: Bool<string>) => {
				if (!edgeIndicators.has(a) || !edgeIndicators.has(b)) {
					return;
				}
				getOrCreate(links, a, () => []).push({ neighbor: b, when });
				getOrCreate(links, b, () => []).push({ neighbor: a, when });
			};
			for (const { edge } of pair.ends) {
				edgeIndicators.set(edge, on);
			}
			for (const [v, uses] of usedByFace) {
				const mirror = mirrors.forceGet(v);
				const { top, right, bottom, left } = v.namedEdges;
				const edges = { N: top, E: right, S: bottom, W: left };
				const active = (edge: GridEdge) =>
					edgeIndicators.get(edge) ?? off;
				const edgeVars = {
					N: active(edges.N),
					E: active(edges.E),
					S: active(edges.S),
					W: active(edges.W),
				};
				const used = Or(edgeVars.N, edgeVars.E, edgeVars.S, edgeVars.W);
				uses.push(used);
				if (pair.reflections !== undefined) {
					const isMirror = mirror.neq(Mirror.Empty);
					// We push two expressions here as if the mirror is hit multiple times, it should count for multiple hits.
					reflections.push(
						isMirror.and(edgeVars.N),
						isMirror.and(edgeVars.S)
					);
				}

				const empty = mirror.eq(Mirror.Empty);
				const slash = mirror.eq(Mirror.Slash);
				const backslash = mirror.eq(Mirror.Backslash);
				const { N, E, S, W } = edgeVars;
				solver.add(
					Implies(empty, And(E.eq(W), N.eq(S))),
					Implies(slash, And(N.eq(W), E.eq(S))),
					Implies(backslash, And(N.eq(E), S.eq(W)))
				);

				link(edges.E, edges.W, empty);
				link(edges.N, edges.S, empty);
				link(edges.N, edges.W, slash);
				link(edges.E, edges.S, slash);
				link(edges.N, edges.E, backslash);
				link(edges.S, edges.W, backslash);
			}
			solver.add(
				isConnected(
					edgeIndicators,
					(v) => v,
					[pair.ends[0].edge],
					(edge) => links.get(edge) ?? []
				)
			);

			if (pair.reflections !== undefined) {
				solver.add(context.Exactly(reflections, pair.reflections));
			}
		}

		for (const room of this.partition.rooms) {
			solver.add(
				context.Exactly(
					room.map((v) => mirrors.forceGet(v).neq(Mirror.Empty)),
					1
				)
			);
		}

		for (const [v, uses] of usedByFace) {
			solver.add(
				Implies(
					mirrors.forceGet(v).neq(Mirror.Empty),
					context.Some(uses)
				)
			);
		}

		return {
			...model,
			beams,
			renderScene: (solution: CellValueSolution<Mirror>) =>
				this.renderScene(solution),
		};
	}

	preview() {
		return this.renderScene();
	}

	renderScene(solution?: CellValueSolution<Mirror>): CartesianScene {
		const marks = cellRoomBorders(this.grid, this.partition);
		for (const { label, ends } of this.pairs) {
			for (const { gutter, reflections } of ends) {
				marks.push(
					givenAt(new Point(2 * gutter.x + 1, 2 * gutter.y + 1), {
						kind: 'label',
						value: label + (reflections ?? ''),
					})
				);
			}
		}
		for (const [face, mirror] of solution ?? []) {
			if (mirror === Mirror.Empty) {
				continue;
			}
			const slash = mirror === Mirror.Slash;
			const [x, y] = face.center.add([slash ? 1 : -1, -1]);
			marks.push({
				kind: 'vertex-line',
				layer: 'answer',
				x,
				y,
				direction: slash ? 'down-left' : 'down-right',
			});
		}
		return renderFramedScene(this.grid, marks);
	}
}
