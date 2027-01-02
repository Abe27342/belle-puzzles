import * as React from 'react';
import {
	act,
	fireEvent,
	render as renderComponent,
	screen,
	waitFor,
	within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createSolverClient, prepareSolverWorker } from './client';
import { SolverNavigation, SolverPage, SolverRoute } from './solverPage';
import { puzzleTypes } from '@belle-puzzles/solver';
import type { SolverResponse } from './protocol';
import { SolverPageSkeleton } from './solverSkeleton';
import { puzzleRouteName } from './routes';
import { formatSolverError } from './errors';
import { Provider } from 'react-redux';
import { persistor, store } from '../store/store';
import { setSolutionFormat } from '../store/solutionFormat';

function render(element: React.ReactElement) {
	return renderComponent(element, {
		wrapper: ({ children }) => (
			<Provider store={store}>{children}</Provider>
		),
	});
}

vi.mock('./client', () => ({
	createSolverClient: vi.fn(),
	prepareSolverWorker: vi.fn(),
}));

const renderPenpaScene = vi.hoisted(() => vi.fn());
vi.mock('./penpaRenderer', () => ({
	renderPenpaScene,
	preparePenpaRenderer: vi.fn(),
}));

let respond: (response: SolverResponse) => void;
const next = vi.fn();
const dispose = vi.fn();

