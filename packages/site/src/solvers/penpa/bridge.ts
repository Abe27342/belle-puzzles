import type { PuzzleScene } from '@belle-puzzles/solver';
import type { DrawScene } from '../penpaRenderer';
import { prepareCartesianBoard } from './cartesian';
import { prepareCellBoard } from './cells';
import { NumberStyle } from './constants';
import { applyMarks, type ColoredNumber } from './marks';
import type { Puzzle } from './penpa';

function prepareBoard(scene: PuzzleScene, pixelRatio: number) {
	return scene.type === 'square'
		? prepareCartesianBoard(scene, pixelRatio)
		: prepareCellBoard(scene, pixelRatio);
}

function drawBoard(puzzle: Puzzle, coloredNumbers: ColoredNumber[]) {
	// redraw() would also update the editor's tool panel and undo buttons.
	puzzle.flushcanvas(false);
	puzzle.draw();
	// Penpa's normal-number mode doesn't forward custom ink to its font helper.
	for (const { point, value, color } of coloredNumbers) {
		window.Penpa.set_font_style(
			puzzle.ctx,
			0.7 * puzzle.size,
			NumberStyle.Black,
			color
		);
		puzzle.ctx.text(
			String(value),
			point.x,
			point.y + 0.06 * puzzle.size,
			0.8 * puzzle.size
		);
	}
}

async function encodePng({ canvas, canvasx: width, canvasy: height }: Puzzle) {
	const png = await new Promise<Blob>((resolve, reject) =>
		canvas.toBlob(
			(blob) =>
				blob
					? resolve(blob)
					: reject(new Error('PNG encoding failed.')),
			'image/png'
		)
	);
	return { png, width, height };
}

export const renderScene: DrawScene = async (scene, pixelRatio) => {
	const board = prepareBoard(scene, pixelRatio);
	const coloredNumbers = applyMarks(board);
	drawBoard(board.puzzle, coloredNumbers);
	return encodePng(board.puzzle);
};

Object.assign(window, { renderScene });
