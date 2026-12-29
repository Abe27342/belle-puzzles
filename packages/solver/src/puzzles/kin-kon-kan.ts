import { registerPuzzle } from '../catalog.js';
import {
	CartesianGridPuzzle,
	createVertexPolyominoRooms,
	createVertexValueModel,
	Direction,
	givenAt,
	getOrCreate,
	GridEdge,
	outputFactories,
	parseNumber,
	parsePolyominoBoard,
	parseTextGrids,
	Point,
	type Bool,
	type ContextExtended,
	type GridVertex,
	type PolyominoBoardSpec,
	type PolyominoRooms,
	type SceneMark,
	type Solver,
	type Vector,
	type VertexValueSolution,
} from '../lib/index.js';
import { cellRoomBorders } from '../lib/scene/path-scene.js';

export enum Mirror {
	Empty,
	Slash,
	Backslash,
}

interface Endpoint {
	vertex: GridVertex;
	inward: Vector;
	reflections?: number;
}

interface BeamPair {
	label: string;
	ends: readonly [Endpoint, Endpoint];
	reflections?: number;
}

export class KinKonKanPuzzle extends CartesianGridPuzzle<
	VertexValueSolution<Mirror>
> {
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

	readonly partition: PolyominoRooms<GridVertex>;
	readonly pairs: BeamPair[] = [];

	private constructor(board: PolyominoBoardSpec, cells: Map<Point, string>) {
		const { faceWidth: width, faceHeight: height } = board;
		super(
			{ vertexWidth: width, vertexHeight: height },
			outputFactories.vertexOnlyGrid
		);
		const ends = new Map<string, Endpoint[]>();
		for (const [coord, token] of cells) {
			const [x, y] = coord;
			const horizontalGutter = y === 0 || y === height + 1;
			const match = /^([A-Za-z])(\d*)$/.exec(token);
			if (!match) {
				throw new Error(
					`Invalid Kin-Kon-Kan clue at ${coord}: ${token}`
				);
			}
			const label = match[1];
			const inward = horizontalGutter
				? y === 0
					? Direction.S
					: Direction.N
				: x === 0
				? Direction.E
				: Direction.W;
			const vertex = this.grid.getVertex([
				x - 1 + inward.dx / 2,
				y - 1 + inward.dy / 2,
			]);
			const endpoints = ends.get(label) ?? [];
			endpoints.push({
				vertex,
				inward,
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
		this.partition = createVertexPolyominoRooms(
			this.grid,
			board.polyominoGrid
		);
	}

	static fromText(text: string) {
		const lines = text
			.trim()
			.replace(/\r\n?/g, '\n')
			.split('\n')
			.map((line) => line.replace(/[^\S\n]/g, ''));
		const isFrame = (line: string) => /^\+-+\+$/.test(line);
		const top = isFrame(lines[0]) ? 0 : 1;
		const bottom =
			lines.length - (isFrame(lines[lines.length - 1]) ? 1 : 2);
		const frame = lines[top];
		if (bottom <= top + 1 || !isFrame(frame) || frame !== lines[bottom]) {
			throw new Error(
				'Expected matching +---+ frame lines above and below the rooms'
			);
		}
		const width = frame.length - 2;
		const rows = lines.slice(top + 1, bottom);
		const clues = new Map<Point, string>();
		const readGutter = (
			line: string,
			x: number,
			y: number,
			length: number
		) => {
			const size = parseTextGrids(
				line,
				([token], coord) => clues.set(new Point(x + coord.x, y), token),
				{ gridCount: 1 }
			);
			if (size.width !== length) {
				throw new Error(`Expected ${length} gutter cells at ${x},${y}`);
			}
		};
		if (top > 0) {
			readGutter(lines[0], 1, 0, width);
		}
		const rooms = rows.map((line, i) => {
			const parts = line.split('|');
			if (parts.length !== 3 || !parts[1]) {
				throw new Error(`Expected |room labels| in board row ${i + 1}`);
			}
			if (parts[0]) {
				readGutter(parts[0], 0, i + 1, 1);
			}
			if (parts[2]) {
				readGutter(parts[2], width + 1, i + 1, 1);
			}
			return parts[1];
		});
		if (bottom + 1 < lines.length) {
			readGutter(lines[bottom + 1], 1, rows.length + 1, width);
		}
		const board = parsePolyominoBoard(rooms.join('\n'), {
			clueGrid: false,
		});
		if (board.faceWidth !== width) {
			throw new Error('Frame width must match the room grid');
		}
		return new KinKonKanPuzzle(board, clues);
	}

	override build(context: ContextExtended<string>, solver: Solver<string>) {
		const { isConnected } = context.graphConstraints(this.grid);
		const model = createVertexValueModel(context, solver, this, {
			values: [Mirror.Empty, Mirror.Slash, Mirror.Backslash],
			glyphs: {
				[Mirror.Empty]: '.',
				[Mirror.Slash]: '/',
				[Mirror.Backslash]: '\\',
			},
		});
		const beams = new Map(
			this.pairs.map((pair) => [
				pair,
				context.bools(this.grid.edges(), {
					name: `beam_${pair.label}`,
				}),
			])
		);

		const mirrors = model.variables;
		const { And, Or, Implies } = context;
		// Whether a vertex is used by any beam pair.
		const usedByVertex = new Map<GridVertex, Bool<string>[]>(
			Array.from(this.grid.vertices(), (v) => [v, []])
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
			const [root] = pair.ends.map(({ vertex, inward }) => {
				// Simulate an indicator edge leaving the grid. This makes boundary conditions easier to handle.
				const edgeLeavingGrid = this.grid.getEdge(
					vertex,
					vertex.translate(inward.scale(-1))
				);
				edgeIndicators.set(edgeLeavingGrid, on);
				return edgeLeavingGrid;
			});
			for (const [v, uses] of usedByVertex) {
				const mirror = mirrors.forceGet(v);
				const edgeAt = (dir: Vector) =>
					this.grid.getEdge(v, v.translate(dir));
				const edges = {
					N: edgeAt(Direction.N),
					E: edgeAt(Direction.E),
					S: edgeAt(Direction.S),
					W: edgeAt(Direction.W),
				};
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
					[root],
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

		for (const [v, uses] of usedByVertex) {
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
			renderScene: (solution: VertexValueSolution<Mirror>) =>
				this.renderScene(solution),
		};
	}

	renderScene(solution: VertexValueSolution<Mirror>) {
		const { vertexWidth: width, vertexHeight: height } = this.grid;
		const marks: SceneMark[] = [];
		for (const mark of cellRoomBorders(this.grid, this.partition)) {
			marks.push({ ...mark, x: mark.x + 2, y: mark.y + 2 });
		}
		for (let x = 0; x < width; x++) {
			for (const y of [1, 2 * height + 1]) {
				marks.push({
					kind: 'border',
					layer: 'given',
					side: 'bottom',
					x: 2 * x + 3,
					y,
				});
			}
		}
		for (let y = 0; y < height; y++) {
			for (const x of [1, 2 * width + 1]) {
				marks.push({
					kind: 'border',
					layer: 'given',
					side: 'right',
					x,
					y: 2 * y + 3,
				});
			}
		}
		for (const { label, ends } of this.pairs) {
			for (const { vertex, inward, reflections } of ends) {
				marks.push(
					givenAt(vertex.center.add([3, 3]).add(inward.negate()), {
						kind: 'label',
						value: label + (reflections ?? ''),
					})
				);
			}
		}
		for (const [vertex, mirror] of solution) {
			if (mirror === Mirror.Empty) {
				continue;
			}
			const slash = mirror === Mirror.Slash;
			const [x, y] = vertex.center.add([slash ? 4 : 2, 2]);
			marks.push({
				kind: 'vertex-line',
				layer: 'answer',
				x,
				y,
				direction: slash ? 'down-left' : 'down-right',
			});
		}
		return {
			type: 'square' as const,
			faceWidth: width + 2,
			faceHeight: height + 2,
			marks,
		};
	}
}
