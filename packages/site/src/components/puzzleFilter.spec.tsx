import * as React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PuzzleFilter } from './puzzleFilter';

describe('PuzzleFilter', () => {
	const props = { value: '  Masyu ', onChange: () => {} };
	const shortcut = { key: 'k', ctrlKey: true };

	it('passes the unmodified query to its owner and renders the supplied value', () => {
		const onChange = vi.fn();
		render(<PuzzleFilter {...props} onChange={onChange} />);
		const input = screen.getByRole('searchbox', { name: 'Search puzzles' });
		fireEvent.change(input, { target: { value: '  HASHI  ' } });
		expect(onChange).toHaveBeenCalledWith('  HASHI  ');
		expect(input).toHaveValue(props.value);
	});

	it.each([{ ctrlKey: true }, { metaKey: true }])(
		'focuses and selects the entire query with %o + K',
		(modifier) => {
			render(<PuzzleFilter {...props} shortcutEnabled />);
			const input =
				screen.getByLabelText<HTMLInputElement>('Search puzzles');
			expect(
				screen.queryByText(/Ctrl K|\u2318 K/)
			).not.toBeInTheDocument();
			expect(fireEvent.keyDown(document, { key: 'k', ...modifier })).toBe(
				false
			);
			expect(input).toHaveFocus();
			expect([input.selectionStart, input.selectionEnd]).toEqual([
				0,
				props.value.length,
			]);
		}
	);

	it.each([
		['MacIntel', '\u2318 K'],
		['Win32', 'Ctrl K'],
	])('shows the shortcut for %s in an empty field', (platform, label) => {
		const platformSpy = vi
			.spyOn(navigator, 'platform', 'get')
			.mockReturnValue(platform);
		try {
			render(<PuzzleFilter {...props} value="" shortcutEnabled />);
			expect(screen.getByText(label)).toBeVisible();
		} finally {
			platformSpy.mockRestore();
		}
	});

	it.each([
		{ key: 'k' },
		{ ...shortcut, altKey: true },
		{ ...shortcut, shiftKey: true },
		{ ...shortcut, metaKey: true },
		{ ...shortcut, key: 'j' },
		{ ...shortcut, isComposing: true },
		{ ...shortcut, keyCode: 229 },
	])('ignores %o without canceling the event', (keys) => {
		render(<PuzzleFilter {...props} shortcutEnabled />);
		expect(fireEvent.keyDown(document, keys)).toBe(true);
		expect(screen.getByRole('searchbox')).not.toHaveFocus();
	});

	it('respects a shortcut already handled by the focused control', () => {
		render(
			<>
				<button onKeyDown={(event) => event.preventDefault()}>
					Edit
				</button>
				<PuzzleFilter {...props} shortcutEnabled />
			</>
		);
		const button = screen.getByRole('button');
		button.focus();
		fireEvent.keyDown(button, shortcut);
		expect(button).toHaveFocus();
	});

	it('does not cancel the shortcut when the filter is unavailable', () => {
		const { rerender } = render(<PuzzleFilter {...props} value="" />);
		expect(fireEvent.keyDown(document, shortcut)).toBe(true);
		expect(screen.queryByText(/Ctrl K|\u2318 K/)).not.toBeInTheDocument();
		rerender(
			<div hidden>
				<PuzzleFilter {...props} shortcutEnabled />
			</div>
		);
		expect(fireEvent.keyDown(document, shortcut)).toBe(true);
		rerender(
			<fieldset disabled>
				<PuzzleFilter {...props} shortcutEnabled />
			</fieldset>
		);
		expect(fireEvent.keyDown(document, shortcut)).toBe(true);
	});

	it('removes the active listener when disabled or unmounted', () => {
		const add = vi.spyOn(document, 'addEventListener');
		const remove = vi.spyOn(document, 'removeEventListener');
		try {
			const { rerender, unmount } = render(
				<PuzzleFilter {...props} shortcutEnabled />
			);
			const listener = () =>
				add.mock.calls
					.filter(([type]) => type === 'keydown')
					.at(-1)?.[1];
			const first = listener();
			rerender(<PuzzleFilter {...props} shortcutEnabled={false} />);
			expect(remove).toHaveBeenCalledWith('keydown', first);
			expect(fireEvent.keyDown(document, shortcut)).toBe(true);
			rerender(<PuzzleFilter {...props} shortcutEnabled />);
			const second = listener();
			unmount();
			expect(remove).toHaveBeenCalledWith('keydown', second);
			expect(fireEvent.keyDown(document, shortcut)).toBe(true);
		} finally {
			add.mockRestore();
			remove.mockRestore();
		}
	});
});
