import { registerPuzzle } from '../catalog.js';
import {
	createCellValueModel,
	outputFactories,
	type Bool,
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
		const incoming = new Map<GridFace, Bool<string>[]>();
		for (const tree of this.#trees) {
			const choices = [];
			for (const face of tree.neighbors()) {
				if (this.#trees.has(face)) {
					continue;
				}
				const match = context.Bool.const(`match_${tree}_${face}`);
				choices.push(match);
				const matches = incoming.get(face) ?? [];
				matches.push(match);
				incoming.set(face, matches);
			}
			solver.add(context.Exactly(choices, 1));
		}
		for (const face of this.grid.faces()) {
			solver.add(
				context.Exactly(
					[tent(face).not(), ...(incoming.get(face) ?? [])],
					1
				)
			);
		}
		return {
			...model,
			renderScene: this.createCountSceneRenderer((value) =>
				value ? { kind: 'label', value: '△' } : { kind: 'blank' }
			),
		};
	}
}
