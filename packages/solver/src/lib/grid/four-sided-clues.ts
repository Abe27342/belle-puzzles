import {
	createValueSceneRenderer,
	givenAt,
	numericTile,
	parseNumber,
	Point,
	type Arith,
	type ContextExtended,
	type GridFace,
	type Solver,
	type ValueSceneOptions,
} from '../index.js';
import { renderFramedScene, parseFramedGrid } from './framed-grid.js';
import { LatinPuzzle } from './latin-model.js';

/** Latin givens and line rules (including short-alphabet blanks), plus subclass-defined frame clues only. */
export abstract class FourSidedPuzzle extends LatinPuzzle {
	private readonly clues: { line: readonly GridFace[]; value: number }[] = [];
	private readonly frameGivens: ValueSceneOptions<'square'>;
	override get cellGivens() {
		return this.frameGivens;
	}

	protected constructor(text: string, alphabet?: string) {
		const { board, gutters, getInwardLine } = parseFramedGrid(text);
		const size = alphabet?.length ?? board.graph.faceWidth;
		function decode(token: string, point: Point) {
			const value =
				alphabet === undefined
					? parseNumber(token, point)
					: token.length === 1
					? alphabet.indexOf(token) + 1
					: 0;
			if (value < 1 || value > size) {
				throw new Error(`Invalid clue at ${point}: ${token}`);
			}
			return value;
		}
		const givens = new Map<GridFace, number>();
		for (const [face, [{ value }]] of board.cells) {
			if (value !== '.') {
				givens.set(face, decode(value, face.coord()));
			}
		}
		super(board, givens, size);
		const tile = (value: number) =>
			alphabet === undefined
				? numericTile(value)
				: { kind: 'label' as const, value: alphabet[value - 1] };
		const marks = [];
		for (const [point, token] of gutters) {
			const value = decode(token, point);
			this.clues.push({ line: getInwardLine(point), value });
			marks.push(
				givenAt(
					new Point(2 * point.x + 1, 2 * point.y + 1),
					tile(value)
				)
			);
		}
		this.frameGivens = {
			marks,
			givens: new Map(
				Array.from(givens, ([face, value]) => [face, [tile(value)]])
			),
			tile: (value) => (value ? tile(value) : { kind: 'blank' }),
		};
	}

	private renderFrame(solution?: ReadonlyMap<GridFace, number>) {
		const render = createValueSceneRenderer(this.board, this.cellGivens);
		return renderFramedScene(this.grid, render(solution).marks);
	}

	override preview() {
		return this.renderFrame();
	}

	protected abstract addSightLineConstraints(
		context: ContextExtended<string>,
		cells: Arith<string>[],
		value: number
	): void;

	/**
	 * Adds Latin domains, fixed interior givens and one of each symbol per
	 * row and column, then applies the sight-line rule only to clued sides.
	 * The frame itself imposes no visibility or first-symbol rule.
	 */
	override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const model = super.buildModel(context, solver);
		for (const { line, value } of this.clues) {
			this.addSightLineConstraints(
				context,
				line.map((face) => model.variables.forceGet(face)),
				value
			);
		}
		return {
			...model,
			renderScene: (solution: ReadonlyMap<GridFace, number>) =>
				this.renderFrame(solution),
		};
	}
}
