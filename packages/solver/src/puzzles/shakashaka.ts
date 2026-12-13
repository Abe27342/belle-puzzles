import { registerPuzzle } from '../catalog.js';
import {
	CartesianGridPuzzle,
	constant,
	createVertexValueModel,
	ensureNonEmpty,
	oob,
	outputFactories,
	parseNumber,
	parseTextGrids,
	Point,
	type VertexGridSizeProps,
	type FaceGridSizeProps,
	type FaceValueModel,
	type FaceValueSolution,
	type FaceTile,
	numericTile,
	tileGlyph,
	type GridFace,
	type Context,
	type CreateOutput,
	type GridVertex,
	type Solver,
	type TextGridVisitor,
	type VertexValueModel,
	type VertexValueSolution,
	createFaceValueModel,
	Vector,
	Direction,
	ContextExtended,
} from '../lib/index.js';

export interface ShakashakaPuzzleProps extends FaceGridSizeProps {
	givens: ConstructionGiven[];
}

interface ShakashakaFaceType {
	/**
	 * @returns whether there is a white edge in the provided direction, as interpreted as a ray starting from the center of the face.
	 */
	hasWhiteEdge(direction: Vector): boolean;
	/**
	 * @returns whether there is a black edge in the provided direction, as interpreted as a ray starting from the center of the face.
	 */
	hasBlackEdge(direction: Vector): boolean;

	readonly tile: FaceTile;
}

class WhiteFace implements ShakashakaFaceType {
	public constructor(public readonly name: string) {}
	hasWhiteEdge(direction: Vector): boolean {
		return true;
	}

	hasBlackEdge(direction: Vector): boolean {
		return false;
	}

	public toString() {
		return `white_${this.name}`;
	}
	readonly tile = { kind: 'blank' } as const;
}

class BlackFace implements ShakashakaFaceType {
	public constructor(public readonly name: string) {}
	hasWhiteEdge(direction: Vector): boolean {
		return false;
	}

	hasBlackEdge(direction: Vector): boolean {
		return true;
	}

	public toString() {
		return `black_${this.name}`;
	}

	readonly tile = { kind: 'shade' } as const;
}

class CornerFace implements ShakashakaFaceType {
	public constructor(private readonly direction: Vector) {}
	hasWhiteEdge(direction: Vector): boolean {
		return direction.dot(this.direction) > 0;
	}

	hasBlackEdge(direction: Vector): boolean {
		return direction.dot(this.direction) < 0;
	}

	public toString() {
		return `corner_${tileGlyph(this.tile)}`;
	}

	get tile(): FaceTile {
		if (this.direction.equals(Direction.NE)) {
			return { kind: 'triangle', corner: 'SW' };
		}
		if (this.direction.equals(Direction.NW)) {
			return { kind: 'triangle', corner: 'SE' };
		}
		if (this.direction.equals(Direction.SE)) {
			return { kind: 'triangle', corner: 'NW' };
		}
		if (this.direction.equals(Direction.SW)) {
			return { kind: 'triangle', corner: 'NE' };
		}

		throw new Error(`Unexpected corner face direction: ${this.direction}`);
	}
}

interface Given {
	face: GridFace;
	/**
	 * Value of the Shakashaka cell at this vertex.
	 *
	 * If undefined, the cell is known to be black but no known adjacent numbers.
	 */
	value?: number;
}

/**
 * @remarks
 * Used only prior to constructing a {@link ShakashakaPuzzle}.
 *
 * {@link Given} is more convenient to work with once the grid has been constructed.
 */
interface ConstructionGiven {
	coord: Point;
	value?: number;
}

type ShakashakaModel = FaceValueModel<number>;

type ShakashakaSolution = FaceValueSolution<number>;

export class ShakashakaPuzzle extends CartesianGridPuzzle<ShakashakaSolution> {
	// https://en.wikipedia.org/wiki/Shakashaka
	static readonly example = `
#....
.....
#1.#.
.....
.....
`.trim();

	static {
		registerPuzzle({
			name: 'Shakashaka',
			instructions:
				'Enter a rectangular grid of numeric shakashaka clues, or "#" for black cells without a known number.',
			parser: ShakashakaPuzzle,
		});
	}

	#givens: Given[];

