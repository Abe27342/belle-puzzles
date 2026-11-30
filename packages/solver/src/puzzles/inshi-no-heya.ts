import { registerPuzzle } from '../catalog.js';
import { givenAt } from '../lib/scene/region-scene.js';
import {
	CartesianGridPuzzle,
	createFaceValueModel,
	createPolyominoRooms,
	ensureNonEmpty,
	parsePolyominoBoard,
	type ContextExtended,
	type FaceValueSolution,
	type GridFace,
	type PolyominoBoardSpec,
	type PolyominoRooms,
	type Solver,
} from '../lib/index.js';

export type InshiNoHeyaPuzzleProps = PolyominoBoardSpec;

export class InshiNoHeyaPuzzle extends CartesianGridPuzzle<
	FaceValueSolution<number>
> {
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
		super(props);
		if (props.faceWidth !== props.faceHeight) {
			throw new Error('Expected a square Inshi no Heya grid');
		}
		this.#partition = createPolyominoRooms(
			this.grid,
			props.polyominoGrid,
			this.output
		);
		for (const { coord, value } of props.givens) {
			const face = this.grid.getFace(coord);
			const room = this.#partition.roomOf(face);
			if (this.#products.has(room)) {
				throw new Error(`Multiple products for the room at ${coord}`);
			}
			if (!Number.isSafeInteger(value) || value < 1) {
				throw new Error(
					`Expected a positive integer product at ${coord}`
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

	public override build(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const values = Array.from(
			{ length: this.grid.faceWidth },
			(_, i) => i + 1
		);
		const model = createFaceValueModel(context, solver, this, {
			values,
			scene: {
				rooms: this.#partition,
				clues: Array.from(this.#products.values(), ({ face, value }) =>
					givenAt(face.center, { kind: 'corner-number', value })
				),
			},
		});

		const { variables } = model;

		for (let i = 0; i < this.grid.faceHeight; i++) {
			solver.add(
				context.Distinct(
					...values.map((_, j) =>
						variables.forceGet(this.grid.getFace([i, j]))
					)
				),
				context.Distinct(
					...values.map((_, j) =>
						variables.forceGet(this.grid.getFace([j, i]))
					)
				)
			);
		}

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
