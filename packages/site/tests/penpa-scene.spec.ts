// @vitest-environment node
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import type { PuzzleScene } from '@belle-puzzles/solver';

const bridge = readFileSync(
	new URL('../public/solver-assets/penpa/bridge.js', import.meta.url),
	'utf8'
);

it.each([
	['N', 0, 0, 4],
	['W', 1, 12, 3],
	['E', 2, 1, 1],
	['S', 3, undefined, 2],
] as const)(
	'uses native Penpa symbols for %s arrows and fireflies',
	async (direction, code, value, fireflyCode) => {
		const numbers: Record<number, [string, number, string]> = {};
		const symbols: Record<number, [number, string, number]> = {};
		class Board {
			nx0 = 6;
			point = Array.from({ length: 36 }, () => ({}));
			pu_q = { number: numbers, symbol: symbols };
			canvasx = 36;
			canvasy = 36;
			canvas = {
				toBlob: (callback: (blob: Blob) => void) =>
					callback(new Blob(['png'], { type: 'image/png' })),
			};
			canvasxy_update() {}
			reset_frame() {}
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
			{
				faceWidth: 2,
				faceHeight: 1,
				marks: [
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
				],
			},
			1
		);
		expect(Object.values(numbers)).toEqual([
			[`${value ?? ''}_${code}`, 1, '2'],
		]);
		expect(Object.values(symbols)).toEqual([[fireflyCode, 'firefly', 2]]);
	}
);
