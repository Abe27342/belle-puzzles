import { registerPuzzle } from '../catalog.js';
import { createCellPathSceneRenderer } from '../lib/scene/path-scene.js';
import {
	DiagramPuzzle,
	outputFactories,
	constant,
	createCellPathConstraintUtils,
	createCellPathModel,
	parsePearlColor,
	parseFaceClues,
	type ParsedFaceClues,
	type CellPathModel,
	type CellPathSolution,
	type Solver,
	ContextExtended,
} from '../lib/index.js';

export type MasyuPuzzleProps = ParsedFaceClues<'black' | 'white'>;

export class MasyuPuzzle extends DiagramPuzzle<CellPathSolution> {
	static readonly example = `
B.W...
..W..W
....B.
.B....
......
....B.
`.trim();

	static {
		registerPuzzle({
			name: 'Masyu',
			instructions:
				'Enter B for black pearls, W for white pearls and ~ for missing cells.',
			parser: MasyuPuzzle,
		});
	}

	readonly #pearls: MasyuPuzzleProps['givens'];

	constructor({ board, givens }: MasyuPuzzleProps) {
		super(board, outputFactories.cellPathGrid);
		this.#pearls = givens;
		for (const [face, color] of givens) {
			this.output.faces.set(
				face,
				constant(color, (c) => (c === 'black' ? 'B' : 'W'))
			);
		}
	}

	public static fromText(text: string) {
		return new MasyuPuzzle(
			parseFaceClues(
				text,
				([char], coord) => parsePearlColor(char, coord),
				{ allowHoles: true }
			)
		);
	}

	get sceneRenderer() {
		return createCellPathSceneRenderer(
			this.grid,
			Array.from(this.#pearls, ([face, color]) => [
				face,
				{ kind: 'circle', fill: color },
			])
		);
	}

	public override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	): CellPathModel {
		const model = createCellPathModel(context, solver, this, [0, 1]);
		const { masyu } = createCellPathConstraintUtils(context, model);
		for (const [face, color] of this.#pearls) {
			solver.add(
				color === 'black'
					? masyu.blackPearl(face)
					: masyu.whitePearl(face)
			);
		}

		const [first] = this.#pearls.keys();
		solver.add(
			model.constraints.isConnectedLoop(
				model.variables,
				first ? model.dual.getVertex(first).incidentEdges() : undefined
			)
		);
		return model;
	}
}
