import { registerPuzzle } from '../catalog.js';
import {
	createCellValueModel,
	setFixedFaceValue,
	type CellValueModel,
	type CellValueSolution,
	CartesianGridPuzzle,
	bindRoomBorders,
	createPolyominoRooms,
	parsePolyominoBoard,
	type PolyominoBoardSpec,
	type PolyominoRooms,
	type Solver,
	ContextExtended,
	GridFace,
	Direction,
} from '../lib/index.js';

export type RippleEffectPuzzleProps = PolyominoBoardSpec;

export class RippleEffectPuzzle extends CartesianGridPuzzle<
	CellValueSolution<number>
> {
	// https://en.wikipedia.org/wiki/Ripple_Effect_(puzzle)
	static readonly example = `
AABBAAAAA
ACDBBCBBA
ACCCBCBBB
BBBCAAABA
ACDDAABCC
DCDDBBBCC
DDCCAACCA
BBBBAABAA
AAAABBBAA

........2
.........
.........
.........
....5....
.........
.........
.........
4........
`.trim();

	static {
		registerPuzzle({
			name: 'Ripple Effect',
			instructions:
				'Enter two equally sized grids separated by a blank line. The first grid should have arbitrary characters distinguishing polyomino tiles. The second grid should have any known values for tiles.',
			parser: RippleEffectPuzzle,
		});
	}

	readonly #givens = new Map<GridFace, number>();

	#partition: PolyominoRooms;

	constructor(props: RippleEffectPuzzleProps) {
		super(props);

		for (const { coord, value } of props.givens) {
			setFixedFaceValue(this.#givens, this.grid.getFace(coord), value);
		}

		this.#partition = createPolyominoRooms(this.grid, props.polyominoGrid);
		bindRoomBorders(this.grid, this.#partition, this.output);
	}

	public static fromText(text: string) {
		return new RippleEffectPuzzle(parsePolyominoBoard(text));
	}

	public override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	): CellValueModel<number> {
		const { Distinct, Implies, None } = context;
		// Number assigned to each face in the grid.
		const model = createCellValueModel(context, solver, this, {
			fixedValues: this.#givens.entries(),
			scene: { rooms: this.#partition },
			values: Array.from(
				{ length: this.grid.faceWidth * this.grid.faceHeight },
				(_, i) => i + 1
			),
		});

		const { variables } = model;

		// Each tile must have unique numbers within its polyomino.
		for (const faces of this.#partition.rooms) {
			solver.add(
				Distinct(...faces.map((face) => variables.forceGet(face)))
			);

			for (const face of faces) {
				const faceVar = variables.forceGet(face);
				solver.add(faceVar.le(faces.length));

				// Grid cells assigned the same number cannot be near each other.
				for (
					let assignment = 1;
					assignment <= faces.length;
					assignment++
				) {
					solver.add(
						Implies(
							faceVar.eq(assignment),
							None(
								Array.from(
									nearestStraightLineNeighbors(
										face,
										assignment
									),
									(v) => variables.forceGet(v).eq(assignment)
								)
							)
						)
					);
				}
			}
		}

		return model;
	}
}

/**
 * @returns an iterable of all neighbors that are at most `steps` away from the given vertex.
 */
function* nearestStraightLineNeighbors(
	face: GridFace,
	steps: number
): Iterable<GridFace> {
	for (const direction of Direction.cardinals) {
		let currentFace = face;
		for (let step = 0; step < steps; step++) {
			const nextFace = currentFace.translate(direction);
			if (!nextFace.isInBounds()) {
				break;
			}
			yield nextFace;
			currentFace = nextFace;
		}
	}
}
