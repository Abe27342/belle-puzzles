// @vitest-environment node
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import type { CartesianScene, PuzzleScene } from '@belle-puzzles/solver';

const bridge = readFileSync(
	new URL('../public/solver-assets/penpa/bridge.js', import.meta.url),
	'utf8'
);

async function render(marks: CartesianScene['marks']) {
	const numbers: Record<number, [string, number, string]> = {};
	const symbols: Record<number, [number, string, number]> = {};
	const line = {};
	class Board {
		nx0 = 6;
		point = Array.from({ length: 30 }, (_, cell) => ({
			neighbor: [cell + 54, cell + 60, cell + 89, cell + 90],
		}));
		pu_q = { number: numbers, symbol: symbols, line };
		canvasx = 36;
		canvasy = 36;
		canvas = {
			toBlob: (callback: (blob: Blob) => void) =>
				callback(new Blob(['png'], { type: 'image/png' })),
		};
		canvasxy_update() {}
		reset_frame() {
			// Penpa sorts the padding row below the board in descending order.
			for (const cell of this.point.slice(18, 24)) {
				cell.neighbor.sort((a, b) => b - a);
			}
		}
		flushcanvas() {}
		draw() {}
	}
	const host: {
		renderScene?: (
			scene: PuzzleScene,
			pixelRatio: number
		) => Promise<unknown>;
	} = {};
	runInNewContext(bridge, { window: host, Puzzle_square: Board });
	if (!host.renderScene) {
		throw new Error('Penpa bridge did not initialize');
	}
	await host.renderScene(
		{ type: 'square', faceWidth: 2, faceHeight: 1, marks },
		1
	);
	return { numbers, symbols, line };
}

it('ends vertical bars at the bottom frame, not in the padding row', async () => {
	const { line } = await render([
		{ kind: 'bar', x: 1, y: 1, vertical: true, layer: 'given' },
	]);
	expect(Object.keys(line)).toEqual(['68,74']);
});

it.each([
	['N', 0, 0, 4],
	['W', 1, 12, 3],
	['E', 2, 1, 1],
	['S', 3, undefined, 2],
] as const)(
	'uses native Penpa symbols for %s arrows and fireflies',
	async (direction, code, value, fireflyCode) => {
		const { numbers, symbols } = await render([
			{
				kind: 'arrow',
				x: 1,
				y: 1,
				layer: 'given',
				value,
				direction,
			},
			{
				kind: 'circle',
				x: 3,
				y: 1,
				layer: 'given',
				fill: 'white',
				direction,
			},
		]);
		expect(Object.values(numbers)).toEqual([
			[`${value ?? ''}_${code}`, 1, '2'],
		]);
		expect(Object.values(symbols)).toEqual([[fireflyCode, 'firefly', 2]]);
	}
);
