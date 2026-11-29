import { registerPuzzle } from '../catalog.js';
import {
	CartesianGridPuzzle,
	constant,
	connectedLoopConstraints,
	createEdgeIndicatorModel,
	parseNumber,
	parseTextGrids,
	Point,
	type FaceGridSizeProps,
	type EdgeIndicatorModel,
	type EdgeIndicatorSolution,
	type GridFace,
	type SceneMark,
	type Solver,
	type TextGridVisitor,
	ContextExtended,
} from '../lib/index.js';

export interface SlitherlinkPuzzleProps extends FaceGridSizeProps {
	givens: ConstructionGivens[];
}

interface Given {
	face: GridFace;
	/**
	 * Number of enabled edges bordering this face.
	 */
	count: number;
}

/**
 * @remarks
 * Used only prior to constructing a {@link SlitherlinkPuzzle}.
 *
 * {@link Given} is more convenient to work with once the grid has been constructed.
 */
interface ConstructionGivens {
	coord: Point;
	/**
	 * Number of enabled edges bordering this face.
	 */
	count: number;
}

export class SlitherlinkPuzzle extends CartesianGridPuzzle<EdgeIndicatorSolution> {
	// https://en.wikipedia.org/wiki/Slitherlink
	static readonly example = `
....0.
33..1.
..12..
..20..
.1..11
.2....
`.trim();

	static {
		registerPuzzle({
			name: 'Slitherlink',
			aliases: ['Fences', 'Takegaki'],
			instructions:
				'Enter a rectangular grid of single-digit cell clues (0-4).',
			parser: SlitherlinkPuzzle,
		});
	}

	#givens: Given[];

	constructor(props: SlitherlinkPuzzleProps) {
		super(props);

		this.#givens = props.givens.map((p) => ({
			face: this.grid.getFace(p.coord),
			count: p.count,
		}));
		for (const given of this.#givens) {
			if (!given.face.isInBounds()) {
				throw new Error(`Given at ${given.face} is out of bounds`);
			}
			this.output.faces.set(given.face, constant(given.count));
		}
	}

	public static fromText(text: string) {
		const givens: ConstructionGivens[] = [];
		const visitor: TextGridVisitor = ([char], coord) => {
			const digit = parseNumber(char, coord);
			if (digit > 4) {
				throw new Error(`Slitherlink clue at ${coord} must be 0-4`);
			}
			givens.push({ coord, count: digit });
		};
		const { width, height } = parseTextGrids(text, visitor, {
			gridCount: 1,
		});
		return new SlitherlinkPuzzle({
			faceWidth: width,
			faceHeight: height,
			givens,
		});
	}

	public override build(
		context: ContextExtended<string>,
		solver: Solver<string>
	): EdgeIndicatorModel {
		const model = createEdgeIndicatorModel(context, solver, this);
		model.renderScene = (solution) => {
			const marks: SceneMark[] = [];
			for (const { face, count } of this.#givens) {
				const [x, y] = face.coord();
				marks.push({
					kind: 'number',
					x,
					y,
					layer: 'given',
					value: count,
				});
			}
			for (const [edge, enabled] of solution) {
				if (!enabled) continue;
				// Undirected grid edges list the left or top endpoint first.
				const [x, y] = edge.vertices[0].coord();
				marks.push({
					kind: 'vertex-line',
					x,
					y,
					layer: 'answer',
					direction: edge.isHorizontal ? 'right' : 'down',
				});
			}
			const { faceWidth, faceHeight } = this.grid;
			return { faceWidth, faceHeight, marks };
		};
		const edgeVariables = model.variables;

		for (const { count, face } of this.#givens) {
			const adjacentFaceVariables = Array.from(
				face.incidentEdges(),
				(e) => edgeVariables.forceGet(e)
			);
			solver.add(context.SumArray(adjacentFaceVariables).eq(count));
		}

		// Pick an arbitrary nonzero constraint to use for the minimalEnabledVariables.
		const given = this.#givens.find((g) => g.count > 0);
		solver.add(
			...connectedLoopConstraints(
				context,
				this.grid,
				edgeVariables,
				given?.face.incidentEdges() ?? this.grid.edges()
			)
		);
		return model;
	}
}
