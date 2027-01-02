import { registerPuzzle } from '../catalog.js';
import { addLatinConstraints } from '../lib/grid/latin-model.js';
import {
	cornerClues,
	CellValuePuzzle,
	createCellValueModel,
	bindRoomBorders,
	ensureNonEmpty,
	parsePolyominoBoard,
	type ContextExtended,
	type GridFace,
	type PolyominoBoardSpec,
	type PolyominoRooms,
	type Solver,
} from '../lib/index.js';

export type InshiNoHeyaPuzzleProps = PolyominoBoardSpec;

export class InshiNoHeyaPuzzle extends CellValuePuzzle<number> {
	static readonly example = `
AABB
ACDB
ECCF
EGGF

4.[12].
.[12]4.
[12]..6
.2..
`.trim();

	static {
		registerPuzzle({
			name: 'Inshi no Heya',
			instructions:
				'Enter two square grids separated by a blank line: room labels first, then one product per room. Use dots for empty cells in the product grid and brackets for multi-digit products.',
			parser: InshiNoHeyaPuzzle,
		});
	}

	readonly #partition: PolyominoRooms;
	readonly #products = new Map<
		readonly GridFace[],
		{ face: GridFace; value: number }
	>();

	constructor(props: InshiNoHeyaPuzzleProps) {
		super(props.board);
		if (this.grid.faceWidth !== this.grid.faceHeight) {
			throw new Error('Expected a square Inshi no Heya grid');
		}
		this.#partition = props.partition;
		bindRoomBorders(this.grid, this.#partition, this.output);
		for (const [face, value] of props.givens) {
			const room = this.#partition.roomOf(face);
			if (this.#products.has(room)) {
				throw new Error(
					`Multiple products for the room at ${face.coord()}`
				);
			}
			if (!Number.isSafeInteger(value) || value < 1) {
				throw new Error(
					`Expected a positive integer product at ${face.coord()}`
				);
			}
			this.#products.set(room, { face, value });
		}
		for (const room of this.#partition.rooms) {
			if (!this.#products.has(room)) {
				throw new Error(`Missing product for the room at ${room[0]}`);
			}
		}
	}

	public static fromText(text: string) {
		return new InshiNoHeyaPuzzle(parsePolyominoBoard(text));
	}

	get cellGivens() {
		return {
			rooms: this.#partition,
			clues: cornerClues(this.#products.values()),
		};
	}

	/**
	 * Requires 1..N once per row and column and the indicated product in
	 * each room. Products neither fix clue cells nor require distinct room values.
	 */
	public override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const values = Array.from(
			{ length: this.grid.faceWidth },
			(_, i) => i + 1
		);
		const model = createCellValueModel(context, solver, this, {
			values,
		});

		const { variables } = model;

		addLatinConstraints(context, solver, this.grid, variables);

		for (const [room, { value: product }] of this.#products.entries()) {
			solver.add(
				context
					.Product(
						...ensureNonEmpty(
							room.map((face) => variables.forceGet(face))
						)
					)
					.eq(product)
			);
		}

		return model;
	}
}