beforeEach(() => {
	store.dispatch(setSolutionFormat('text'));
	vi.clearAllMocks();
	vi.mocked(prepareSolverWorker).mockImplementation(() => ({
		start: createSolverClient,
		dispose: vi.fn(),
	}));
	vi.mocked(createSolverClient).mockImplementation(
		(_type, _text, callback) => {
			respond = callback;
			return { next, dispose };
		}
	);
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function start() {
	const view = render(<SolverPage puzzleType="Sudoku" />);
	fireEvent.click(screen.getByRole('button', { name: 'Load example' }));
	fireEvent.click(screen.getByRole('button', { name: 'Solve' }));
	return view;
}

function send(response: SolverResponse) {
	act(() => respond(response));
}

describe('solver page', () => {
	it('formats the focused puzzle text with Shift+Alt+F and preserves undo', () => {
		render(<SolverPage puzzleType="Fillomino" initialText="12" />);
		const input = screen.getByLabelText('Puzzle text');
		input.focus();
		const shortcut = { key: 'F', shiftKey: true, altKey: true };
		expect(fireEvent.keyDown(input, { ...shortcut, ctrlKey: true })).toBe(
			true
		);
		expect(input).toHaveValue('12');
		expect(fireEvent.keyDown(input, shortcut)).toBe(false);
		expect(input).toHaveValue('1 2');
		expect(input).toHaveFocus();
		fireEvent.click(screen.getByRole('button', { name: 'Undo format' }));
		expect(input).toHaveValue('12');
	});

	it('shows clue-list instructions rather than grid syntax for hexagonal Nonograms', () => {
		render(<SolverPage puzzleType="Nonogram" />);
		fireEvent.change(screen.getByRole('combobox', { name: 'Grid type' }), {
			target: { value: 'hexagonal' },
		});
		expect(screen.getByText(/equal opposite sides/)).toBeInTheDocument();
		expect(
			screen.queryByText(/Start the first row/)
		).not.toBeInTheDocument();
		expect(
			screen.queryByRole('button', { name: 'Format grid' })
		).not.toBeInTheDocument();
	});

	it('preserves the draft across grid changes and cancels stale solutions', async () => {
		const draft = '|2.\n<.31\n>3.';
		render(<SolverPage puzzleType="Fillomino" initialText={draft} />);
		const input = screen.getByLabelText('Puzzle text');
		const selector = screen.getByRole('combobox', { name: 'Grid type' });
		fireEvent.change(selector, { target: { value: 'hexagonal' } });
		expect(input).toHaveValue(draft);
		fireEvent.click(screen.getByRole('button', { name: 'Format grid' }));
		expect(input).toHaveValue(' | 2 .\n< . 3 1\n > 3 .');
		expect(
			screen.queryByRole('button', { name: 'Format grid' })
		).not.toBeInTheDocument();
		fireEvent.click(screen.getByRole('button', { name: 'Undo format' }));
		expect(input).toHaveValue(draft);
		fireEvent.click(screen.getByRole('button', { name: 'Solve' }));
		expect(createSolverClient).toHaveBeenCalledWith(
			'Fillomino',
			draft,
			expect.any(Function),
			'hexagonal'
		);
		send({ type: 'solution', output: 'hex result' });
		fireEvent.change(selector, { target: { value: 'triangular' } });
		expect(dispose).toHaveBeenCalledOnce();
		send({ type: 'solution', output: 'late result' });
		expect(screen.queryByText(/result/)).not.toBeInTheDocument();
		expect(input).toHaveValue(draft);
		fireEvent.click(screen.getByRole('radio', { name: 'Diagram (Penpa)' }));
		expect(
			await screen.findByText(/alternating header of/)
		).toBeInTheDocument();
		expect(renderPenpaScene).not.toHaveBeenCalled();
	});

	it('restores grid-specific links and returns to square for legacy links', async () => {
		store.dispatch(setSolutionFormat('diagram'));
		renderPenpaScene.mockReturnValue(new Promise(() => {}));
		const page = render(
			<SolverPage
				puzzleType="Fillomino"
				hash="#grid=v2.triangular.*%0A1"
			/>
		);
		expect(screen.getByLabelText('Grid type')).toHaveValue('triangular');
		expect(screen.getByLabelText('Puzzle text')).toHaveValue('*\n1');
		await waitFor(() =>
			expect(renderPenpaScene).toHaveBeenCalledWith(
				expect.objectContaining({
					type: 'triangular',
				})
			)
		);
		page.rerender(
			<SolverPage puzzleType="Fillomino" hash="#grid=v1.text.1" />
		);
		expect(screen.getByLabelText('Grid type')).toHaveValue('square');
		expect(screen.getByLabelText('Puzzle text')).toHaveValue('1');
		expect(createSolverClient).not.toHaveBeenCalled();
	});

	it('shows all verbal arithmetic diagnostics in one alert without offering grid or diagram controls', () => {
		const type = 'Verbal Arithmetic';
		const input = `A +

   B C`;
		render(<SolverPage puzzleType={type} initialText={input} />);
		expect(
			screen.queryByRole('radio', { name: 'Diagram (Penpa)' })
		).not.toBeInTheDocument();
		expect(screen.queryByText(/empty position/)).not.toBeInTheDocument();
		fireEvent.click(screen.getByRole('button', { name: 'Solve' }));
		try {
			puzzleTypes[type].inputs[0].parser.fromText(input);
		} catch (error) {
			send({
				type: 'error',
				stage: 'parse',
				message: formatSolverError(error, 'parse', type),
			});
		}
		const alert = screen.getByRole('alert');
		expect(alert.textContent)
			.toContain(`Line 1, column 4: Expected a number, a variable, "-", or "("; found end of input.
1 | A +
  |    ^

Line 3, column 6: Expected end of input; found "C".
3 |    B C
  |      ^`);
		expect(screen.getByLabelText('Puzzle text')).toHaveAttribute(
			'aria-invalid',
			'true'
		);
	});

	it('shares the canonical draft URL from the isolated page without leaving it or solving', async ({
		onTestFinished,
	}) => {
		const previousUrl = window.location.href;
		onTestFinished(() =>
			window.history.replaceState(window.history.state, '', previousUrl)
		);
		window.history.replaceState(
			null,
			'',
			'/isolated/solvers/sudoku?view=grid'
		);
		const writeText = vi.fn().mockResolvedValue(undefined);
		vi.stubGlobal(
			'navigator',
			Object.create(navigator, {
				platform: { value: navigator.platform },
				clipboard: { value: { writeText } },
			})
		);
		const page = render(<SolverPage puzzleType="Sudoku" />);
		const input = screen.getByLabelText('Puzzle text');
		const prefix = `${window.location.origin}/solvers/sudoku#grid=v1.text.`;
		fireEvent.click(screen.getByRole('button', { name: 'Share' }));
		const confirmation = await screen.findByText(
			'URL copied to clipboard.'
		);
		expect(confirmation).toBeVisible();
		expect(confirmation.closest('.site-feedback-error')).toBeNull();
		expect(writeText).toHaveBeenLastCalledWith(prefix);
		expect(window.location.pathname).toBe('/isolated/solvers/sudoku');
		expect(window.location.search).toBe('?view=grid');
		expect(window.location.hash).toBe('#grid=v1.text.');
		fireEvent.keyDown(input, { key: 'Escape' });
		expect(
			screen.queryByText('URL copied to clipboard.')
		).not.toBeInTheDocument();
		const draft = '  [3\\4]+#%..\n ·  ';
		fireEvent.change(input, { target: { value: draft } });
		expect(window.location.hash).toBe('#grid=v1.text.');
		for (const modifier of ['ctrlKey', 'metaKey']) {
			await act(async () => {
				expect(
					fireEvent.keyDown(input, { key: 's', [modifier]: true })
				).toBe(false);
			});
			expect(writeText).toHaveBeenLastCalledWith(
				prefix + encodeURIComponent(draft)
			);
			expect(window.location.hash).toBe(
				'#grid=v1.text.' + encodeURIComponent(draft)
			);
		}
		expect(
			fireEvent.keyDown(input, {
				key: 's',
				ctrlKey: true,
				shiftKey: true,
			})
		).toBe(true);
		page.unmount();
		expect(fireEvent.keyDown(window, { key: 's', ctrlKey: true })).toBe(
			true
		);
		expect(writeText).toHaveBeenCalledTimes(3);

		render(
			<MemoryRouter
				initialEntries={[
					new URL(writeText.mock.lastCall![0]).pathname +
						new URL(writeText.mock.lastCall![0]).hash,
				]}
			>
				<Routes>
					<Route
						path="/solvers/:puzzleType"
						element={<SolverRoute />}
					/>
				</Routes>
			</MemoryRouter>
		);
		expect(screen.getByLabelText('Puzzle text')).toHaveValue(draft);
		expect(createSolverClient).not.toHaveBeenCalled();
	});

	it('ignores unknown fragments, reports malformed shared grids, and accepts an empty grid', () => {
		const page = render(
			<SolverPage
				puzzleType="Sudoku"
				initialText="draft"
				hash="#grid=v2.text.%"
			/>
		);
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
		expect(screen.getByLabelText('Puzzle text')).toHaveValue('draft');
		page.rerender(
			<SolverPage puzzleType="Sudoku" hash="#grid=v1.text.%" />
		);
		expect(screen.getByRole('alert')).toHaveTextContent(
			'Invalid puzzle URL'
		);
		expect(screen.getByLabelText('Puzzle text')).toHaveValue('draft');
		page.rerender(<SolverPage puzzleType="Sudoku" hash="#grid=v1.text." />);
		expect(screen.getByLabelText('Puzzle text')).toHaveValue('');
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
	});

	it('offers a manual share URL when clipboard access fails', async () => {
		const user = userEvent.setup();
		const writeText = vi.fn().mockRejectedValue(new Error('Denied'));
		vi.stubGlobal(
			'navigator',
			Object.create(navigator, { clipboard: { value: { writeText } } })
		);
		render(<SolverPage puzzleType="Sudoku" initialText="." />);
		fireEvent.click(screen.getByRole('button', { name: 'Share' }));
		expect(await screen.findByLabelText('Puzzle URL')).toHaveValue(
			`${window.location.origin}/solvers/sudoku#grid=v1.text..`
		);
		expect(
			screen.queryByText('URL copied to clipboard.')
		).not.toBeInTheDocument();
		const manualUrl = screen.getByLabelText('Puzzle URL');
		expect(manualUrl).toHaveAccessibleDescription(
			'Unable to copy. Copy this URL manually:'
		);
		fireEvent.click(manualUrl);
		expect(manualUrl).toBeVisible();
		const overlay = manualUrl.closest('.solver-share-overlay');
		await user.pointer([
			{ keys: '[MouseLeft>]', target: manualUrl },
			{ keys: '[/MouseLeft]', target: overlay },
		]);
		expect(manualUrl).toBeVisible();
		await user.pointer([
			{ keys: '[MouseLeft>]', target: overlay },
			{ keys: '[/MouseLeft]', target: manualUrl },
		]);
		expect(manualUrl).toBeVisible();
		await user.click(overlay);
		expect(manualUrl).not.toBeInTheDocument();
	});
	const scene = {
		type: 'square' as const,
		cells: [{ x: 0, y: 0 }],
		marks: [],
	};
	function setupDiagram() {
		const createObjectURL = vi.fn(() => 'blob:diagram');
		const revokeObjectURL = vi.fn();
		vi.stubGlobal(
			'URL',
			class extends URL {
				static createObjectURL = createObjectURL;
				static revokeObjectURL = revokeObjectURL;
			}
		);
		renderPenpaScene.mockReset().mockResolvedValue({
			png: new Blob([], { type: 'image/png' }),
			width: 72,
			height: 72,
		});
		return { createObjectURL, revokeObjectURL };
	}

	it('shows a skeleton with a screen-reader announcement only until the first preview arrives', async () => {
		setupDiagram();
		store.dispatch(setSolutionFormat('diagram'));
		const { container } = render(
			<SolverPage puzzleType="Fillomino" initialText="1" />
		);
		const loading = await screen.findByText('Preparing preview…');
		expect(loading).toHaveClass('solver-visually-hidden');
		const skeleton = container.querySelector('.solver-skeleton-preview');
		expect(skeleton).toBeInTheDocument();
		await screen.findByAltText('Puzzle preview diagram');
		expect(skeleton).not.toBeInTheDocument();
		expect(loading).toBeEmptyDOMElement();
	});

	it('keeps the preview in the diagram pane until the first solution replaces it', async () => {
		setupDiagram();
		render(<SolverPage puzzleType="Fillomino" initialText="1" />);
		const output = within(
			screen.getByRole('region', { name: 'Solutions' })
		);
		const diagram = output.getByRole('radio', { name: 'Diagram (Penpa)' });
		fireEvent.click(diagram);
		const preview = await output.findByAltText('Puzzle preview diagram');
		fireEvent.click(output.getByRole('radio', { name: 'Text' }));
		expect(preview).not.toBeInTheDocument();
		fireEvent.click(diagram);
		const current = await output.findByAltText('Puzzle preview diagram');
		fireEvent.click(screen.getByRole('button', { name: 'Solve' }));
		expect(current).toBeVisible();
		let finish!: () => void;
		renderPenpaScene.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					finish = () =>
						resolve({ png: new Blob(), width: 72, height: 72 });
				})
		);
		send({ type: 'solution', output: '1', scene });
		expect(current).toBeVisible();
		expect(
			output.queryByRole('heading', { name: 'Solution 1' })
		).toBeNull();
		await act(async () => finish());
		expect(current).not.toBeInTheDocument();
		expect(await output.findByAltText('Solution 1 diagram')).toBeVisible();
	});

	it('keeps a failed solution in the solution view during retry', async () => {
		const { revokeObjectURL } = setupDiagram();
		store.dispatch(setSolutionFormat('diagram'));
		render(<SolverPage puzzleType="Fillomino" initialText="1" />);
		await screen.findByAltText('Puzzle preview diagram');
		fireEvent.click(screen.getByRole('button', { name: 'Solve' }));
		renderPenpaScene.mockRejectedValueOnce(
			new Error('renderer unavailable')
		);
		send({ type: 'solution', output: '1', scene });
		const retry = await screen.findByRole('button', {
			name: 'Retry diagram',
		});
		expect(revokeObjectURL).toHaveBeenCalledTimes(1);
		fireEvent.click(retry);
		expect(
			screen.getByRole('heading', { name: 'Solution 1' })
		).toBeVisible();
		expect(await screen.findByAltText('Solution 1 diagram')).toBeVisible();
		expect(renderPenpaScene).toHaveBeenCalledTimes(3);
	});

	it('keeps the last good preview through incomplete rows and discards superseded renders', async () => {
		const { createObjectURL, revokeObjectURL } = setupDiagram();
		store.dispatch(setSolutionFormat('diagram'));
		render(<SolverPage puzzleType="Fillomino" initialText="1." />);
		const image = await screen.findByAltText('Puzzle preview diagram');
		const edit = (value: string) =>
			fireEvent.change(screen.getByLabelText('Puzzle text'), {
				target: { value },
			});
		edit('1.\n.');
		expect(image).toBeVisible();
		expect(await screen.findByText('Preview out of date')).toBeVisible();
		expect(image).toBeVisible();
		expect(renderPenpaScene).toHaveBeenCalledTimes(1);
		let finish!: () => void;
		renderPenpaScene.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					finish = () =>
						resolve({ png: new Blob(), width: 144, height: 144 });
				})
		);
		edit('1.\n..');
		await waitFor(() => expect(renderPenpaScene).toHaveBeenCalledTimes(2));
		expect(image).toBeVisible();
		expect(revokeObjectURL).not.toHaveBeenCalled();
		createObjectURL.mockReturnValueOnce('blob:latest');
		edit('1.\n.2');
		await waitFor(() =>
			expect(image).toHaveAttribute('src', 'blob:latest')
		);
		await act(async () => finish());
		expect(createObjectURL).toHaveBeenCalledTimes(2);
		expect(revokeObjectURL).toHaveBeenCalledWith('blob:diagram');
		edit('');
		expect(image).not.toBeInTheDocument();
		expect(revokeObjectURL).toHaveBeenCalledWith('blob:latest');
	});

	it('shows text by default and renders and caches a diagram only on request', async () => {
		const { createObjectURL, revokeObjectURL } = setupDiagram();
		const writeText = vi.fn().mockResolvedValue(undefined);
		vi.stubGlobal(
			'navigator',
			Object.create(navigator, {
				clipboard: { value: { writeText } },
			})
		);
		const page = start();
		send({ type: 'solution', output: 'first\nline', scene });
		const secondScene = {
			...scene,
			cells: [...scene.cells, { x: 1, y: 0 }],
		};
		send({ type: 'solution', output: 'second', scene: secondScene });

		const first = within(
			screen.getByRole('article', { name: 'Solution 1' })
		);
		expect(screen.getByRole('radio', { name: 'Text' })).toBeChecked();
		expect(renderPenpaScene).not.toHaveBeenCalled();
		fireEvent.click(screen.getByRole('radio', { name: 'Diagram (Penpa)' }));
		expect(
			await first.findByRole('img', { name: 'Solution 1 diagram' })
		).toHaveAttribute('src', 'blob:diagram');
		expect(renderPenpaScene).toHaveBeenCalledExactlyOnceWith(scene);
		expect(first.getByRole('img')).toHaveAttribute('width', '72');
		fireEvent.click(first.getByRole('button', { name: 'Copy text' }));
		expect(await first.findByText('Solution text copied.')).toBeVisible();
		expect(writeText).toHaveBeenCalledExactlyOnceWith('first\nline');
		fireEvent.click(screen.getByRole('radio', { name: 'Text' }));
		expect(first.queryByRole('img')).not.toBeInTheDocument();
		fireEvent.click(screen.getByRole('radio', { name: 'Diagram (Penpa)' }));
		expect(first.getByRole('img')).toBeVisible();
		expect(createObjectURL).toHaveBeenCalledTimes(1);
		expect(revokeObjectURL).not.toHaveBeenCalled();

		fireEvent.click(
			screen.getByRole('button', { name: 'Find next solution' })
		);
		const second = within(
			screen.getByRole('article', { name: 'Solution 2' })
		);
		expect(await second.findByRole('img')).toBeVisible();
		expect(renderPenpaScene).toHaveBeenLastCalledWith(secondScene);
		expect(
			screen.getAllByRole('group', { name: 'Solution format' })
		).toHaveLength(1);
		await persistor.flush();
		expect(
			JSON.parse(localStorage.getItem('persist:root')!).solutionFormat
		).toBe(JSON.stringify('diagram'));
		fireEvent.click(screen.getByRole('radio', { name: 'Text' }));
		expect(first.getByLabelText('Solution 1 grid')).toBeVisible();
		expect(second.getByLabelText('Solution 2 grid')).toBeVisible();
		expect(createSolverClient).toHaveBeenCalledTimes(1);
		expect(next).toHaveBeenCalledTimes(1);
		page.unmount();
		expect(revokeObjectURL).toHaveBeenCalledTimes(2);
		expect(revokeObjectURL).toHaveBeenCalledWith('blob:diagram');
	});

	it('expires each solution’s copy confirmation independently', async () => {
		vi.stubGlobal(
			'navigator',
			Object.create(navigator, {
				clipboard: {
					value: { writeText: vi.fn().mockResolvedValue(undefined) },
				},
			})
		);
		start();
		send({ type: 'solution', output: 'first' });
		send({ type: 'solution', output: 'second' });
		fireEvent.click(
			screen.getByRole('button', { name: 'Find next solution' })
		);
		const [first, second] = screen.getAllByRole('button', {
			name: 'Copy text',
		});
		const notice = 'Solution text copied.';
		vi.useFakeTimers();
		try {
			await act(async () => {
				fireEvent.click(first);
			});
			expect(
				within(
					screen.getByRole('article', { name: 'Solution 1' })
				).getByText(notice)
			).toBeVisible();
			act(() => {
				vi.advanceTimersByTime(500);
			});
			await act(async () => {
				fireEvent.click(second);
			});
			expect(screen.getAllByText(notice)).toHaveLength(2);
			act(() => {
				vi.advanceTimersByTime(500);
			});
			expect(screen.getAllByText(notice)).toHaveLength(1);
			expect(
				within(
					screen.getByRole('article', { name: 'Solution 2' })
				).getByText(notice)
			).toBeVisible();
			act(() => {
				vi.advanceTimersByTime(500);
			});
			expect(screen.queryByText(notice)).not.toBeInTheDocument();
		} finally {
			vi.useRealTimers();
		}
	});

	it('discards an in-flight diagram when the input changes', async () => {
		const { createObjectURL } = setupDiagram();
		let resolve: (value: Blob) => void;
		renderPenpaScene.mockReturnValue(
			new Promise<Blob>((done) => {
				resolve = done;
			})
		);
		start();
		send({ type: 'solution', output: 'first', scene });
		const showDiagram = () =>
			fireEvent.click(
				screen.getByRole('radio', { name: 'Diagram (Penpa)' })
			);
		showDiagram();
		await waitFor(() => expect(renderPenpaScene).toHaveBeenCalledTimes(1));
		fireEvent.click(screen.getByRole('radio', { name: 'Text' }));
		showDiagram();
		expect(renderPenpaScene).toHaveBeenCalledTimes(1);
		fireEvent.change(screen.getByLabelText('Puzzle text'), {
			target: { value: '.' },
		});
		await act(async () => resolve(new Blob()));
		expect(createObjectURL).not.toHaveBeenCalled();
		expect(screen.queryByRole('img')).not.toBeInTheDocument();
	});

	it('keeps text accessible if a diagram fails, and does not offer diagrams for text-only results', async () => {
		setupDiagram();
		renderPenpaScene.mockRejectedValueOnce(
			new Error('renderer unavailable')
		);
		start();
		send({ type: 'solution', output: 'first', scene });
		fireEvent.click(screen.getByRole('radio', { name: 'Diagram (Penpa)' }));
		const alert = await screen.findByRole('alert');
		expect(alert).toHaveClass('site-feedback-error');
		expect(alert).toHaveTextContent('Diagram unavailable');
		expect(
			screen.getByRole('button', { name: 'Retry diagram' })
		).toHaveAccessibleDescription(alert.textContent);
		fireEvent.click(screen.getByRole('radio', { name: 'Text' }));
		expect(screen.getByLabelText('Solution 1 grid')).toHaveTextContent(
			'first'
		);
		send({ type: 'solution', output: 'second' });
		fireEvent.click(
			screen.getByRole('button', { name: 'Find next solution' })
		);
		const second = within(
			screen.getByRole('article', { name: 'Solution 2' })
		);
		expect(second.queryByRole('radio')).not.toBeInTheDocument();
		fireEvent.click(screen.getByRole('radio', { name: 'Diagram (Penpa)' }));
		expect(second.getByLabelText('Solution 2 grid')).toBeVisible();
		expect(second.getByRole('button', { name: 'Copy text' })).toBeVisible();
	});

	it('does not show the empty-grid control for standard grid puzzles', () => {
		render(<SolverPage puzzleType="Sudoku" />);
		expect(
			screen.queryByRole('button', { name: 'Copy' })
		).not.toBeInTheDocument();
	});

	it('shows the empty-grid control for double-resolution puzzles', () => {
		render(<SolverPage puzzleType="Spiral Galaxies" />);
		expect(
			screen.getByRole('heading', { name: 'Copy an empty grid' })
		).toBeInTheDocument();
	});

	it('uses the pane layout while loading and leaves Solutions empty until a result arrives', () => {
		const placeholder = render(<SolverPageSkeleton />);
		expect(screen.getByRole('main')).toHaveAttribute('aria-busy', 'true');
		expect(screen.getByRole('status')).toHaveTextContent(
			'Loading solver page'
		);
		expect(
			placeholder.container.querySelector('.solver-input')
		).toBeInTheDocument();
		expect(
			placeholder.container.querySelector('.solver-output')
		).toBeInTheDocument();
		expect(
			screen.getByRole('region', { name: 'Solutions' }).children
		).toHaveLength(1);
		placeholder.unmount();
		const view = start();
		expect(
			view.container.querySelector('.solver-grid-skeleton')
		).not.toBeInTheDocument();
		expect(
			screen.queryByLabelText('Solution 1 grid')
		).not.toBeInTheDocument();
		expect(
			screen.getByText('Solving... (0 seconds elapsed)')
		).toBeVisible();
		send({ type: 'solution', output: 'first' });
		expect(
			view.container.querySelector('.solver-grid-skeleton')
		).not.toBeInTheDocument();
		expect(screen.getByLabelText('Solution 1 grid')).toHaveTextContent(
			'first'
		);
	});

	function advanceTime(ms: number) {
		act(() => {
			vi.advanceTimersByTime(ms);
		});
	}

	it('updates elapsed time every second and resets it for each search phase', () => {
		vi.useFakeTimers();
		const view = start();
		try {
			advanceTime(1000);
			expect(screen.getByRole('status')).toHaveTextContent(
				'Solving... (1 second elapsed)'
			);
			advanceTime(4000);
			expect(screen.getByRole('status')).toHaveTextContent(
				'Solving... (5 seconds elapsed)'
			);
			send({ type: 'solution', output: 'first' });
			expect(screen.getByRole('status')).toHaveTextContent(
				'0 seconds elapsed'
			);
			advanceTime(2000);
			expect(screen.getByRole('status')).toHaveTextContent(
				'2 seconds elapsed'
			);
			send({ type: 'solution', output: 'second' });
			expect(vi.getTimerCount()).toBe(0);
			fireEvent.click(
				screen.getByRole('button', { name: 'Find next solution' })
			);
			fireEvent.click(
				screen.getByRole('button', { name: 'Find next solution' })
			);
			expect(screen.getByRole('status')).toHaveTextContent(
				'Finding the next solution... (0 seconds elapsed)'
			);
			advanceTime(1000);
			expect(screen.getByRole('status')).toHaveTextContent(
				'1 second elapsed'
			);
		} finally {
			view.unmount();
			vi.useRealTimers();
		}
	});

	it.each(['cancel', 'terminal', 'error', 'edit', 'pagehide', 'unmount'])(
		'stops the elapsed timer on %s',
		(action) => {
			vi.useFakeTimers();
			const view = start();
			try {
				advanceTime(2000);
				if (action === 'cancel') {
					fireEvent.click(
						screen.getByRole('button', { name: 'Cancel' })
					);
				}
				if (action === 'terminal') {
					send({ type: 'terminal', status: 'unsat' });
				}
				if (action === 'error') {
					send({ type: 'error', message: 'Search failed' });
				}
				if (action === 'edit') {
					fireEvent.change(screen.getByLabelText('Puzzle text'), {
						target: { value: '.' },
					});
				}
				if (action === 'pagehide') {
					fireEvent(window, new Event('pagehide'));
				}
				if (action === 'unmount') {
					view.unmount();
				}
				expect(vi.getTimerCount()).toBe(0);
				expect(
					screen.queryByText(/seconds? elapsed/)
				).not.toBeInTheDocument();
			} finally {
				view.unmount();
				vi.useRealTimers();
			}
		}
	);

	it('offers one next-solution action after all grids and removes it when enumeration is exhausted', () => {
		start();
		send({ type: 'solution', output: 'first' });
		send({ type: 'solution', output: 'second' });
		fireEvent.click(
			screen.getByRole('button', {
				name: 'Find another solution',
			})
		);
		expect(screen.getByLabelText('Solution 2 grid')).toHaveTextContent(
			'second'
		);
		expect(next).toHaveBeenCalledTimes(1);
		expect(
			screen.getAllByRole('button', { name: 'Find another solution' })
		).toHaveLength(1);
		expect(
			screen.getByLabelText('Solution 2 grid').compareDocumentPosition(
				screen.getByRole('button', {
					name: 'Find another solution',
				})
			) & Node.DOCUMENT_POSITION_FOLLOWING
		).not.toBe(0);
		fireEvent.click(
			screen.getByRole('button', {
				name: 'Find another solution',
			})
		);
		expect(next).toHaveBeenCalledTimes(2);
		for (const action of screen.getAllByRole('button', {
			name: 'Find another solution',
		})) {
			expect(action).toBeDisabled();
		}
		send({ type: 'terminal', status: 'unsat' });
		expect(screen.getByText('No more solutions.')).toBeInTheDocument();
		expect(
			screen.queryByText('This puzzle has multiple solutions.')
		).not.toBeInTheDocument();
		expect(
			screen.queryByRole('button', { name: 'Find another solution' })
		).not.toBeInTheDocument();
	});

	it('does not report exhaustion when a subsequent search returns unknown', () => {
		start();
		send({ type: 'solution', output: 'first' });
		send({ type: 'solution', output: 'second' });
		fireEvent.click(
			screen.getByRole('button', { name: 'Find next solution' })
		);
		fireEvent.click(
			screen.getByRole('button', { name: 'Find next solution' })
		);
		send({ type: 'terminal', status: 'unknown' });
		expect(screen.getByText(/does not prove/)).toBeInTheDocument();
		expect(
			screen.queryByText('No more solutions.')
		).not.toBeInTheDocument();
		expect(
			screen.getAllByText('This puzzle has multiple solutions.')
		).toHaveLength(1);
		for (const action of screen.getAllByRole('button', {
			name: 'Find another solution',
		})) {
			expect(action).toBeDisabled();
		}
	});

	it('precomputes only the second solution and renders it only on demand', () => {
		start();
		expect(createSolverClient).toHaveBeenCalledWith(
			'Sudoku',
			puzzleTypes.Sudoku.inputs[0].parser.example,
			expect.any(Function),
			'square'
		);
		send({ type: 'solution', output: 'first' });
		expect(screen.getByLabelText('Solution 1 grid')).toHaveTextContent(
			'first'
		);
		expect(next).toHaveBeenCalledTimes(1);
		expect(screen.getByText(/Checking whether/)).toBeInTheDocument();
		send({ type: 'solution', output: 'second' });
		expect(
			screen.getByText('This puzzle has multiple solutions.')
		).toBeInTheDocument();
		expect(
			screen.queryByLabelText('Solution 2 grid')
		).not.toBeInTheDocument();
		expect(next).toHaveBeenCalledTimes(1);
		fireEvent.click(
			screen.getByRole('button', { name: 'Find next solution' })
		);
		expect(screen.getByLabelText('Solution 2 grid')).toHaveTextContent(
			'second'
		);
		expect(next).toHaveBeenCalledTimes(1);
		fireEvent.click(
			screen.getByRole('button', { name: 'Find next solution' })
		);
		expect(next).toHaveBeenCalledTimes(2);
		expect(
			screen.getByRole('button', { name: 'Find next solution' })
		).toBeDisabled();
		send({ type: 'solution', output: 'third' });
		expect(screen.getByLabelText('Solution 3 grid')).toHaveTextContent(
			'third'
		);
		expect(next).toHaveBeenCalledTimes(2);
		fireEvent.click(
			screen.getByRole('button', { name: 'Find next solution' })
		);
		send({ type: 'terminal', status: 'unsat' });
		expect(screen.getByText('No more solutions.')).toBeInTheDocument();
		expect(dispose).toHaveBeenCalledTimes(1);
	});

	it('keeps progress below existing solutions and preserves selected solution text', () => {
		start();
		send({ type: 'solution', output: 'first' });
		const first = screen.getByLabelText('Solution 1 grid');
		const status = screen.getByRole('status');
		expect(status).toHaveTextContent(
			'Checking whether the solution is unique'
		);
		expect(
			first.compareDocumentPosition(status) &
				Node.DOCUMENT_POSITION_FOLLOWING
		).not.toBe(0);

		const selection = window.getSelection();
		if (!selection) {
			throw new Error('Text selection is unavailable');
		}
		const range = document.createRange();
		range.selectNodeContents(first);
		selection.removeAllRanges();
		selection.addRange(range);

		send({ type: 'solution', output: 'second' });
		fireEvent.click(
			screen.getByRole('button', { name: 'Find next solution' })
		);
		fireEvent.click(
			screen.getByRole('button', { name: 'Find next solution' })
		);
		const second = screen.getByLabelText('Solution 2 grid');
		expect(status).toHaveTextContent('Finding the next solution');
		expect(
			second.compareDocumentPosition(status) &
				Node.DOCUMENT_POSITION_FOLLOWING
		).not.toBe(0);
		expect(screen.getByLabelText('Solution 1 grid')).toBe(first);
		expect(selection.toString()).toBe('first');

		send({ type: 'solution', output: 'third' });
		expect(screen.getByLabelText('Solution 1 grid')).toBe(first);
		expect(selection.toString()).toBe('first');
		selection.removeAllRanges();
	});

	it('proves uniqueness by exhausting the second-solution search', () => {
		start();
		send({ type: 'solution', output: 'only' });
		send({ type: 'terminal', status: 'unsat' });
		expect(
			screen.getByText('This solution is unique.')
		).toBeInTheDocument();
		expect(
			screen.getByRole('button', { name: 'Find next solution' })
		).toBeDisabled();
		expect(dispose).toHaveBeenCalledTimes(1);
	});

	it('distinguishes no solutions from unknown', () => {
		start();
		send({ type: 'terminal', status: 'unsat' });
		expect(
			screen.getByText(/This puzzle has no solutions\./)
		).toBeInTheDocument();
		fireEvent.click(screen.getByRole('button', { name: 'Solve' }));
		send({ type: 'solution', output: 'first' });
		send({ type: 'terminal', status: 'unknown' });
		expect(
			screen.getByText(/could not determine whether/)
		).toBeInTheDocument();
		expect(screen.getByText(/does not prove/)).toBeInTheDocument();
		expect(
			screen.queryByText('This solution is unique.')
		).not.toBeInTheDocument();
	});

	it('cancels the uniqueness probe, preserves output, and ignores stale results', () => {
		start();
		send({ type: 'solution', output: 'first' });
		fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(dispose).toHaveBeenCalledTimes(1);
		expect(
			screen.getByText(/Uniqueness check cancelled/)
		).toBeInTheDocument();
		expect(screen.getByLabelText('Solution 1 grid')).toHaveTextContent(
			'first'
		);
		send({ type: 'solution', output: 'stale' });
		expect(
			screen.queryByLabelText('Solution 2 grid')
		).not.toBeInTheDocument();
		expect(
			screen.getByRole('button', { name: 'Find next solution' })
		).toBeDisabled();
	});

	it('releases the session and clears old output when input changes', () => {
		start();
		send({ type: 'solution', output: 'first' });
		fireEvent.change(screen.getByLabelText('Puzzle text'), {
			target: { value: 'invalid' },
		});
		expect(dispose).toHaveBeenCalledTimes(1);
		expect(
			screen.queryByLabelText('Solution 1 grid')
		).not.toBeInTheDocument();
		send({ type: 'terminal', status: 'unsat' });
		expect(
			screen.queryByText('This solution is unique.')
		).not.toBeInTheDocument();
	});

	it('surfaces parsing and startup errors', () => {
		start();
		const field = screen.getByLabelText('Puzzle text');
		expect(screen.getByRole('status')).toHaveTextContent('Solving...');
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
		send({
			type: 'error',
			stage: 'parse',
			message: 'Invalid Sudoku grid size: 1x1',
		});
		expect(screen.getByRole('alert')).toHaveClass('site-feedback-error');
		expect(field).toHaveAccessibleDescription(
			/Invalid Sudoku grid size: 1x1/
		);
		expect(field).toHaveAttribute('aria-invalid', 'true');
		expect(dispose).toHaveBeenCalledTimes(1);
		vi.mocked(createSolverClient).mockImplementation(() => {
			throw new Error('SharedArrayBuffer unavailable');
		});
		fireEvent.click(screen.getByRole('button', { name: 'Solve' }));
		expect(screen.getByRole('alert')).toHaveTextContent(
			'SharedArrayBuffer unavailable'
		);
		expect(field).not.toHaveAttribute('aria-invalid');
		expect(field).toHaveAttribute('aria-describedby', 'input-help');
	});

	it.each(['unmount', 'pagehide'])('releases the runtime on %s', (action) => {
		const view = start();
		if (action === 'unmount') {
			view.unmount();
		} else {
			fireEvent(window, new Event('pagehide'));
		}
		expect(dispose).toHaveBeenCalledTimes(1);
		if (action === 'pagehide') {
			expect(screen.getByRole('button', { name: 'Solve' })).toBeEnabled();
			expect(
				screen.getByRole('button', { name: 'Find next solution' })
			).toBeDisabled();
		}
	});

	it.each(Object.keys(puzzleTypes))(
		'provides an unauthenticated route for %s',
		(type) => {
			render(
				<MemoryRouter
					initialEntries={[`/solvers/${puzzleRouteName(type)}`]}
				>
					<Routes>
						<Route
							path="/solvers/:puzzleType"
							element={<SolverRoute />}
						/>
					</Routes>
				</MemoryRouter>
			);
			expect(
				screen.getByRole('heading', {
					level: 1,
					name: puzzleTypes[type].name,
				})
			).toBeInTheDocument();
			expect(screen.getByLabelText('Puzzle text')).toBeInTheDocument();
			expect(screen.getByLabelText('Puzzle text')).toHaveAttribute(
				'placeholder',
				`${puzzleTypes[type].inputs[0].parser.example}\n\n(example)`
			);
			expect(screen.getByLabelText('Puzzle text')).toHaveValue('');
			expect(
				screen.getByRole('button', { name: 'Solve' })
			).toBeDisabled();
			const formatInstructions =
				puzzleTypes[type].syntax === 'clue-lists' ||
				puzzleTypes[type].syntax === 'plain-text'
					? ''
					: puzzleTypes[type].syntax === 'double-resolution'
					? ' Enter the puzzle in a doubled-resolution grid. Use "#" for empty faces, "-" for empty horizontal edges, "|" for empty vertical edges, and "·" or "." for empty vertices. Whitespace other than line endings is ignored.'
					: ' Use a dot (".") for an empty position and "#" for dark-square givens where supported. Whitespace other than line endings is ignored. Enclose multi-digit clues in [], (), or {} (for example, [10]). Rows must have equal numbers of cells.';
			expect(
				screen.getByText(
					`${puzzleTypes[type].inputs[0].instructions}${formatInstructions}`
				)
			).toBeInTheDocument();
			expect(
				screen.queryByText(/No login required/)
			).not.toBeInTheDocument();
			expect(prepareSolverWorker).toHaveBeenCalledTimes(1);
			expect(createSolverClient).not.toHaveBeenCalled();
		}
	);

	it.each([
		'ripple-effect',
		'RIPPLE-EFFECT',
		'Ripple%20Effect',
		'ripple effect',
	])('normalizes the %s puzzle route parameter', (routeParam) => {
		render(
			<MemoryRouter initialEntries={[`/solvers/${routeParam}`]}>
				<Routes>
					<Route
						path="/solvers/:puzzleType"
						element={<SolverRoute />}
					/>
				</Routes>
			</MemoryRouter>
		);
		expect(
			screen.getByRole('heading', {
				level: 1,
				name: puzzleTypes['Ripple Effect'].name,
			})
		).toBeInTheDocument();
	});

	it('shows local-solving information immediately and reuses the index warmup for the first solve', () => {
		const schedule = vi
			.fn<(warm: IdleRequestCallback) => number>()
			.mockReturnValue(1);
		vi.stubGlobal('requestIdleCallback', schedule);
		vi.stubGlobal('cancelIdleCallback', vi.fn());
		const idle = {
			start: vi.fn(() => ({ next: vi.fn(), dispose: vi.fn() })),
			dispose: vi.fn(),
		};
		vi.mocked(prepareSolverWorker).mockReturnValueOnce(idle);
		render(
			<MemoryRouter initialEntries={['/solvers']}>
				<Routes>
					<Route path="/solvers" element={<SolverRoute />} />
					<Route
						path="/solvers/:puzzleType"
						element={<SolverRoute />}
					/>
				</Routes>
			</MemoryRouter>
		);
		expect(
			screen.getByText(
				'No login required. Puzzles are solved locally in your browser.'
			)
		).toBeInTheDocument();
		expect(screen.queryByLabelText('Puzzle text')).not.toBeInTheDocument();
		expect(
			screen.getByRole('heading', { name: 'Solutions', level: 2 })
		).toBeInTheDocument();
		expect(prepareSolverWorker).not.toHaveBeenCalled();
		act(() =>
			schedule.mock.calls[0][0]({
				didTimeout: false,
				timeRemaining: () => 10,
			})
		);
		fireEvent.click(screen.getByRole('link', { name: 'Sudoku' }));
		fireEvent.click(screen.getByRole('button', { name: 'Load example' }));
		fireEvent.click(screen.getByRole('button', { name: 'Solve' }));
		expect(prepareSolverWorker).toHaveBeenCalledTimes(1);
		expect(idle.start).toHaveBeenCalledTimes(1);
		expect(createSolverClient).not.toHaveBeenCalled();
		expect(idle.dispose).not.toHaveBeenCalled();
	});

	it('cancels the pending Z3 warmup when leaving the index before idle', () => {
		vi.useFakeTimers();
		try {
			const view = render(
				<MemoryRouter initialEntries={['/solvers']}>
					<SolverRoute />
				</MemoryRouter>
			);
			view.unmount();
			vi.runAllTimers();
			expect(prepareSolverWorker).not.toHaveBeenCalled();
		} finally {
			vi.useRealTimers();
		}
	});

	it('preserves puzzle text across type switches while clearing results and stopping the solver', () => {
		render(
			<MemoryRouter
				initialEntries={[`/solvers/${puzzleRouteName('Sudoku')}`]}
			>
				<Routes>
					<Route
						path="/solvers/:puzzleType"
						element={<SolverRoute />}
					/>
				</Routes>
			</MemoryRouter>
		);
		const text = '1..\n.2.\n..3';
		fireEvent.change(screen.getByLabelText('Puzzle text'), {
			target: { value: text },
		});
		fireEvent.click(screen.getByRole('button', { name: 'Solve' }));
		send({ type: 'solution', output: 'old solution' });
		fireEvent.click(screen.getByRole('link', { name: 'Hashi' }));
		expect(screen.getByLabelText('Puzzle text')).toHaveValue(text);
		expect(
			screen.queryByLabelText('Solution 1 grid')
		).not.toBeInTheDocument();
		expect(dispose).toHaveBeenCalledTimes(1);
		fireEvent.click(screen.getByRole('button', { name: 'Load example' }));
		fireEvent.click(screen.getByRole('link', { name: 'Sudoku' }));
		expect(screen.getByLabelText('Puzzle text')).toHaveValue(
			puzzleTypes.Hashi.inputs[0].parser.example
		);
	});

	it('shows an explanation for unknown puzzle types', () => {
		render(
			<MemoryRouter initialEntries={['/solvers/not-a-puzzle']}>
				<Routes>
					<Route
						path="/solvers/:puzzleType"
						element={<SolverRoute />}
					/>
				</Routes>
			</MemoryRouter>
		);
		expect(screen.getByText(/Unknown puzzle type/)).toBeInTheDocument();
		expect(prepareSolverWorker).not.toHaveBeenCalled();
	});

	it('disposes an unused preloaded worker when the page is hidden or unmounted', () => {
		const idle = { start: createSolverClient, dispose: vi.fn() };
		vi.mocked(prepareSolverWorker).mockReturnValueOnce(idle);
		const view = render(
			<MemoryRouter
				initialEntries={[`/solvers/${puzzleRouteName('Sudoku')}`]}
			>
				<Routes>
					<Route
						path="/solvers/:puzzleType"
						element={<SolverRoute />}
					/>
				</Routes>
			</MemoryRouter>
		);
		fireEvent(window, new Event('pagehide'));
		expect(idle.dispose).toHaveBeenCalledTimes(1);
		view.unmount();
		expect(idle.dispose).toHaveBeenCalledTimes(1);
	});

	it('separates puzzle selection, text input, and solution status', () => {
		render(
			<MemoryRouter
				initialEntries={[`/solvers/${puzzleRouteName('Sudoku')}`]}
			>
				<Routes>
					<Route
						path="/solvers/:puzzleType"
						element={<SolverRoute />}
					/>
				</Routes>
			</MemoryRouter>
		);
		expect(screen.getByRole('complementary')).toContainElement(
			screen.getByLabelText('Search puzzles')
		);
		expect(
			within(
				screen.getByRole('region', { name: 'Sudoku' })
			).getByLabelText('Puzzle text')
		).toBeInTheDocument();
		expect(
			within(screen.getByRole('region', { name: 'Solutions' })).getByRole(
				'status'
			)
		).toHaveTextContent('Enter a puzzle');
	});

	it.each(['/solvers', '/isolated/solvers'])(
		'keeps puzzle menu navigation within %s',
		(base) => {
			render(
				<MemoryRouter initialEntries={[`${base}/masyu`]}>
					<SolverNavigation />
				</MemoryRouter>
			);
			const sudoku = screen.getByRole('link', { name: 'Sudoku' });
			expect(sudoku).toHaveAttribute('href', `${base}/sudoku`);
			fireEvent.click(sudoku);
			expect(screen.getByRole('link', { current: 'page' })).toBe(sudoku);
		}
	);

	it('lists puzzles alphabetically by name, including search results', () => {
		render(
			<MemoryRouter>
				<SolverNavigation />
			</MemoryRouter>
		);
		const names = () =>
			screen.getAllByRole('link').map((link) => link.textContent);
		const allNames = names();
		expect(allNames.length).toBeGreaterThan(0);
		const sortedNames = [...allNames];
		sortedNames.sort((a, b) => a.localeCompare(b));
		expect(allNames).toEqual(sortedNames);
		fireEvent.change(screen.getByLabelText('Search puzzles'), {
			target: { value: 'Masy' },
		});
		expect(names()).toEqual(['Masyu']);
	});

	it('searches the expanded menu and keeps the search when collapsing and reopening', () => {
		render(
			<MemoryRouter
				initialEntries={[`/solvers/${puzzleRouteName('Sudoku')}`]}
			>
				<Routes>
					<Route
						path="/solvers/:puzzleType"
						element={<SolverRoute />}
					/>
				</Routes>
			</MemoryRouter>
		);
		expect(
			screen.getByRole('button', { name: 'Collapse puzzle menu' })
		).toHaveAttribute('aria-expanded', 'true');
		fireEvent.change(screen.getByLabelText('Search puzzles'), {
			target: { value: '  HASHI  ' },
		});

		expect(screen.getByRole('link', { name: 'Hashi' })).toBeInTheDocument();
		expect(
			screen.queryByRole('link', { name: 'Masyu' })
		).not.toBeInTheDocument();
		fireEvent.click(
			screen.getByRole('button', { name: 'Collapse puzzle menu' })
		);
		expect(
			screen.queryByRole('link', { name: 'Hashi' })
		).not.toBeInTheDocument();
		expect(
			screen.getByRole('button', { name: 'Expand puzzle menu' })
		).toHaveAttribute('aria-expanded', 'false');
		fireEvent.click(
			screen.getByRole('button', { name: 'Expand puzzle menu' })
		);
		expect(screen.getByLabelText('Search puzzles')).toHaveValue(
			'  HASHI  '
		);
		fireEvent.change(screen.getByLabelText('Search puzzles'), {
			target: { value: 'not-a-puzzle' },
		});
		expect(screen.getByText(/No matching puzzles/)).toBeInTheDocument();
	});

	it('opens collapsed search from the editor and navigates filtered puzzle links', () => {
		render(
			<MemoryRouter initialEntries={['/solvers/sudoku']}>
				<Routes>
					<Route
						path="/solvers/:puzzleType"
						element={<SolverRoute />}
					/>
				</Routes>
			</MemoryRouter>
		);
		const editor = screen.getByLabelText('Puzzle text');
		const input = screen.getByLabelText<HTMLInputElement>('Search puzzles');
		fireEvent.change(input, { target: { value: 'old' } });
		fireEvent.click(
			screen.getByRole('button', { name: 'Collapse puzzle menu' })
		);
		expect(
			screen.getByRole('button', { name: 'Expand puzzle menu' })
		).toHaveAttribute('title', 'Expand puzzle menu (Ctrl K)');
		expect(fireEvent.keyDown(editor, { key: 'k', ctrlKey: true })).toBe(
			false
		);
		expect(input).toHaveFocus();
		expect([input.selectionStart, input.selectionEnd]).toEqual([0, 3]);
		fireEvent.change(input, { target: { value: 'a' } });
		const [first, second] = within(
			screen.getByRole('navigation', { name: 'Puzzle solvers' })
		).getAllByRole('link');
		expect(input).toHaveAttribute('aria-activedescendant', first.id);
		fireEvent.keyDown(input, { key: 'ArrowDown' });
		expect(input).toHaveAttribute('aria-activedescendant', second.id);
		fireEvent.keyDown(input, { key: 'ArrowUp' });
		expect(input).toHaveAttribute('aria-activedescendant', first.id);
		fireEvent.keyDown(input, { key: 'ArrowDown' });
		expect(input).toHaveFocus();
		fireEvent.keyDown(input, { key: 'Enter' });
		expect(second).toHaveAttribute('aria-current', 'page');
		fireEvent.change(input, { target: { value: 'no matches here' } });
		expect(input).not.toHaveAttribute('aria-activedescendant');
		expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(true);
	});

	it('opens mobile search with Cmd+K and dismisses it on Enter', () => {
		vi.spyOn(window, 'matchMedia').mockReturnValue({
			...window.matchMedia('(max-width: 640px)'),
			matches: true,
		});
		render(
			<MemoryRouter>
				<SolverNavigation />
			</MemoryRouter>
		);
		expect(fireEvent.keyDown(document, { key: 'k', metaKey: true })).toBe(
			false
		);
		const input = screen.getByRole('searchbox');
		expect(input).toHaveFocus();
		fireEvent.change(input, { target: { value: 'Masyu' } });
		fireEvent.keyDown(input, { key: 'Enter' });
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		expect(
			screen.getByRole('button', { name: 'Choose puzzle' })
		).toHaveFocus();
		expect(screen.getByText('Masyu')).toHaveAttribute(
			'aria-current',
			'page'
		);
	});

	it('uses a mobile popover with focus, Escape, outside-click, and selection dismissal', () => {
		const media = window.matchMedia('(max-width: 640px)');
		vi.spyOn(window, 'matchMedia').mockReturnValue({
			...media,
			matches: true,
		});
		render(
			<MemoryRouter
				initialEntries={[`/solvers/${puzzleRouteName('Sudoku')}`]}
			>
				<Routes>
					<Route
						path="/solvers/:puzzleType"
						element={<SolverRoute />}
					/>
				</Routes>
			</MemoryRouter>
		);
		const trigger = screen.getByRole('button', { name: 'Choose puzzle' });
		expect(trigger).toHaveAttribute('aria-expanded', 'false');
		expect(screen.getByLabelText('Search puzzles')).not.toBeVisible();
		fireEvent.click(trigger);
		expect(
			screen.getByRole('dialog', { name: 'Choose a puzzle' })
		).toBeInTheDocument();
		expect(screen.getByLabelText('Search puzzles')).toHaveFocus();
		fireEvent.keyDown(document, { key: 'Escape' });
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		expect(trigger).toHaveFocus();
		fireEvent.click(trigger);
		fireEvent.pointerDown(document.body);
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		fireEvent.click(trigger);
		fireEvent.click(screen.getByRole('link', { name: 'Masyu' }));
		expect(
			screen.getByRole('heading', { name: 'Masyu' })
		).toBeInTheDocument();
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		expect(trigger).toHaveFocus();
	});

	it('closes the mobile popover when keyboard focus moves to the puzzle input', () => {
		const media = window.matchMedia('(max-width: 640px)');
		vi.spyOn(window, 'matchMedia').mockReturnValue({
			...media,
			matches: true,
		});
		render(
			<MemoryRouter>
				<SolverNavigation />
				<input aria-label="Outside input" />
			</MemoryRouter>
		);
		fireEvent.click(screen.getByRole('button', { name: 'Choose puzzle' }));
		fireEvent.blur(screen.getByLabelText('Search puzzles'), {
			relatedTarget: screen.getByLabelText('Outside input'),
		});
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
	});

	it('resizes the columns with the keyboard without clearing the puzzle input', () => {
		render(
			<MemoryRouter
				initialEntries={[`/solvers/${puzzleRouteName('Sudoku')}`]}
			>
				<Routes>
					<Route
						path="/solvers/:puzzleType"
						element={<SolverRoute />}
					/>
				</Routes>
			</MemoryRouter>
		);
		fireEvent.change(screen.getByLabelText('Puzzle text'), {
			target: { value: 'unfinished puzzle' },
		});
		const divider = screen.getByRole('separator', {
			name: 'Resize input and solution columns',
		});
		expect(divider).toHaveAttribute('aria-valuenow', '50');
		fireEvent.keyDown(divider, { key: 'ArrowRight' });
		expect(divider).toHaveAttribute('aria-valuenow', '55');
		expect(
			screen
				.getByRole('main')
				.style.getPropertyValue('--solver-input-share')
		).toBe('55fr');
		fireEvent.keyDown(divider, { key: 'End' });
		fireEvent.keyDown(divider, { key: 'ArrowRight' });
		expect(divider).toHaveAttribute('aria-valuenow', '75');
		fireEvent.keyDown(divider, { key: 'Home' });
		fireEvent.keyDown(divider, { key: 'ArrowLeft' });
		expect(divider).toHaveAttribute('aria-valuenow', '25');
		expect(screen.getByLabelText('Puzzle text')).toHaveValue(
			'unfinished puzzle'
		);
		expect(createSolverClient).not.toHaveBeenCalled();
	});

	it('keeps an active solver session when the divider moves', () => {
		render(
			<MemoryRouter
				initialEntries={[`/solvers/${puzzleRouteName('Sudoku')}`]}
			>
				<Routes>
					<Route
						path="/solvers/:puzzleType"
						element={<SolverRoute />}
					/>
				</Routes>
			</MemoryRouter>
		);
		fireEvent.click(screen.getByRole('button', { name: 'Load example' }));
		fireEvent.click(screen.getByRole('button', { name: 'Solve' }));
		fireEvent.keyDown(screen.getByRole('separator'), { key: 'ArrowLeft' });
		expect(createSolverClient).toHaveBeenCalledTimes(1);
		expect(dispose).not.toHaveBeenCalled();
		send({ type: 'solution', output: 'still solving' });
		expect(screen.getByLabelText('Solution 1 grid')).toHaveTextContent(
			'still solving'
		);
		expect(screen.getByLabelText('Puzzle text')).toHaveValue(
			puzzleTypes.Sudoku.inputs[0].parser.example
		);
	});
});
