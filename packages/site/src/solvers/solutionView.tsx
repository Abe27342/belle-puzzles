import * as React from 'react';
import type { PuzzleScene } from '@belle-puzzles/solver';
import type { SolverSolution } from './protocol';

function Diagram({ scene, label }: { scene: PuzzleScene; label: string }) {
	const [url, setUrl] = React.useState('');
	const [failed, setFailed] = React.useState(false);
	const [attempt, setAttempt] = React.useState(0);
	React.useEffect(() => {
		let cancelled = false;
		let objectUrl: string;
		setFailed(false);
		setUrl('');
		async function render() {
			try {
				const { renderPenpaScene } = await import('./penpaRenderer');
				if (cancelled) return;
				const png = await renderPenpaScene(scene);
				if (cancelled) return;
				objectUrl = URL.createObjectURL(png);
				setUrl(objectUrl);
			} catch {
				if (!cancelled) setFailed(true);
			}
		}
		void render();
		return () => {
			cancelled = true;
			if (objectUrl) URL.revokeObjectURL(objectUrl);
		};
	}, [scene, attempt]);
	if (failed) {
		return (
			<p role="alert">
				Diagram unavailable. The text solution is still available.{' '}
				<button type="button" onClick={() => setAttempt(attempt + 1)}>
					Retry diagram
				</button>
			</p>
		);
	}
	return url ? (
		<img className="solver-diagram" src={url} alt={`${label} diagram`} />
	) : (
		<p role="status">Rendering diagram…</p>
	);
}

export function SolutionView({
	number,
	solution: { output, scene },
}: {
	number: number;
	solution: SolverSolution;
}) {
	const label = `Solution ${number}`;
	const id = React.useId();
	// Mount on the first diagram request, then keep the cached image through toggles.
	const [view, setView] = React.useState<'initial' | 'diagram' | 'text'>(
		'initial'
	);
	const [copyMessage, setCopyMessage] = React.useState('');
	const diagram = view === 'diagram';
	return (
		<article aria-labelledby={id}>
			<h3 id={id}>{label}</h3>
			<div className="solver-solution-controls">
				{scene && (
					<fieldset>
						<legend className="solver-visually-hidden">
							{label} display
						</legend>
						<label>
							<input
								type="radio"
								name={id}
								checked={!diagram}
								onChange={() => setView('text')}
							/>{' '}
							Text
						</label>
						<label>
							<input
								type="radio"
								name={id}
								checked={diagram}
								onChange={() => setView('diagram')}
							/>{' '}
							Diagram (Penpa)
						</label>
					</fieldset>
				)}
				<button
					type="button"
					onClick={async () => {
						try {
							await navigator.clipboard.writeText(output);
							setCopyMessage('Solution text copied.');
						} catch {
							setCopyMessage(
								'Unable to copy. Select the solution text and copy it manually.'
							);
						}
					}}
				>
					Copy text
				</button>
				<span aria-live="polite">{copyMessage}</span>
			</div>
			{!diagram && <pre aria-label={`${label} grid`}>{output}</pre>}
			{scene && view !== 'initial' && (
				<div hidden={!diagram}>
					<Diagram scene={scene} label={label} />
				</div>
			)}
		</article>
	);
}
