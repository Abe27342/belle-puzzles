import { registerPuzzle } from '../catalog.js';
import {
	CartesianGridPuzzle,
	createFaceValueModel,
	createPolyominoRooms,
	parsePolyominoBoard,
	type ContextExtended,
	type FaceValueSolution,
	type PolyominoBoardSpec,
	type PolyominoRooms,
	type Solver,
} from '../lib/index.js';

export class LitsPuzzle extends CartesianGridPuzzle<FaceValueSolution<0 | 1>> {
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
		return createFaceValueModel(context, solver, this, {
			values: [0, 1],
			glyphs: { 0: ' ', 1: '#' },
			scene: {
				tile: (shaded) => ({ kind: shaded ? 'shade' : 'blank' }),
				rooms: this.partition,
			},
		});
	}
}
