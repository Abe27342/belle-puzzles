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
	preview,
	onSettled,
}: {
	scene?: PuzzleScene;
	label: string;
	preview?: { invalid: boolean; preparingSolution: boolean };
	onSettled?: () => void;
}) {
	const errorId = React.useId();
	const [image, setImage] = React.useState<{
		scene: PuzzleScene;
		src: string;
		width: number;
		height: number;
	}>();
	const [failed, setFailed] = React.useState(false);
	const [attempt, setAttempt] = React.useState(0);
	// The displayed URL belongs to the image, not the render that produced it.
	React.useEffect(() => {
		if (image) {
			return () => URL.revokeObjectURL(image.src);
		}
	}, [image]);
	React.useEffect(() => {
		let cancelled = false;
		setFailed(false);
		if (!scene) {
			return;
		}
		async function render(scene: PuzzleScene) {
			let objectUrl: string | undefined;
			try {
				const { png, width, height } = await renderPenpaScene(scene);
				if (cancelled) {
					return;
				}
				objectUrl = URL.createObjectURL(png);
				const next = new Image();
				next.src = objectUrl;
				await next.decode?.();
				if (cancelled) {
					URL.revokeObjectURL(objectUrl);
					return;
				}
				setImage({ scene, src: objectUrl, width, height });
			} catch {
				if (objectUrl) {
					URL.revokeObjectURL(objectUrl);
				}
				if (!cancelled) {
					setFailed(true);
				}
			}
			if (!cancelled) {
				onSettled?.();
			}
		}
		void render(scene);
		return () => {
			cancelled = true;
		};
	}, [scene, attempt, onSettled]);
	const stale = preview?.invalid || failed;
	const pending = !stale && (!image || (!!scene && image.scene !== scene));
	const [showProgress, setShowProgress] = React.useState(false);
	React.useEffect(() => {
		if (!pending && !preview?.preparingSolution) {
			setShowProgress(false);
			return;
		}
		const timer = window.setTimeout(() => setShowProgress(true), 200);
		return () => window.clearTimeout(timer);
	}, [pending, preview?.preparingSolution]);
	let status = '';
	if (stale && image) {
		status = 'Preview out of date';
	} else if (showProgress && preview?.preparingSolution) {
		status = 'Preparing solution…';
	} else if (showProgress && pending) {
		status = image ? 'Updating…' : 'Preparing preview…';
	}
	return (
		<>
			{preview && (
				<div className="solver-solution-controls solver-preview-heading">
					<h3>{label}</h3>
					<small role="status">{status}</small>
				</div>
			)}
			{image ? (
				<img
					className="solver-diagram"
					src={image.src}
					width={image.width}
					height={image.height}
					alt={`${label} diagram`}
				/>
			) : preview ? (
				<div className="solver-preview-placeholder" />
			) : (
				!failed &&
				showProgress && <p role="status">Rendering diagram…</p>
			)}
			{failed && (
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
			)}
		</>
	);
}

export function SolutionView({
	number,
	solution: { output, scene },
	format,
	plainText,
	waitForDiagram,
	onDiagramSettled,
}: {
	number: number;
	solution: SolverSolution;
	format: SolutionFormat;
	plainText: boolean;
	waitForDiagram?: boolean;
	onDiagramSettled?: () => void;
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
		<article aria-labelledby={id} hidden={waitForDiagram}>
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
					<Diagram
						scene={scene}
						label={label}
						onSettled={onDiagramSettled}
					/>
				</div>
			)}
		</article>
	);
}
