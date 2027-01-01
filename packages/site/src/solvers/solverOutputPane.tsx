import * as React from 'react';
import type { Session } from './useSolverSession';
import type { PuzzleEditorModel } from './usePuzzleEditor';
import { ErrorMessage } from '../components/errorMessage';
import { useAppDispatch } from '../store/hooks';
import {
	setSolutionFormat,
	type SolutionFormat,
} from '../store/solutionFormat';
import type { SolverSession, SolverDiagnostic } from './solverSession';
import { SolutionContent, type Preview } from './solutionView';

const messages: Partial<Record<SolverSession['phase'], string>> = {
	first: 'Solving...',
	next: 'Finding the next solution...',
	uniqueness: 'Checking whether the solution is unique...',
	unsatisfiable:
		'This puzzle has no solutions. Check that the clues are correct and do not contradict each other.',
	unknown:
		'The solver returned unknown. This does not prove that no further solutions exist.',
	cancelled:
		'Solving cancelled. Displayed solutions are preserved; solve again to start a new session.',
	exhausted: 'No more solutions.',
	unique: 'This solution is unique.',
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

type StatusProps = { session: Session; error?: SolverDiagnostic };

function SolverStatus({ session: { state, busy }, error }: StatusProps) {
	const { phase, solutions } = state;
	const message = messages[phase];
	return (
		<div role="status" aria-live="polite">
			{(phase === 'idle' || phase === 'hidden') &&
				solutions.length === 0 &&
				!error && (
					<p>Enter a puzzle and choose Solve to see its solutions.</p>
				)}
			{'interrupted' in state && state.interrupted === 'uniqueness' && (
				<p>
					{phase === 'cancelled' || phase === 'hidden'
						? 'Uniqueness check cancelled; uniqueness is not known.'
						: 'The solver could not determine whether this solution is unique.'}
				</p>
			)}
			{message && (
				<p>
					{message}
					{busy && (
						<>
							{' '}
							<ElapsedText key={phase} />
						</>
					)}
				</p>
			)}
		</div>
	);
}

export function SolverOutputPane({
	session,
	editor,
	format,
	error,
	preview,
}: StatusProps & {
	editor: PuzzleEditorModel;
	format: SolutionFormat;
	preview?: Preview;
}) {
	const { state, next, canAdvance } = session;
	const { solutions } = state;
	const search = 'interrupted' in state ? state.interrupted : state.phase;
	const plainText = editor.definition.syntax === 'plain-text';
	return (
		<section
			id="solver-output-pane"
			className="solver-output"
			aria-labelledby="solutions-title"
		>
			<h2 id="solutions-title">Solutions</h2>
			<div>
				{editor.definition.diagrams &&
					(solutions.length === 0 ||
						solutions.some((s) => s.scene)) && (
						<PreferredFormatSelector format={format} />
					)}
				<SolutionContent
					key={editor.gridType}
					solutions={solutions}
					format={format}
					plainText={plainText}
					preview={preview}
				/>
				{(search === 'ready' || search === 'next') && (
					<p className="solver-solution-more">
						This puzzle has multiple solutions.{' '}
						<button
							type="button"
							className="solver-next-link"
							aria-label="Find another solution"
							disabled={!canAdvance}
							onClick={next}
						>
							Find next...
						</button>
					</p>
				)}
			</div>
			<SolverStatus session={session} error={error} />
			{error && (
				<ErrorMessage id="solver-error">
					{(plainText || editor.parser.preview) &&
					error.invalidInput ? (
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
