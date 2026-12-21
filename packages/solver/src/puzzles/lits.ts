import { registerPuzzle } from '../catalog.js';
import {
	Bool,
	CartesianGridPuzzle,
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
			{ shape: TetronimoShapes.T, glyph: 'T', color: '#b58ac5' },
			{ shape: TetronimoShapes.L, glyph: 'L', color: '#e69f50' },
			{ shape: TetronimoShapes.skew, glyph: 'S', color: '#63ad91' },
			{ shape: TetronimoShapes.straight, glyph: 'I', color: '#6aaed6' },
		];
		const shapes = tetrominoes.map(({ shape }) =>
			this.grid.getPolyomino(shape, 'doubleGrid')
		);

		const model = createFaceValueModel(context, solver, this, {
			// "0" is empty, rest correspond to values in tetrominoes above.
			values: Array.from({ length: tetrominoes.length + 1 }, (_, i) => i),
			glyphs: [' ', ...tetrominoes.map(({ glyph }) => glyph)],
			scene: {
				tile: (value) =>
					value === 0
						? { kind: 'blank' }
						: {
								kind: 'shade',
								color: tetrominoes[value - 1].color,
						  },
				rooms: this.partition,
			},
		});

		solver.add(
			context
				.graphConstraints(this.grid)
				.isConnected(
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
			const roomPolyomino = this.grid.getPolyomino(
				room.map((f) => f.center),
				'doubleGrid'
			);
			const candidateAssignments: Bool<string>[] = [];
			for (const [shapeIndex, shape] of shapes.entries()) {
				const shapeAssignment = shapeIndex + 1;
				for (const placement of roomPolyomino.placementsForShape(
					shape
				)) {
					candidateAssignments.push(
						And(
							...placement.faces.map((f) =>
								model.variables.forceGet(f).eq(shapeAssignment)
							)
						)
					);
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
