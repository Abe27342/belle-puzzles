import { registerPuzzle } from '../catalog.js';
import { givenAt } from '../lib/scene/region-scene.js';
import {
	CartesianGridPuzzle,
	connectedConstraints,
	createFaceValueModel,
	createPolyominoRooms,
	Direction,
	parsePolyominoBoard,
	sightLine,
	type ContextExtended,
	type FaceValueSolution,
	type GridFace,
	type PolyominoBoardSpec,
	type PolyominoRooms,
	type Solver,
} from '../lib/index.js';

export type HeyawakePuzzleProps = PolyominoBoardSpec;

enum Shade {
	White,
	Black,
}

export class HeyawakePuzzle extends CartesianGridPuzzle<
	FaceValueSolution<Shade>
> {
	// https://en.wikipedia.org/wiki/Heyawake
	static readonly example = `
AABBC
AACCD
BDCCD
BDCCD
BDCCD

1....
..4..
2....
.....
.....
`.trim();

	static {
		registerPuzzle({
			name: 'Heyawake',
			instructions:
				'Enter two equally sized grids separated by a blank line: room labels first, then at most one shaded-cell count per room. Use dots for empty clues.',
			parser: HeyawakePuzzle,
		});
	}

	readonly #partition: PolyominoRooms;
	readonly #roomClues = new Map<
		readonly GridFace[],
		{ face: GridFace; value: number }
	>();

	constructor(props: HeyawakePuzzleProps) {
		super(props);
		this.#partition = createPolyominoRooms(
			this.grid,
			props.polyominoGrid,
			this.output
		);
		for (const { coord, value } of props.givens) {
			const face = this.grid.getFace(coord);
			const room = this.#partition.roomOf(face);
			if (this.#roomClues.has(room)) {
				throw new Error(`Multiple clues for the room at ${coord}`);
			}
			this.#roomClues.set(room, { face, value });
		}
	}

	public static fromText(text: string) {
		return new HeyawakePuzzle(parsePolyominoBoard(text));
	}

	public override build(
		context: ContextExtended<string>,
		solver: Solver<string>
	) {
		const model = createFaceValueModel(context, solver, this, {
			values: [Shade.White, Shade.Black],
			glyphs: { [Shade.White]: '.', [Shade.Black]: '#' },
			scene: {
				tile: (shade) => ({
					kind: shade === Shade.Black ? 'shade' : 'blank',
				}),
				rooms: this.#partition,
				clues: Array.from(this.#roomClues.values(), ({ face, value }) =>
					givenAt(face.center, { kind: 'corner-number', value })
				),
			},
		});

		const faceIndicators = model.variables;
		for (const face of this.grid.faces()) {
			solver.add(
				context.Implies(
					faceIndicators.forceGet(face).eq(Shade.Black),
					context.All(
						Array.from(face.neighbors(), (neighbor) =>
							faceIndicators.forceGet(neighbor).eq(Shade.White)
						)
					)
				)
			);
		}

		const minimalEnabled =
			Array.from(this.#roomClues).find(
				([room, { value }]) => room.length > value
			)?.[0] ?? this.grid.faces();
		solver.add(
			...connectedConstraints(
				context,
				faceIndicators,
				minimalEnabled,
				(v) => v.eq(Shade.White)
			)
		);

		for (const [room, { value }] of this.#roomClues) {
			solver.add(
				context.Exactly(
					Array.from(room, (face) =>
						faceIndicators.forceGet(face).eq(Shade.Black)
					),
					value
				)
			);
		}

		for (const face of this.grid.faces()) {
			for (const direction of Direction.cardinals) {
				let totalRegionCount = 1;
				const allFaces: GridFace[] = [];
				for (const f of sightLine(face, direction)) {
					allFaces.push(f);
					if (
						allFaces.length > 1 &&
						!this.#partition.sameRoom(
							allFaces.at(-1)!,
							allFaces.at(-2)!
						)
					) {
						totalRegionCount++;
					}
					if (totalRegionCount > 2) {
						break;
					}
				}

				if (totalRegionCount > 2) {
					solver.add(
						context.Implies(
							faceIndicators.forceGet(face).eq(Shade.White),
							context.Some(
								allFaces.map((f) =>
									faceIndicators.forceGet(f).eq(Shade.Black)
								)
							)
						)
					);
				}
			}
		}

		return model;
	}
}
