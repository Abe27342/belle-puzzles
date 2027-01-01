import * as React from 'react';
import type { PuzzleScene } from '@belle-puzzles/solver';
import type { SolverSolution } from './protocol';
import type { SolutionFormat } from '../store/solutionFormat';
import { ErrorMessage } from '../components/errorMessage';
import {
	useDiagram,
	type DiagramState,
	type DiagramImage as DecodedImage,
} from './useDiagram';
import { useDelayedVisibility } from './timing';
import { copyConfirmationMs, copyConfirmationStyle } from './copyConfirmation';

function DiagramImage({
	image,
	label,
}: {
	image: DecodedImage;
	label: string;
}) {
	return (
		<img className="solver-diagram" {...image} alt={`${label} diagram`} />
	);
}

function DiagramError({
	children,
	retry,
}: {
	children: React.ReactNode;
	retry: () => void;
}) {
	const errorId = React.useId();
	return (
		<>
			<ErrorMessage id={errorId}>{children}</ErrorMessage>
			<button type="button" aria-describedby={errorId} onClick={retry}>
				Retry diagram
			</button>
		</>
	);
}

type Preview = { scene?: PuzzleScene; invalid: boolean };

function PuzzlePreview({
	diagram,
	invalid,
	preparingSolution,
}: {
	diagram: DiagramState;
	invalid: boolean;
	preparingSolution: boolean;
}) {
	const { image } = diagram;
	const stale = invalid || diagram.status === 'failed';
	const pending = !stale && (!image || diagram.status === 'rendering');
	const showProgress = useDelayedVisibility(
		pending || preparingSolution,
		200
	);
	const showSkeleton = !image && pending && showProgress;
	let status = '';
	if (stale && image) {
		status = 'Preview out of date';
	} else if (showProgress && preparingSolution) {
		status = 'Preparing solution…';
	} else if (showProgress && pending) {
		status = image ? 'Updating…' : 'Preparing preview…';
	}
	return (
		<>
			<div className="solver-solution-controls solver-preview-heading">
				<h3>Puzzle preview</h3>
				<small
					role="status"
					className={
						showSkeleton ? 'solver-visually-hidden' : undefined
					}
				>
					{status}
				</small>
			</div>
			{image ? (
				<DiagramImage image={image} label="Puzzle preview" />
			) : pending ? (
				<div className="solver-preview-placeholder" aria-hidden="true">
					{showSkeleton && (
						<div className="solver-skeleton-preview" />
					)}
				</div>
			) : null}
			{diagram.status === 'failed' && (
				<DiagramError retry={diagram.retry}>
					Preview unavailable.
				</DiagramError>
			)}
		</>
	);
}

function SolutionDiagram({
	diagram,
	label,
}: {
	diagram: DiagramState;
	label: string;
}) {
	const loading = useDelayedVisibility(diagram.status === 'rendering', 200);
	if (diagram.status === 'failed') {
		return (
			<DiagramError retry={diagram.retry}>
				Diagram unavailable for {label}. Choose Text to read the
				solution, or retry the diagram.
			</DiagramError>
		);
	}
	if (diagram.status === 'ready') {
		return <DiagramImage image={diagram.image} label={label} />;
	}
	return loading ? <p role="status">Rendering diagram…</p> : null;
}

type OutputProps = { format: SolutionFormat; plainText: boolean };

export function SolverOutput({
	solutions,
	preview,
	...props
}: OutputProps & { solutions: SolverSolution[]; preview?: Preview }) {
	const first = solutions[0];
	const diagram = useSolutionDiagram(first?.scene, props.format);
	const keepPreview =
		!!preview && (!first || diagram?.status === 'rendering');
	const draft = useDiagram(preview?.scene, keepPreview);
	if (preview && keepPreview && (!first || draft.image)) {
		return (
			<PuzzlePreview
				diagram={draft}
				invalid={preview.invalid}
				preparingSolution={!!first}
			/>
		);
	}
	return (
		<>
			{first && (
				<SolutionView
					number={1}
					solution={first}
					diagram={diagram}
					plainText={props.plainText}
				/>
			)}
			{solutions.slice(1).map((solution, index) => (
				<AdditionalSolution
					key={index}
					number={index + 2}
					solution={solution}
					{...props}
				/>
			))}
		</>
	);
}

function useSolutionDiagram(
	scene: PuzzleScene | undefined,
	format: SolutionFormat
) {
	// Start lazily, then keep the request alive across format switches.
	const [requested, setRequested] = React.useState<PuzzleScene>();
	const show = format === 'diagram' && !!scene;
	React.useEffect(() => {
		if (show || !scene) {
			setRequested(scene);
		}
	}, [show, scene]);
	const diagram = useDiagram(show || requested === scene ? scene : undefined);
	return show ? diagram : undefined;
}

function AdditionalSolution({
	format,
	...props
}: OutputProps & { solution: SolverSolution; number: number }) {
	const diagram = useSolutionDiagram(props.solution.scene, format);
	return <SolutionView {...props} diagram={diagram} />;
}

function SolutionView({
	number,
	solution: { output },
	diagram,
	plainText,
}: {
	number: number;
	solution: SolverSolution;
	diagram?: DiagramState;
	plainText: boolean;
}) {
	const label = `Solution ${number}`;
	const id = React.useId();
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
			{diagram ? (
				<SolutionDiagram diagram={diagram} label={label} />
			) : (
				<pre aria-label={`${label} ${plainText ? 'text' : 'grid'}`}>
					{output}
				</pre>
			)}
		</article>
	);
}
