import { registerPuzzle } from '../catalog.js';
import {
	createCellValueModel,
	outputFactories,
	type CellGivens,
	type ContextExtended,
	type GridFace,
	type Solver,
} from '../lib/index.js';
import {
	OutsideCountPuzzle,
	outsideCountInstructions,
	parseOutsideCounts,
} from '../lib/grid/outside-counts.js';
import { addPiecePlacementConstraints } from '../lib/grid/piece-placement.js';
import { readInventory } from '../lib/parsing/inventory.js';

const fleet = ['4', '3', '3', '2', '2', '2', '1', '1', '1', '1'];
const shipContinuation = {
	'<': 'right',
	'>': 'left',
	'^': 'down',
	v: 'up',
} as const;

export class BattleshipsPuzzle extends OutsideCountPuzzle {
	static readonly example = `
Fleet: 3 2 2 1 1 1
  311212
 +------+
4|<.....|
1|.....v|
1|......|
2|...<..|
1|O.....|
1|....W.|
 +------+
`.trim();

	static {
		registerPuzzle({
			name: 'Battleships',
			instructions: `Optional Fleet: 4 3 3 2 2 2 1 1 1 1. ${outsideCountInstructions} Use W for water, X ship, O submarine, M middle, < > ^ v ends.`,
			parser: BattleshipsPuzzle,
		});
	}

	readonly cellGivens: CellGivens;
	private constructor(
		input: ReturnType<typeof parseOutsideCounts>,
		private readonly lengths: number[]
	) {
		super(input, outputFactories.faceOnlyGrid);
		const clues = new Map<GridFace, { kind: 'label'; value: string }[]>();
		for (const [face, [{ value }]] of input.board.cells) {
			if (value === '.') {
				continue;
			}
			if (!/^[WXOM<>^v]$/.test(value)) {
				throw new Error(
					`Invalid ship clue at ${face.coord()}: ${value}`
				);
			}
			clues.set(face, [{ kind: 'label', value }]);
		}
		this.cellGivens = { clues };
	}

	static fromText(text: string) {
		const { grid, pieces } = readInventory(text, 'fleet', fleet);
		const clues = parseOutsideCounts(grid);
		const { faceWidth, faceHeight } = clues.board.graph;
		return new BattleshipsPuzzle(
			clues,
			pieces.map(({ text: token, error }) => {
				if (
					!/^[1-9]\d*$/.test(token) ||
					Number(token) > Math.max(faceWidth, faceHeight)
				) {
					throw error(`Invalid ship length: ${token}`);
				}
				return Number(token);
			})
		);
	}

	override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const model = createCellValueModel(context, solver, this, {
			values: [0, 1],
			glyphs: ['.', '#'],
		});
		const ships = this.lengths.map((length) =>
			this.grid.polyominoAt(
				Array.from({ length }, (_, x): [number, number] => [x, 0])
			)
		);
		addPiecePlacementConstraints(
			context,
			solver,
			this.grid,
			model,
			ships,
			'vertices'
		);
		const occupied = (face: GridFace) =>
			model.variables.get(face)?.eq(1) ?? context.off;
		this.addCountLineConstraints(context, solver, occupied);
		for (const [face, [{ value: mark }]] of this.input.board.cells) {
			if (mark === '.') {
				continue;
			}
			solver.add(model.variables.forceGet(face).eq(mark === 'W' ? 0 : 1));
			if (mark === 'W' || mark === 'X') {
				continue;
			}
			const adjacent = [face.up, face.down, face.left, face.right].map(
				occupied
			);
			solver.add(
				context.Exactly(
					adjacent,
					mark === 'O' ? 0 : mark === 'M' ? 2 : 1
				)
			);
			if (mark in shipContinuation) {
				const direction =
					shipContinuation[mark as keyof typeof shipContinuation];
				solver.add(occupied(face[direction]));
			}
		}
		return {
			...model,
			renderScene: this.createCountSceneRenderer((value) => ({
				kind: value ? 'shade' : 'blank',
			})),
		};
	}
}
