import {
	createValueSceneRenderer,
	givenAt,
	numericTile,
	parseNumber,
	parseTextGrids,
	Point,
	rectangularBoard,
	type Arith,
	type ContextExtended,
	type GridFace,
	type SceneMark,
	type Solver,
	type ValueSceneOptions,
} from '../index.js';
import { LatinPuzzle } from './latin-model.js';

export function parseFourSides(text: string, letters = false) {
	const tokens = new Map<Point, string>();
	const { width, height } = parseTextGrids(
		text,
		([token], coord) => tokens.set(coord, token),
		{ gridCount: 1 }
	);
	const size = width - 2;
	if (size < 1 || width !== height) {
		throw new Error('Expected a square grid with a one-cell clue frame');
	}
	const board = rectangularBoard({ faceWidth: size, faceHeight: size });
	const rows = [...board.graph.faceRows()];
	const columns = [...board.graph.faceColumns()];
	const givens = new Map<GridFace, number>();
	const clues: { line: readonly GridFace[]; value: number }[] = [];
	const marks: SceneMark[] = [];
	let alphabet = letters ? 'ABC' : '';
	for (const [coord, token] of tokens) {
		const x = coord.x - 1;
		const y = coord.y - 1;
		const horizontal = x === -1 || x === size;
		const vertical = y === -1 || y === size;
		if (horizontal && vertical) {
			if (
				letters &&
				x === -1 &&
				y === -1 &&
				/^[A-Z]+$/.test(token) &&
				new Set(token).size === token.length
			) {
				alphabet = token;
				continue;
			}
			throw new Error(`Invalid corner at ${coord}`);
		}
		const value = letters
			? token.length === 1
				? alphabet.indexOf(token) + 1
				: 0
			: parseNumber(token, coord);
		if (!value || value > size) {
			throw new Error(`Invalid clue at ${coord}: ${token}`);
		}
		if (!horizontal && !vertical) {
			givens.set(board.graph.getFace([x, y]), value);
			continue;
		}
		const line = horizontal ? rows[y] : columns[x];
		clues.push({
			line: x === size || y === size ? [...line].reverse() : line,
			value,
		});
		marks.push(
			givenAt(
				new Point(2 * x + 1, 2 * y + 1),
				letters ? { kind: 'label', value: token } : numericTile(value)
			)
		);
	}
	return { board, givens, clues, marks, alphabet, size };
}

export abstract class FourSidedPuzzle extends LatinPuzzle {
	protected constructor(
		private readonly frame: ReturnType<typeof parseFourSides>
	) {
		super(frame.board, frame.givens, frame.alphabet.length || frame.size);
	}

	override get cellGivens(): ValueSceneOptions<'square'> {
		const { marks, alphabet } = this.frame;
		if (!alphabet) {
			return { marks, givens: this.givens };
		}
		const letter = (value: number) => ({
			kind: 'label' as const,
			value: alphabet[value - 1],
		});
		return {
			marks,
			givens: new Map(
				Array.from(this.givens, ([face, value]) => [
					face,
					[letter(value)],
				])
			),
			tile: (value) => (value ? letter(value) : { kind: 'blank' }),
		};
	}

	private renderer() {
		const render = createValueSceneRenderer(this.board, this.cellGivens);
		const { size } = this.frame;
		const cells: { x: number; y: number }[] = [];
		const borders: SceneMark[] = [];
		for (let y = -1; y <= size; y++) {
			for (let x = -1; x <= size; x++) {
				cells.push({ x, y });
			}
		}
		for (let i = 0; i < size; i++) {
			for (const edge of [-1, 2 * size - 1]) {
				borders.push(
					{
						kind: 'border',
						layer: 'given',
						side: 'bottom',
						x: 2 * i + 1,
						y: edge,
					},
					{
						kind: 'border',
						layer: 'given',
						side: 'right',
						x: edge,
						y: 2 * i + 1,
					}
				);
			}
		}
		return (solution?: ReadonlyMap<GridFace, number>) => {
			const scene = render(solution);
			return { ...scene, cells, marks: [...borders, ...scene.marks] };
		};
	}

	override preview() {
		return this.renderer()();
	}

	protected abstract constrainLine(
		context: ContextExtended<string>,
		cells: Arith<string>[],
		value: number
	): void;

	override buildModel(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const model = super.buildModel(context, solver);
		for (const { line, value } of this.frame.clues) {
			this.constrainLine(
				context,
				line.map((face) => model.variables.forceGet(face)),
				value
			);
		}
		return { ...model, renderScene: this.renderer() };
	}
}
