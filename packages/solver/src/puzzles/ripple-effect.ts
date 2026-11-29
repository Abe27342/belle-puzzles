import { registerPuzzle } from '../catalog.js';
import {
	createFaceValueModel,
	FaceValueModel,
	FaceValueSolution,
} from '../lib/face-value-model.js';
import {
	CartesianGridPuzzle,
	createPolyominoRooms,
	parsePolyominoBoard,
	numericTile,
	type PolyominoBoardSpec,
	type PolyominoRooms,
	type Solver,
	ContextExtended,
	GridFace,
	Direction,
} from '../lib/index.js';

export type RippleEffectPuzzleProps = PolyominoBoardSpec;

interface Given {
	face: GridFace;
	value: number;
}

export class RippleEffectPuzzle extends CartesianGridPuzzle<
	FaceValueSolution<number>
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

	#givens: Given[];

	#partition: PolyominoRooms;

	constructor(props: RippleEffectPuzzleProps) {
		super(props);

		this.#givens = props.givens.map((p) => ({
			face: this.grid.getFace(p.coord),
			value: p.value,
		}));

		this.#partition = createPolyominoRooms(
			this.grid,
			props.polyominoGrid,
			this.output
		);
	}

	public static fromText(text: string) {
		return new RippleEffectPuzzle(parsePolyominoBoard(text));
	}

	public override build(
		context: ContextExtended<string>,
		solver: Solver<string>
	): FaceValueModel<number> {
		const { Distinct, Implies, None } = context;
		// Number assigned to each face in the grid.
		const model = createFaceValueModel(context, solver, this, {
			scene: {
				rooms: this.#partition,
				givens: new Map(
					this.#givens.map(({ face, value }) => [
						face,
						[numericTile(value)],
					])
				),
			},
			values: Array.from(
				{ length: this.grid.faceWidth * this.grid.faceHeight },
				(_, i) => i + 1
			),
		});

		const { variables } = model;

		// Numbers assigned must agree with the givens.
		for (const given of this.#givens) {
			solver.add(variables.forceGet(given.face).eq(given.value));
		}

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
