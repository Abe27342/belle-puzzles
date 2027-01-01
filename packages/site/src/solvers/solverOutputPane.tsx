import * as React from 'react';
import type { GridType } from '@belle-puzzles/solver';
import { ErrorMessage } from '../components/errorMessage';
import { useAppDispatch } from '../store/hooks';
import {
	setSolutionFormat,
	type SolutionFormat,
} from '../store/solutionFormat';
import type { SolverSession, SolverDiagnostic } from './solverSession';
import { SolutionContent, type Preview } from './solutionView';

const outcomeLabels = {
	unsatisfiable:
		'This puzzle has no solutions. Check that the clues are correct and do not contradict each other.',
	unknown:
		'The solver returned unknown. This does not prove that no further solutions exist.',
	cancelled:
		'Solving cancelled. Displayed solutions are preserved; solve again to start a new session.',
	exhausted: 'No more solutions.',
	unique: '',
};

const uniquenessLabels: Record<SolverSession['uniqueness'], string> = {
	unchecked: '',
	checking: 'Checking whether the solution is unique...',
	unique: 'This solution is unique.',
	multiple: '',
	unknown: 'The solver could not determine whether this solution is unique.',
	cancelled: 'Uniqueness check cancelled; uniqueness is not known.',
};

function ElapsedText() {
	const [elapsedSeconds, setElapsedSeconds] = React.useState(0);
	React.useEffect(() => {
		const startedAt = Date.now();
		const interval = window.setInterval(() => {
			setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
		}, 1000);
		return () => window.clearInterval(interval);
	}, []);
	return (
		<>
			({elapsedSeconds} {elapsedSeconds === 1 ? 'second' : 'seconds'}{' '}
			elapsed)
		</>
	);
}

function PreferredFormatSelector({ format }: { format: SolutionFormat }) {
	const dispatch = useAppDispatch();
	return (
		<div className="solver-solution-controls">
			<fieldset>
				<legend>Solution format</legend>
				{(['text', 'diagram'] as const).map((value) => (
					<label key={value}>
						<input
							type="radio"
							name="solution-format"
							checked={format === value}
							onChange={() => dispatch(setSolutionFormat(value))}
						/>{' '}
						{value === 'text' ? 'Text' : 'Diagram (Penpa)'}
					</label>
				))}
			</fieldset>
		</div>
	);
}

type StatusProps = { state: SolverSession; error?: SolverDiagnostic };

function SolverStatus({ state, error }: StatusProps) {
	const { phase, uniqueness, solutions } = state;
	const message = state.phase === 'done' ? outcomeLabels[state.outcome] : '';
	return (
		<div role="status" aria-live="polite">
			{phase === 'idle' &&
				solutions.length === 0 &&
				!message &&
				!error && (
					<p>Enter a puzzle and choose Solve to see its solutions.</p>
				)}
			{phase === 'first' && (
				<p>
					Solving... <ElapsedText key={phase} />
				</p>
			)}
			{phase === 'next' && (
				<p>
					Finding the next solution... <ElapsedText key={phase} />
				</p>
			)}
			{uniquenessLabels[uniqueness] && (
				<p>
					{uniquenessLabels[uniqueness]}
					{phase === 'uniqueness' && (
						<>
							{' '}
							<ElapsedText key={phase} />
						</>
					)}
				</p>
			)}
			{message && <p>{message}</p>}
		</div>
	);
}

export function SolverOutputPane({
	state,
	format,
	diagrams,
	plainText,
	gridType,
	error,
	hasPreviewParser,
	preview,
	next,
}: StatusProps & {
	format: SolutionFormat;
	diagrams: boolean;
	plainText: boolean;
	gridType?: GridType;
	hasPreviewParser: boolean;
	preview?: Preview;
	next: () => void;
}) {
	const { phase, solutions, uniqueness } = state;
	const exhausted = state.phase === 'done' && state.outcome === 'exhausted';
	return (
		<section
			id="solver-output-pane"
			className="solver-output"
			aria-labelledby="solutions-title"
		>
			<h2 id="solutions-title">Solutions</h2>
			<div>
				{diagrams &&
					(solutions.length === 0 ||
						solutions.some((s) => s.scene)) && (
						<PreferredFormatSelector format={format} />
					)}
				<SolutionContent
					key={gridType}
					solutions={solutions}
					format={format}
					plainText={plainText}
					preview={preview}
				/>
				{uniqueness === 'multiple' && !exhausted && (
					<p className="solver-solution-more">
						This puzzle has multiple solutions.{' '}
						<button
							type="button"
							className="solver-next-link"
							aria-label="Find another solution"
							disabled={phase !== 'ready'}
							onClick={next}
						>
							Find next...
						</button>
					</p>
				)}
			</div>
			<SolverStatus state={state} error={error} />
			{error && (
				<ErrorMessage id="solver-error">
					{(plainText || hasPreviewParser) && error.invalidInput ? (
						<samp className="solver-parse-diagnostic">
							{error.message}
						</samp>
					) : (
						error.message
					)}
				</ErrorMessage>
			)}
		</section>
	);
}
