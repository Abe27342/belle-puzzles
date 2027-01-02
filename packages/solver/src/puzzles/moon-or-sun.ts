import { registerGridPuzzle } from '../catalog.js';
import type { GridDocument, GridType } from '../lib/grid/ast.js';
import { parseGrid } from '../lib/grid/parser.js';
import { CenterPathPuzzle } from '../lib/grid/path-puzzle.js';
import { clueError } from '../lib/puzzle-numbers.js';
import {
	materializeRooms,
	type BoardFace,
	type ContextExtended,
	type PolyominoRooms,
	type Solver,
} from '../lib/index.js';

type SymbolClue = 'M' | 'S';

export class MoonOrSunPuzzle<
	G extends GridType = 'square'
> extends CenterPathPuzzle<G, SymbolClue> {
	static readonly registration = registerGridPuzzle({
		name: 'Moon or Sun',
		instructions:
			'Enter room labels, a blank line, then a matching grid with M for moon, S for sun and . for empty cells. Draw one loop visiting each room once, passing through all moons or all suns in that room and none of the other symbol. Alternate symbols when crossing room borders.',
		layerCount: 2,
		parser: MoonOrSunPuzzle,
		grids: {
			square: {
				example: `AABB
AABB
CCDD
CCDD

MM.S
..M.
.MS.
S..M`,
			},
			hexagonal: {
				example: ` | A A
< D ~ B
 > C C

 | M .
< S ~ S
 > . M`,
			},
			triangular: {
				example: `* - *
A A B
D C C

* - *
M . S
S . M`,
			},
		},
	});

	declare readonly partition: PolyominoRooms<BoardFace<G>>;

	constructor(document: GridDocument<G>) {
		const { board, partition } = materializeRooms<G>(document);
		const givens = new Map<BoardFace<G>, SymbolClue>();
		for (const [face, [, cell]] of board.cells) {
			const symbol = cell.value.toUpperCase();
			if (symbol === 'M' || symbol === 'S') {
				givens.set(face, symbol);
			} else if (symbol !== '.') {
				throw clueError(board, face, 'Expected M, S or .', 1);
			}
		}
		super(
			board,
			givens,
			(value) => ({
				kind: 'label',
				value: value === 'M' ? '\u263d' : '\u2600',
			}),
			partition
		);
	}

	static fromGrid<T extends GridType>(document: GridDocument<T>) {
		return new MoonOrSunPuzzle<T>(document);
	}

	static fromText(text: string) {
		return MoonOrSunPuzzle.fromGrid(parseGrid(text, 'square', 2));
	}

	override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const model = this.roomLoopModel(context, solver, this.partition);
		const { rooms, variables, used } = model;
		const moon = context.bools(rooms.vertices());
		for (const room of rooms.vertices()) {
			const roomIsMoon = moon.forceGet(room);
			const symbols = new Set<SymbolClue>();
			for (const face of room) {
				const clue = this.givens.get(face);
				if (clue) {
					symbols.add(clue);
					solver.add(
						context.Iff(
							used(face),
							clue === 'M' ? roomIsMoon : roomIsMoon.not()
						)
					);
				}
			}
			// Choosing an absent symbol would let the loop skip every clue.
			if (!symbols.has('M')) {
				solver.add(roomIsMoon.not());
			}
			if (!symbols.has('S')) {
				solver.add(roomIsMoon);
			}
		}
		// Neighboring rooms need only alternate if the loop crosses their boundary.
		for (const {
			vertices: [a, b],
			crossings,
		} of rooms.edges()) {
			const crossed = context.Some(
				crossings.map((link) => variables.forceGet(link).eq(1))
			);
			solver.add(
				context.Implies(crossed, moon.forceGet(a).neq(moon.forceGet(b)))
			);
		}
		return model;
	}
}
