import { registerPuzzle } from '../catalog.js';
import {
	constant,
	createBooleanEdgeModel,
	DiagramPuzzle,
	givenAt,
	outputFactories,
	parseFaceClues,
	parseNumber,
	type Bool,
	type ContextExtended,
	type EdgeIndicatorSolution,
	type ParsedFaceClues,
	type Solver,
} from '../lib/index.js';
import { readInventory } from '../lib/parsing/inventory.js';
import { createRegionSceneRenderer } from '../lib/scene/region-scene.js';

function pair(a: number, b: number) {
	return `${Math.min(a, b)}-${Math.max(a, b)}`;
}

export class DominosaPuzzle extends DiagramPuzzle<EdgeIndicatorSolution> {
	static readonly example = `
03330
20112
00221
13123
`.trim();

	static {
		registerPuzzle({
			name: 'Dominosa',
			instructions:
				'Enter a number in every cell. Use every unordered pair from 0 through the largest number once, or list the pieces first, e.g. Dominoes: 0-0 0-1 1-1.',
			parser: DominosaPuzzle,
		});
	}

	private constructor(
		private readonly clues: ParsedFaceClues<number>,
		private readonly pieces: string[]
	) {
		super(clues.board, outputFactories.vertexOnlyGrid);
		for (const [face, value] of clues.givens) {
			this.output.faces.set(face, constant(value));
		}
	}

	static fromText(text: string) {
		const { grid, pieces: inventory } = readInventory(text, 'dominoes', []);
		const clues = parseFaceClues(grid, ([value], coord) =>
			parseNumber(value, coord)
		);
		const { faceWidth, faceHeight } = clues.board.graph;
		if (clues.givens.size !== faceWidth * faceHeight) {
			throw new Error('Expected a number in every cell.');
		}
		if (inventory.length) {
			return new DominosaPuzzle(
				clues,
				inventory.map(({ text: token, error }) => {
					if (!/^\d+-\d+$/.test(token)) {
						throw error(`Invalid domino: ${token}`);
					}
					const [a, b] = token.split('-').map(Number);
					return pair(a, b);
				})
			);
		}
		const max = Math.max(...clues.givens.values());
		if ((max + 1) * (max + 2) !== clues.givens.size) {
			throw new Error('Grid size does not match the double set.');
		}
		const pieces: string[] = [];
		for (let b = 0; b <= max; b++) {
			for (let a = 0; a <= b; a++) {
				pieces.push(pair(a, b));
			}
		}
		return new DominosaPuzzle(clues, pieces);
	}

	get sceneRenderer() {
		return createRegionSceneRenderer(
			this.grid,
			Array.from(this.clues.givens, ([face, value]) =>
				givenAt(face.center, { kind: 'number', value })
			)
		);
	}

	override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const model = createBooleanEdgeModel(context, this);
		const inventory = new Map<
			string,
			{ count: number; joins: Bool<string>[] }
		>();
		for (const key of this.pieces) {
			const entry = inventory.get(key) ?? { count: 0, joins: [] };
			entry.count++;
			inventory.set(key, entry);
		}
		for (const [edge, border] of model.variables) {
			const [a, b] = edge.incidentFaces();
			const entry =
				a &&
				b &&
				inventory.get(
					pair(this.clues.givens.get(a)!, this.clues.givens.get(b)!)
				);
			if (entry) {
				entry.joins.push(border.not());
			} else {
				solver.add(border);
			}
		}
		for (const face of this.grid.faces()) {
			solver.add(
				context.Exactly(
					Array.from(face.incidentEdges(), (edge) =>
						model.variables.forceGet(edge).not()
					),
					1
				)
			);
		}
		for (const { count, joins } of inventory.values()) {
			solver.add(context.Exactly(joins, count));
		}
		return model;
	}
}
