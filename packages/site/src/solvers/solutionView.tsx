import * as React from 'react';
import type { PuzzleScene } from '@belle-puzzles/solver';
import type { SolverSolution } from './protocol';
import type { SolutionFormat } from '../store/solutionFormat';
import { ErrorMessage } from '../components/errorMessage';
import { renderPenpaScene } from './penpaRenderer';
import { copyConfirmationMs, copyConfirmationStyle } from './copyConfirmation';

export function Diagram({
	scene,
	label,
	preview = false,
}: {
	scene: PuzzleScene;
	label: string;
	preview?: boolean;
}) {
	const errorId = React.useId();
	const [image, setImage] = React.useState<{
		src: string;
		width: number;
		height: number;
	}>();
	const [failed, setFailed] = React.useState(false);
	const [attempt, setAttempt] = React.useState(0);
	React.useEffect(() => {
		let cancelled = false;
		let objectUrl: string;
		setFailed(false);
		setImage(undefined);
		async function render() {
			try {
				const { png, width, height } = await renderPenpaScene(scene);
				if (cancelled) {
					return;
				}
				objectUrl = URL.createObjectURL(png);
				setImage({ src: objectUrl, width, height });
			} catch {
				if (!cancelled) {
					setFailed(true);
				}
			}
		}
		void render();
		return () => {
			cancelled = true;
			if (objectUrl) {
				URL.revokeObjectURL(objectUrl);
			}
		};
	}, [scene, attempt]);
	if (failed) {
		return (
			<>
				<ErrorMessage id={errorId}>
					{preview
						? 'Preview unavailable.'
						: `Diagram unavailable for ${label}. Choose Text to read the solution, or retry the diagram.`}
				</ErrorMessage>
				<button
					type="button"
					aria-describedby={errorId}
					onClick={() => setAttempt(attempt + 1)}
				>
					Retry diagram
				</button>
			</>
		);
	}
	return image ? (
		<img className="solver-diagram" {...image} alt={`${label} diagram`} />
	) : (
		<p role="status">Rendering diagram…</p>
	);
}

export function SolutionView({
	number,
	solution: { output, scene },
	format,
	plainText,
}: {
	number: number;
	solution: SolverSolution;
	format: SolutionFormat;
	plainText: boolean;
}) {
	const label = `Solution ${number}`;
	const id = React.useId();
	// Mount on the first diagram request, then keep the cached image through toggles.
	const diagram = !!scene && format === 'diagram';
	const [requested, setRequested] = React.useState(diagram);
	React.useEffect(() => {
		if (diagram) {
			setRequested(true);
		}
	}, [diagram]);
	const [copyNotice, setCopyNotice] = React.useState<
		'failed' | { sequence: number }
	>();
	React.useEffect(() => {
		if (!copyNotice || copyNotice === 'failed') {
			return;
		}
		const timer = window.setTimeout(
			() => setCopyNotice(undefined),
			copyConfirmationMs
		);
		return () => window.clearTimeout(timer);
	}, [copyNotice]);
	return (
		<article aria-labelledby={id}>
			<div className="solver-solution-controls">
				<h3 id={id}>{label}</h3>
				<button
					type="button"
					className="solver-copy-icon"
					aria-label="Copy text"
					aria-describedby={
						copyNotice === 'failed' ? `${id}-copy` : undefined
					}
					title={`Copy ${label.toLowerCase()} as text`}
					onClick={async () => {
						try {
							await navigator.clipboard.writeText(output);
							setCopyNotice((previous) => ({
								sequence:
									previous && previous !== 'failed'
										? previous.sequence + 1
										: 1,
							}));
						} catch {
							setCopyNotice('failed');
						}
					}}
				>
					<svg
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						strokeWidth="2"
						aria-hidden="true"
					>
						<rect x="8" y="8" width="13" height="13" rx="2" />
						<path d="M16 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v10a1 1 0 0 0 1 1h1" />
					</svg>
				</button>
				<span aria-live="polite" id={`${id}-copy`}>
					{copyNotice === 'failed' ? (
						<span className="site-feedback-error">
							Unable to copy. {diagram && 'Choose Text first. '}
							Select the solution text and copy it manually.
						</span>
					) : (
						copyNotice && (
							<span
								className="solver-copy-confirmation"
								style={copyConfirmationStyle}
								key={copyNotice.sequence}
							>
								Solution text copied.
							</span>
						)
					)}
				</span>
			</div>
			{!diagram && (
				<pre aria-label={`${label} ${plainText ? 'text' : 'grid'}`}>
					{output}
				</pre>
			)}
			{scene && (diagram || requested) && (
				<div hidden={!diagram}>
					<Diagram scene={scene} label={label} />
				</div>
			)}
		</article>
	);
}
