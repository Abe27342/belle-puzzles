import * as React from 'react';
import { createLocalStorageSetting } from '../../useLocalStorage';
import './showSolvedPuzzles.css';

const { useValue: useShowSolvedPuzzles, set: setShowSolvedPuzzles } =
	createLocalStorageSetting(
		'belle.hunt.showSolvedPuzzles',
		(saved) => saved !== 'false',
		String
	);

export { useShowSolvedPuzzles };

export function ShowSolvedPuzzles({ checked }: { checked: boolean }) {
	return (
		<label className="hunt-show-solved">
			<input
				type="checkbox"
				checked={checked}
				onChange={(event) =>
					setShowSolvedPuzzles(event.currentTarget.checked)
				}
			/>
			Show solved puzzles
		</label>
	);
}
