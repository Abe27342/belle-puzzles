import { registerPuzzle } from '../catalog.js';
import {
	Bool,
	CartesianGridPuzzle,
	connectedConstraints,
	createFaceValueModel,
	createPolyominoRooms,
	parsePolyominoBoard,
	TetronimoShapes,
	type ContextExtended,
	type FaceValueSolution,
	type PolyominoBoardSpec,
	type PolyominoRooms,
	type Solver,
} from '../lib/index.js';

export class LitsPuzzle extends CartesianGridPuzzle<FaceValueSolution<number>> {
	static readonly example = `
AAAAABCCCC
ADAAABBEEE
ADAAAABEFF
ADABBBBEEF
ADDGGGGEFF
HHHHHHGFFF
IIHHHGGFFJ
KIIKKKLFJJ
KKKKKKLFFJ
MMMMKLLLFF
	`.trim();

	static {
		registerPuzzle({
			name: 'LITS',
			instructions:
				'Enter one grid of room labels. Orthogonally adjacent cells with the same label form a room.',
			parser: LitsPuzzle,
		});
	}

	readonly partition: PolyominoRooms;

	private constructor(props: PolyominoBoardSpec) {
		super(props);
		this.partition = createPolyominoRooms(
			this.grid,
			props.polyominoGrid,
			this.output
		);
	}

	static fromText(text: string) {
		return new LitsPuzzle(parsePolyominoBoard(text, { clueGrid: false }));
	}

	override build(context: ContextExtended<string>, solver: Solver<string>) {
		// Omit "O" on purpose as it automatically violates the above 2x2 constraint.
		const tetrominoes = [
			TetronimoShapes.T,
			TetronimoShapes.L,
			TetronimoShapes.skew,
			TetronimoShapes.straight,
		];

		const model = createFaceValueModel(context, solver, this, {
			// "0" is empty, rest correspond to values in tetrominoes above.
			values: Array.from({ length: tetrominoes.length + 1 }, (_, i) => i),
			glyphs: [' ', 'T', 'L', 'S', 'I'],
			scene: {
				tile: (shaded) => ({ kind: shaded ? 'shade' : 'blank' }),
				rooms: this.partition,
			},
		});

		solver.add(
			...connectedConstraints(
				context,
				model.variables,
				(v) => v.gt(0),
				this.partition.rooms[0]
			)
		);

		const { Not, All, And, Implies, SumArray, Exactly, Or } = context;

		// No 2x2 blocks of shaded cells
		for (const v of this.grid.vertices()) {
			const faces = [...v.incidentFaces()];
			if (faces.length === 4) {
				solver.add(
					Not(
						All(
							faces.map((face) =>
								model.variables.forceGet(face).gt(0)
							)
						)
					)
				);
			}
		}

		for (const [i, room] of this.partition.rooms.entries()) {
			solver.add(
				Exactly(
					room.map((face) => model.variables.forceGet(face).gt(0)),
					4
				)
			);
			// TODO: We iterate entire grid for each room, when in reality we could get away with the bounding box
			// of the room to figure out valid placements.
			const roomPolyomino = this.grid.getPolyomino(
				room.map((f) => f.center),
				'doubleGrid'
			);
			const candidateAssignments: Bool<string>[] = [];
			for (const [shapeIndex, shape] of tetrominoes.entries()) {
				const shapeAssignment = shapeIndex + 1;
				for (const placement of this.grid.polyominos(
					shape,
					'doubleGrid'
				)) {
					if (placement.intersect(roomPolyomino).size === 4) {
						candidateAssignments.push(
							And(
								...placement.faces.map((f) =>
									model.variables
										.forceGet(f)
										.eq(shapeAssignment)
								)
							)
						);
					}
				}
			}

			if (candidateAssignments.length === 0) {
				throw new Error(`No valid tetromino placements for room ${i}.`);
			}
			solver.add(Or(...candidateAssignments));
		}

		for (const face of this.grid.faces()) {
			for (const neighbor of face.neighbors()) {
				if (!this.partition.sameRoom(face, neighbor)) {
					const faceAssignment = model.variables.forceGet(face);
					const neighborAssignment =
						model.variables.forceGet(neighbor);
					solver.add(
						Implies(
							faceAssignment.gt(0),
							neighborAssignment.neq(faceAssignment)
						)
					);
				}
			}
		}

		return model;
	}
}
