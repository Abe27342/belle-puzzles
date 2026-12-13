import { registerPuzzle } from '../catalog.js';
import {
	CartesianGridPuzzle,
	constant,
	createFaceValueModel,
	givenAt,
	parseDoubledResolutionGrid,
	parseNumber,
	type ContextExtended,
	type FaceValueSolution,
	type GridEdge,
	type Point,
	type SceneMark,
	type Solver,
	type TextGridVisitor,
} from '../lib/index.js';

type EdgeClue = number | '<' | '>' | '^' | 'v';

export class MainarizumuPuzzle extends CartesianGridPuzzle<
	FaceValueSolution<number>
> {
	static readonly example = `
.-.-.-.-.-.
|#>#|#>#|#|
.-.v.-.-.-.
|#|#|#|#|#|
.v.-.v.-.-.
|#>#|#|#3#|
.-.-.-.-.-.
|#|#|#>#|#|
.-.-.-.-.-.
|#|#<#|#|#|
.-.-.-.-.-.
`.trim();

	static {
		registerPuzzle({
			name: 'Mainarizumu',
			gridFormat: 'double-resolution',
			instructions:
				'Enter a square grid with clues on internal edges only. Use a positive number for an absolute difference, or <, >, ^, v pointing toward the smaller cell.',
			parser: MainarizumuPuzzle,
		});
	}

	readonly clues = new Map<GridEdge, EdgeClue>();

	private constructor(size: number, tokens: Map<Point, string>) {
		super({ faceWidth: size, faceHeight: size });
		for (const [coord, token] of tokens) {
			const edge = this.grid.getFromCenter(coord);
			if (edge.type !== 'edge' || edge.isOnBoundary()) {
				throw new Error(
					`Mainarizumu clue at ${coord} must be on an internal edge`
				);
			}
			let clue: EdgeClue;
			if (
				token === '<' ||
				token === '>' ||
				token === '^' ||
				token === 'v'
			) {
				if (edge.isHorizontal !== (token === '^' || token === 'v')) {
					throw new Error(
						`Mainarizumu inequality at ${coord} must point toward an adjacent cell`
					);
				}
				clue = token;
			} else {
				clue = parseNumber(token, coord);
				if (clue === 0 || clue >= size) {
					throw new Error(
						`Mainarizumu difference at ${coord} must be between 1 and ${
							size - 1
						}`
					);
				}
			}
			this.clues.set(edge, clue);
			this.output.edges.set(edge, constant(clue));
		}
	}

	static fromText(text: string) {
		const tokens = new Map<Point, string>();
		const reject: TextGridVisitor = (_, coord) => {
			throw new Error(
				`Mainarizumu clue at ${coord} must be on an internal edge`
			);
		};
		const { width, height } = parseDoubledResolutionGrid(text, {
			faces: reject,
			vertices: reject,
			edges: ([token], coord) => tokens.set(coord, token),
		});
		if (!width || width !== height) {
			throw new Error('Mainarizumu requires a nonempty square grid');
		}
		return new MainarizumuPuzzle(width, tokens);
	}

	override build(context: ContextExtended<string>, solver: Solver<string>) {
		const clues: SceneMark[] = [];
		for (const [edge, clue] of this.clues) {
			clues.push(
				givenAt(
					edge.center,
					typeof clue === 'number'
						? { kind: 'circle', fill: 'white', value: clue }
						: { kind: 'label', value: clue }
				)
			);
		}
		const model = createFaceValueModel(context, solver, this, {
			values: Array.from(
				{ length: this.grid.faceWidth },
				(_, i) => i + 1
			),
			scene: { clues },
		});

		const { Distinct, And, Or, Implies } = context;

		for (const [edge, clue] of this.clues.entries()) {
			const faces = [...edge.incidentFaces()].sort((a, b) =>
				a.center.compare(b.center)
			);
			const [f1, f2] = faces;
			const [var1, var2] = faces.map((f) => model.variables.forceGet(f));

			if (typeof clue === 'number') {
				solver.add(
					Or(var1.sub(var2).eq(clue), var2.sub(var1).eq(clue))
				);
			} else if (clue === '<' || clue === '^') {
				solver.add(var1.lt(var2));
			} else {
				solver.add(var1.gt(var2));
			}
		}

		for (let y = 0; y < this.grid.faceHeight; y++) {
			solver.add(
				Distinct(
					...Array.from({ length: this.grid.faceWidth }, (_, x) =>
						model.variables.forceGet(this.grid.getFace([x, y]))
					)
				)
			);
		}

		for (let x = 0; x < this.grid.faceWidth; x++) {
			solver.add(
				Distinct(
					...Array.from({ length: this.grid.faceHeight }, (_, y) =>
						model.variables.forceGet(this.grid.getFace([x, y]))
					)
				)
			);
		}

		return model;
	}
}
