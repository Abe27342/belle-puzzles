import { expect, it } from 'vitest';
import {
	BagPuzzle,
	CavePuzzle,
	FillominoPuzzle,
	HeyawakePuzzle,
	HitoriPuzzle,
	InshiNoHeyaPuzzle,
	NurikabePuzzle,
	parseGrid,
	RippleEffectPuzzle,
	ShikakuPuzzle,
	SpiralGalaxiesPuzzle,
	TatamibariPuzzle,
} from '../index.js';
import { solve } from '../runtime/index.js';

async function scene(puzzle: Parameters<typeof solve>[0]) {
	const result = await solve(puzzle);
	if (result.status !== 'sat' || result.scene?.type !== 'square') {
		throw new Error('Expected a Cartesian diagram');
	}
	return result.scene;
}

it('shares Cave clues with Bag but draws a loop for the Bag answer', async () => {
	const bag = BagPuzzle.fromText('.1.');
	const preview = bag.preview();
	expect(preview).toEqual(CavePuzzle.preview('.1.'));
	expect(preview.marks).toEqual([
		{ kind: 'number', x: 3, y: 1, value: 1, layer: 'given' },
	]);
	const solved = await scene(bag);
	expect(solved.marks.filter((mark) => mark.layer === 'given')).toEqual(
		preview.marks
	);
	expect(
		solved.marks.filter((mark) => mark.kind === 'vertex-line')
	).toHaveLength(4);
});

it('shades only exterior cave cells, including outside a loop touching the frame', async () => {
	expect((await scene(CavePuzzle.fromText('.1.'))).marks).toEqual([
		{ kind: 'number', x: 3, y: 1, value: 1, layer: 'given' },
		{ kind: 'shade', x: 1, y: 1, layer: 'answer' },
		{ kind: 'shade', x: 5, y: 1, layer: 'answer' },
	]);
});

it('renders Fillomino face values separated only at value changes', async () => {
	const { cells, marks } = await scene(
		FillominoPuzzle.registration.inputs[0].parser.fromText('1.2')
	);
	expect(cells).toEqual([
		{ x: 0, y: 0 },
		{ x: 1, y: 0 },
		{ x: 2, y: 0 },
	]);
	expect(marks.filter((m) => m.kind === 'border')).toEqual([
		{ kind: 'border', side: 'right', x: 1, y: 1, layer: 'answer' },
	]);
	expect(marks).toContainEqual({
		kind: 'number',
		x: 3,
		y: 1,
		value: 2,
		layer: 'answer',
	});
});

it('draws Nurikabe sea without leaking internal island IDs', async () => {
	const { cells, marks } = await scene(
		NurikabePuzzle.fromGrid(parseGrid('2..', 'square'))
	);
	expect(cells).toEqual([
		{ x: 0, y: 0 },
		{ x: 1, y: 0 },
		{ x: 2, y: 0 },
	]);
	expect(marks).toEqual([
		{ kind: 'number', x: 1, y: 1, value: 2, layer: 'given' },
		{ kind: 'shade', x: 5, y: 1, layer: 'answer' },
	]);
});

it('retains the original Hitori number under an answer shade', async () => {
	const { marks } = await scene(HitoriPuzzle.fromText('11\n23'));
	const shade = marks.find(
		(m) => m.kind === 'shade' && m.layer === 'answer'
	)!;
	expect(marks).toContainEqual({
		kind: 'number',
		value: 1,
		layer: 'given',
		x: shade.x,
		y: shade.y,
	});
});

it('keeps Heyawake room clues and room borders independent of shading', async () => {
	const { marks } = await scene(HeyawakePuzzle.fromText('AB\n\n10'));
	expect(marks).toContainEqual({
		kind: 'corner-number',
		x: 1,
		y: 1,
		value: 1,
		layer: 'given',
	});
	expect(marks).toContainEqual({
		kind: 'shade',
		x: 1,
		y: 1,
		layer: 'answer',
	});
	expect(marks).toContainEqual({
		kind: 'border',
		side: 'right',
		x: 1,
		y: 1,
		layer: 'given',
	});
});

it('draws room products at input coordinates without replacing Inshi no Heya digits', async () => {
	const { marks } = await scene(
		InshiNoHeyaPuzzle.fromText('AA\nBB\n\n.2\n2.')
	);
	expect(marks).toContainEqual({
		kind: 'corner-number',
		x: 3,
		y: 1,
		value: 2,
		layer: 'given',
	});
	expect(
		marks.filter((m) => m.kind === 'number' && m.layer === 'answer')
	).toHaveLength(4);
});

it('places galaxy centers on faces, horizontal and vertical edges, and vertices', async () => {
	const { marks } = await scene(
		SpiralGalaxiesPuzzle.fromText(
			'·-·-·-·-·-·\n|#|#|#|#o#|\n·-o-·o·-·-·\n|#|#|#|o|o|\n·-·-·-·-·-·'
		)
	);
	expect(marks.filter((m) => m.kind === 'dot')).toEqual(
		expect.arrayContaining([
			{ kind: 'dot', layer: 'given', x: 8, y: 1 },
			{ kind: 'dot', layer: 'given', x: 2, y: 2 },
			{ kind: 'dot', layer: 'given', x: 5, y: 2 },
			{ kind: 'dot', layer: 'given', x: 7, y: 3 },
		])
	);
});

it.each([
	['Shikaku', ShikakuPuzzle.fromText('1.2'), 'answer', 'number', 2],
	['Tatamibari', TatamibariPuzzle.fromText('+.-'), 'answer', 'label', '-'],
	[
		'Ripple Effect',
		RippleEffectPuzzle.fromText('ABB\n\n1.1'),
		'given',
		'number',
		1,
	],
] as const)(
	'draws the %s clues and interior divider without duplicating the outer frame',
	async (_, puzzle, layer, kind, value) => {
		const { marks } = await scene(puzzle);
		expect(marks.filter((m) => m.kind === 'border')).toEqual([
			{ kind: 'border', side: 'right', x: 1, y: 1, layer },
		]);
		expect(marks).toContainEqual({
			kind,
			value,
			x: 5,
			y: 1,
			layer: 'given',
		});
	}
);
