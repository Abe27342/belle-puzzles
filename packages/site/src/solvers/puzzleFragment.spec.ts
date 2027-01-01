import { expect, it } from 'vitest';
import { decodePuzzleFragment, encodePuzzleFragment } from './puzzleFragment';

it.each(['square', 'hexagonal', 'triangular', undefined] as const)(
	'round trips %s input without normalizing puzzle text',
	(gridType) => {
		const draft = { gridType, text: '  # % + \u00b7\r\n  \n' };
		const hash = encodePuzzleFragment(draft);
		expect(decodePuzzleFragment(hash, [{ geometry: gridType }])).toEqual(
			draft
		);
	}
);

it('accepts legacy square links and ignores unsupported geometries', () => {
	const inputs = [{ geometry: 'hexagonal' }, { geometry: 'square' }] as const;
	expect(decodePuzzleFragment('#grid=v1.text.1%202', inputs)).toEqual({
		gridType: 'square',
		text: '1 2',
	});
	expect(
		decodePuzzleFragment('#grid=v2.triangular.1', inputs)
	).toBeUndefined();
});

it('reports malformed encodings to the editor', () => {
	expect(() => decodePuzzleFragment('#grid=v1.text.%xx', [{}])).toThrow(
		URIError
	);
});
