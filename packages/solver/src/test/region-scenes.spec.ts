import { expect, it } from 'vitest';
import {
	CavePuzzle,
	FillominoPuzzle,
	HeyawakePuzzle,
	HitoriPuzzle,
	InshiNoHeyaPuzzle,
	NurikabePuzzle,
	RippleEffectPuzzle,
	ShikakuPuzzle,
	SpiralGalaxiesPuzzle,
	TatamibariPuzzle,
} from '../index.js';
import { solve } from '../runtime/index.js';

async function scene(puzzle: Parameters<typeof solve>[0]) {
	const result = await solve(puzzle);
	if (result.status !== 'sat' || !result.scene)
		throw new Error('Expected diagram');
	return result.scene;
}

it('shades only exterior cave cells, including outside a loop touching the frame', async () => {
	expect((await scene(CavePuzzle.fromText('.1.'))).marks).toEqual([
		{ kind: 'number', x: 1, y: 0, value: 1, layer: 'given' },
		{ kind: 'shade', x: 0, y: 0, layer: 'answer' },
		{ kind: 'shade', x: 2, y: 0, layer: 'answer' },
	]);
});

it('renders Fillomino vertex assignments as cells, separated only at value changes', async () => {
	const { faceWidth, faceHeight, marks } = await scene(
		FillominoPuzzle.fromText('1.2')
	);
	expect([faceWidth, faceHeight]).toEqual([3, 1]);
	expect(marks.filter((m) => m.kind === 'border')).toEqual([
		{ kind: 'border', side: 'right', x: 0, y: 0, layer: 'answer' },
	]);
	expect(marks).toContainEqual({
		kind: 'number',
		x: 1,
		y: 0,
		value: 2,
		layer: 'answer',
	});
});

it('draws Nurikabe sea without leaking internal island IDs', async () => {
	const { faceWidth, faceHeight, marks } = await scene(
		NurikabePuzzle.fromText('2..')
	);
	expect([faceWidth, faceHeight]).toEqual([3, 1]);
	expect(marks).toEqual([
		{ kind: 'number', x: 0, y: 0, value: 2, layer: 'given' },
		{ kind: 'shade', x: 2, y: 0, layer: 'answer' },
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
		x: 0,
		y: 0,
		value: 1,
		layer: 'given',
	});
	expect(marks).toContainEqual({
		kind: 'shade',
		x: 0,
		y: 0,
		layer: 'answer',
	});
	expect(marks).toContainEqual({
		kind: 'border',
		side: 'right',
		x: 0,
		y: 0,
		layer: 'given',
	});
});

it('draws room products at input coordinates without replacing Inshi no Heya digits', async () => {
	const { marks } = await scene(
		InshiNoHeyaPuzzle.fromText('AA\nBB\n\n.2\n2.')
	);
	expect(marks).toContainEqual({
		kind: 'corner-number',
		x: 1,
		y: 0,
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
			{
				kind: 'dot',
				layer: 'given',
				x: 3,
				y: 0,
				offsetX: 0.5,
				offsetY: 0,
			},
			{
				kind: 'dot',
				layer: 'given',
				x: 0,
				y: 0,
				offsetX: 0.5,
				offsetY: 0.5,
			},
			{
				kind: 'dot',
				layer: 'given',
				x: 2,
				y: 0,
				offsetX: 0,
				offsetY: 0.5,
			},
			{ kind: 'dot', layer: 'given', x: 3, y: 1, offsetX: 0, offsetY: 0 },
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
			{ kind: 'border', side: 'right', x: 0, y: 0, layer },
		]);
		expect(marks).toContainEqual({
			kind,
			value,
			x: 2,
			y: 0,
			layer: 'given',
		});
	}
);
