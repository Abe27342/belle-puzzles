import { registerPuzzle } from '../catalog.js';
import {
	createCellValueModel,
	outputFactories,
	type CellGivens,
	type ContextExtended,
	type GridFace,
	type Solver,
} from '../lib/index.js';
import { addNonTouchingConstraints } from '../lib/grid/non-touching.js';
import {
	OutsideCountPuzzle,
	outsideCountInstructions,
	parseOutsideCounts,
} from '../lib/grid/outside-counts.js';

export class TentsAndTreesPuzzle extends OutsideCountPuzzle {
	static readonly example = `
  20201
 +-----+
2|.T...|
0|T.T..|
3|.T.T.|
 +-----+
`.trim();

	static {
		registerPuzzle({
			name: 'Tents and Trees',
			aliases: ['Tents'],
			instructions: `Enter T for a tree and . for an empty cell. ${outsideCountInstructions}`,
			parser: TentsAndTreesPuzzle,
		});
	}

	readonly cellGivens: CellGivens;
	readonly #trees = new Set<GridFace>();

	constructor(input: ReturnType<typeof parseOutsideCounts>) {
		super(input, outputFactories.faceOnlyGrid);
		for (const [face, [{ value }]] of input.board.cells) {
			if (value === 'T' || value === 't') {
				this.#trees.add(face);
			} else if (value !== '.') {
				throw new Error(
					`Invalid tree mark at ${face.coord()}: ${value}`
				);
			}
		}
		this.cellGivens = {
			givens: new Map(
				Array.from(this.#trees, (face) => [
					face,
					[{ kind: 'label', value: 'T' }],
				])
			),
		};
	}

	static fromText(text: string) {
		return new TentsAndTreesPuzzle(parseOutsideCounts(text));
	}

	override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const model = createCellValueModel(context, solver, this, {
			values: [0, 1],
			glyphs: (face) => ({
				0: this.#trees.has(face) ? 'T' : '.',
				1: '△',
			}),
		});
		const tent = (face: GridFace) => model.variables.forceGet(face).eq(1);
		this.addCountLineConstraints(context, solver, tent);
		addNonTouchingConstraints(solver, this.grid.faces(), tent);

		// Pairings are witnesses only: the cell model's keyAssignments stay unchanged.
		const candidates = [...this.grid.edges()].filter((edge) => {
			const [a, b] = edge.incidentFaces();
			return a && b && this.#trees.has(a) !== this.#trees.has(b);
		});
		const matches = context.bools(candidates, { name: 'match' });
		for (const face of this.grid.faces()) {
			const incident = Array.from(face.incidentEdges(), (edge) =>
				matches.get(edge)
			).filter((match) => match !== undefined);
			if (this.#trees.has(face)) {
				solver.add(tent(face).not(), context.Exactly(incident, 1));
			} else {
				solver.add(context.Exactly([tent(face).not(), ...incident], 1));
			}
		}
		return {
			...model,
			renderScene: this.createCountSceneRenderer((value) =>
				value ? { kind: 'label', value: '△' } : { kind: 'blank' }
			),
		};
	}
}