	constructor(props: ShakashakaPuzzleProps) {
		super(props, outputFactories.faceOnlyGrid);

		this.#givens = props.givens.map((p) => ({
			face: this.grid.getFace(p.coord),
			value: p.value,
		}));
		for (const given of this.#givens) {
			if (!given.face.isInBounds()) {
				throw new Error(`Given at ${given.face} is out of bounds`);
			}
		}
	}

	/**
	 * @param text Text representation of the Shakashaka puzzle grid.
	 */
	public static fromText(text: string) {
		const givens: ConstructionGiven[] = [];
		const visitor: TextGridVisitor = ([value], coord) => {
			givens.push({
				coord,
				value: value === '#' ? undefined : parseNumber(value, coord),
			});
		};
		const { width, height } = parseTextGrids(text, visitor, {
			gridCount: 1,
		});

		return new ShakashakaPuzzle({
			faceWidth: width,
			faceHeight: height,
			givens,
		});
	}

	public override build(
		context: ContextExtended<string>,
		solver: Solver<string>
	): ShakashakaModel {
		const { In, SumArray, If, Implies, Or, And, Not } = context;
		// Each cell in the grid is assigned one of these face types.
		// Vertical and diagonal white faces have slightly different constraints, so they are given different assignments.
		const shakashakaCellOptions: ShakashakaFaceType[] = [
			// new WhiteFace('vertical'),
			new WhiteFace('diagonal'),
			new BlackFace('either'),
			new CornerFace(Direction.NW),
			new CornerFace(Direction.NE),
			new CornerFace(Direction.SE),
			new CornerFace(Direction.SW),
		];

		const assignmentsSatisfying = (
			predicate: (cell: ShakashakaFaceType) => boolean
		): number[] => {
			return Array.from(shakashakaCellOptions.entries()).flatMap(
				([index, cell]) => (predicate(cell) ? [index] : [])
			);
		};

		const assignmentSatisfying = (
			predicate: (cell: ShakashakaFaceType) => boolean
		): number => {
			const allValues = assignmentsSatisfying(predicate);
			if (allValues.length > 1) {
				throw new Error('Multiple assignments satisfy the predicate');
			}
			if (allValues.length === 0) {
				throw new Error('No assignment satisfies the predicate');
			}
			return allValues[0];
		};

		const black = assignmentSatisfying((cell) => cell instanceof BlackFace);

		const givens = new Map<GridFace, FaceTile[]>();
		for (const { face, value } of this.#givens) {
			const tiles: FaceTile[] = [{ kind: 'shade' }];
			if (value !== undefined) {
				tiles.push(numericTile(value));
			}
			givens.set(face, tiles);
		}
		const model = createFaceValueModel(context, solver, this, {
			values: shakashakaCellOptions.map((_, i) => i),
			scene: {
				givens,
				tile: (value) => shakashakaCellOptions[value].tile,
			},
		});

		const faceAssignments = model.variables;

		for (const { face, value } of this.#givens) {
			solver.add(faceAssignments.forceGet(face).eq(black));

			if (value !== undefined) {
				const neighbors = [...face.neighbors()];
				const neighborsWithBlackCorner = neighbors.map((neighbor) => {
					const neighborVariable = faceAssignments.forceGet(neighbor);
					const neighborToGiven = face.center.subtract(
						neighbor.center
					);
					return If(
						In(
							neighborVariable,
							assignmentsSatisfying(
								(cell) =>
									cell instanceof CornerFace &&
									cell.hasBlackEdge(neighborToGiven)
							)
						),
						1,
						0
					);
				});

				solver.add(SumArray(neighborsWithBlackCorner).eq(value));
			}
		}

		for (const face of this.grid.faces()) {
			if (!givens.has(face)) {
				solver.add(faceAssignments.forceGet(face).neq(black));
			}
		}

		// Each 45-degree sector at a vertex has the color of the cell edge
		// alongside it. Outside the board every sector is black.
		const whiteSector = (x: number, y: number, edge: Vector) => {
			const face = this.grid.getFace([x, y]);
			return face.isInBounds()
				? In(
						faceAssignments.forceGet(face),
						assignmentsSatisfying((cell) => cell.hasWhiteEdge(edge))
				  )
				: context.off;
		};
		const { N, E, S, W } = Direction;
		for (const vertex of this.grid.vertices()) {
			const [x, y] = vertex.coord('singleGrid');
			// From the given vertex, each sector in compass direction
			// (clockwise, starting at due north)
			const sectors = [
				whiteSector(x, y - 1, W),
				whiteSector(x, y - 1, S),
				whiteSector(x, y, N),
				whiteSector(x, y, W),
				whiteSector(x - 1, y, E),
				whiteSector(x - 1, y, N),
				whiteSector(x - 1, y - 1, S),
				whiteSector(x - 1, y - 1, E),
			];
			const sectorIsWhite = (i: number) => sectors[i % sectors.length];
			for (let i = 0; i < sectors.length; i++) {
				// After black, a white run must end at 90 or 180 degrees.
				// A full 360-degree white interior has no such transition.
				solver.add(
					Implies(
						And(Not(sectorIsWhite(i)), sectorIsWhite(i + 1)),
						And(
							sectorIsWhite(i + 2),
							Or(
								// 90 degrees
								Not(sectorIsWhite(i + 3)),
								And(
									sectorIsWhite(i + 4),
									// 180 degrees
									Not(sectorIsWhite(i + 5))
								)
							)
						)
					)
				);
			}
		}
		return model;
	}
}
