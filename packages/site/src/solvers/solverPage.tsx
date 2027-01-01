import * as React from 'react';
import { NavLink, useLocation, useParams } from 'react-router-dom';
import {
	puzzleInput,
	isPuzzleType,
	puzzleTypes,
	type GridType,
} from '@belle-puzzles/solver';
import {
	createSolverClient,
	prepareSolverWorker,
	type PreparedSolverWorker,
	type SolverClient,
} from './client';
import { errorMessage, formatSolverError } from './errors';
import { GridHelp, GridToolbar, useGridPreview } from './gridInput';
import { SolverDivider } from './solverDivider';
import { EmptyGridGenerator } from './emptyGridGenerator';
import { Diagram, SolutionView } from './solutionView';
import { gridPrefix, SharePuzzle } from './sharePuzzle';
import { preparePenpaRenderer } from './penpaRenderer';
import { scheduleIdle } from './scheduleIdle';
import { PuzzleFilter } from '../components/puzzleFilter';
import { ErrorMessage } from '../components/errorMessage';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { useMediaQuery } from '../useMediaQuery';
import {
	setSolutionFormat,
	type SolutionFormat,
} from '../store/solutionFormat';
import type { SolverResponse, SolverSolution } from './protocol';
import { puzzleRouteName, puzzleTypeFromRouteParam } from './routes';
import {
	isIsolatedSolverPath,
	isolatedSolverPath,
	solverHomePath,
} from './solverPaths';
import './solvers.css';

type Phase = 'idle' | 'first' | 'uniqueness' | 'ready' | 'next' | 'done';
type Uniqueness =
	| 'unchecked'
	| 'checking'
	| 'unique'
	| 'multiple'
	| 'unknown'
	| 'cancelled';

const uniquenessLabels: Record<Uniqueness, string> = {
	unchecked: '',
	checking: 'Checking whether the solution is unique...',
	unique: 'This solution is unique.',
	multiple: '',
	unknown: 'The solver could not determine whether this solution is unique.',
	cancelled: 'Uniqueness check cancelled; uniqueness is not known.',
};

export function SolverNavigation() {
	const menuPath = isIsolatedSolverPath(useLocation().pathname)
		? isolatedSolverPath(solverHomePath)
		: solverHomePath;
	const [expanded, setExpanded] = React.useState(true);
	const mobile = useMediaQuery('(max-width: 640px)');
	const [mobileOpen, setMobileOpen] = React.useState(false);
	const [search, setSearch] = React.useState('');
	const menu = React.useRef<HTMLElement>(null);
	const trigger = React.useRef<HTMLButtonElement>(null);
	const searchInput = React.useRef<HTMLInputElement>(null);
	React.useEffect(() => {
		if (!mobile) {
			setMobileOpen(false);
		}
	}, [mobile]);
	React.useEffect(() => {
		if (!mobile || !mobileOpen) {
			return;
		}
		searchInput.current?.focus();
		const onPointerDown = (event: PointerEvent) => {
			if (
				event.target instanceof Node &&
				!menu.current?.contains(event.target)
			) {
				setMobileOpen(false);
			}
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				setMobileOpen(false);
				trigger.current?.focus();
			}
		};
		document.addEventListener('pointerdown', onPointerDown);
		document.addEventListener('keydown', onKeyDown);
		return () => {
			document.removeEventListener('pointerdown', onPointerDown);
			document.removeEventListener('keydown', onKeyDown);
		};
	}, [mobile, mobileOpen]);
	const open = mobile ? mobileOpen : expanded;
	const toggleLabel = mobile
		? mobileOpen
			? 'Close puzzle menu'
			: 'Choose puzzle'
		: expanded
		? 'Collapse puzzle menu'
		: 'Expand puzzle menu';
	const matches = Object.entries(puzzleTypes)
		.filter(([, { name }]) =>
			name.toLowerCase().includes(search.trim().toLowerCase())
		)
		.sort(([, left], [, right]) => left.name.localeCompare(right.name));
	return (
		<aside
			ref={menu}
			className={`solver-menu${
				!mobile && !expanded ? ' solver-menu-collapsed' : ''
			}`}
			onBlur={(event) => {
				if (
					mobile &&
					event.relatedTarget instanceof Node &&
					!event.currentTarget.contains(event.relatedTarget)
				) {
					setMobileOpen(false);
				}
			}}
		>
			<div className="solver-menu-heading">
				{!mobile && expanded && <h2>Puzzles</h2>}
				<button
					ref={trigger}
					type="button"
					className="solver-menu-toggle"
					aria-label={toggleLabel}
					title={toggleLabel}
					aria-expanded={open}
					aria-haspopup={mobile ? 'dialog' : undefined}
					aria-controls="solver-menu-content"
					onClick={() =>
						mobile
							? setMobileOpen((value) => !value)
							: setExpanded((value) => !value)
					}
				>
					<svg
						viewBox="0 0 24 24"
						aria-hidden="true"
						focusable="false"
						fill="none"
						stroke="currentColor"
						strokeWidth="1.75"
						strokeLinecap="round"
						strokeLinejoin="round"
					>
						{mobile ? (
							<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" />
						) : (
							<>
								<rect
									x="3"
									y="4"
									width="18"
									height="16"
									rx="2"
								/>
								<path d="M9 4v16" />
								<path
									d={
										open
											? 'M15 9l-3 3 3 3'
											: 'M12 9l3 3-3 3'
									}
								/>
							</>
						)}
					</svg>
					{mobile && (
						<>
							<span>Puzzles</span>
							<svg
								className="solver-menu-caret"
								viewBox="0 0 24 24"
								aria-hidden="true"
								focusable="false"
								fill="none"
								stroke="currentColor"
								strokeWidth="1.75"
								strokeLinecap="round"
								strokeLinejoin="round"
							>
								<path
									d={open ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'}
								/>
							</svg>
						</>
					)}
				</button>
			</div>
			<div
				id="solver-menu-content"
				hidden={!open}
				role={mobile ? 'dialog' : undefined}
				aria-label={mobile ? 'Choose a puzzle' : undefined}
			>
				<PuzzleFilter
					inputRef={searchInput}
					value={search}
					onChange={setSearch}
				/>
				<nav aria-label="Puzzle solvers">
					<ul>
						{matches.map(([type, { name }]) => (
							<li key={type}>
								<NavLink
									to={`${menuPath}/${puzzleRouteName(type)}`}
									onClick={() => {
										if (mobile) {
											setMobileOpen(false);
											trigger.current?.focus();
										}
									}}
								>
									{name}
								</NavLink>
							</li>
						))}
					</ul>
				</nav>
				{matches.length === 0 && (
					<p>
						No matching puzzles. Try another name or clear the
						search.
					</p>
				)}
			</div>
		</aside>
	);
}

export function SolverRoute({
	prepareWorker = prepareSolverWorker,
}: {
	prepareWorker?: () => PreparedSolverWorker;
}) {
	const { hash } = useLocation();
	const { puzzleType: puzzleRouteParam } = useParams();
	const puzzleType = puzzleTypeFromRouteParam(puzzleRouteParam);
	const diagrams = puzzleTypes[puzzleType ?? '']?.diagrams;
	React.useEffect(() => {
		if (diagrams) {
			return preparePenpaRenderer();
		}
	}, [diagrams]);
	const [text, setText] = React.useState('');
	const [gridType, setGridType] = React.useState<GridType>();
	const prepared = React.useRef<PreparedSolverWorker>();
	const stopPreparing = React.useCallback(() => {
		prepared.current?.dispose();
		prepared.current = undefined;
	}, []);
	React.useEffect(() => {
		const warm = () => {
			if (prepared.current) {
				return;
			}
			try {
				prepared.current = prepareWorker();
			} catch (error) {
				console.error(error);
			}
		};
		if (!puzzleRouteParam) {
			const cancel = scheduleIdle(warm);
			window.addEventListener('pagehide', cancel);
			return () => {
				window.removeEventListener('pagehide', cancel);
				cancel();
			};
		} else if (puzzleType && isPuzzleType(puzzleType)) {
			warm();
		} else {
			stopPreparing();
		}
	}, [prepareWorker, puzzleRouteParam, puzzleType, stopPreparing]);
	React.useEffect(() => {
		window.addEventListener('pagehide', stopPreparing);
		return () => {
			window.removeEventListener('pagehide', stopPreparing);
			stopPreparing();
		};
	}, [stopPreparing]);
	const createClient = React.useCallback<typeof createSolverClient>(
		(type, text, onResponse, gridType) => {
			const worker = prepared.current ?? prepareWorker();
			prepared.current = undefined;
			return worker.start(type, text, onResponse, gridType);
		},
		[prepareWorker]
	);
	const [inputShare, setInputShare] = React.useState(50);
	const style: React.CSSProperties & {
		'--solver-input-share': string;
		'--solver-output-share': string;
	} = {
		'--solver-input-share': `${inputShare}fr`,
		'--solver-output-share': `${100 - inputShare}fr`,
	};
	const divider = (
		<SolverDivider value={inputShare} onChange={setInputShare} />
	);
	return (
		<main className="solver-area" style={style}>
			<SolverNavigation />
			{puzzleType && isPuzzleType(puzzleType) ? (
				<SolverPage
					key={puzzleType}
					puzzleType={puzzleType}
					initialText={text}
					initialGridType={gridType}
					onGridChange={setGridType}
					hash={hash}
					onTextChange={setText}
					divider={divider}
					createClient={createClient}
				/>
			) : (
				<>
					<section id="solver-input-pane" className="solver-input">
						<h1>Logic Puzzle Solvers</h1>
						<p>
							No login required. Puzzles are solved locally in
							your browser.
						</p>
						<p>
							{puzzleRouteParam
								? 'Unknown puzzle type. Choose a puzzle from the menu.'
								: 'Choose a puzzle from the menu to get started.'}
						</p>
					</section>
					{divider}
				</>
			)}
			{(!puzzleType || !isPuzzleType(puzzleType)) && (
				<section
					id="solver-output-pane"
					className="solver-output"
					aria-labelledby="solutions-title"
				>
					<h2 id="solutions-title">Solutions</h2>
					<p>
						Select a puzzle to enter its clues and see solutions
						here.
					</p>
				</section>
			)}
		</main>
	);
}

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

export function SolverPage({
	puzzleType,
	initialText = '',
	initialGridType,
	onGridChange,
	hash = '',
	onTextChange,
	divider,
	createClient = createSolverClient,
}: {
	puzzleType: string;
	initialText?: string;
	initialGridType?: GridType;
	onGridChange?: (type?: GridType) => void;
	hash?: string;
	onTextChange?: (text: string) => void;
	divider?: React.ReactNode;
	createClient?: typeof createSolverClient;
}) {
	const definition = puzzleTypes[puzzleType];
	const { syntax, diagrams, inputs } = definition;
	const plainText = syntax === 'plain-text';
	const types = React.useMemo<GridType[]>(
		() => inputs.flatMap((input) => input.geometry ?? []),
		[inputs]
	);
	const [gridType, setGridType] = React.useState<GridType | undefined>(
		initialGridType && types.includes(initialGridType)
			? initialGridType
			: inputs[0].geometry
	);
	const { parser, instructions } = puzzleInput(definition, gridType);
	const { example } = parser;
	const [beforeFormat, setBeforeFormat] = React.useState<string>();
	const preferredFormat = useAppSelector((state) => state.solutionFormat);
	const [text, setText] = React.useState(initialText);
	const [solutions, setSolutions] = React.useState<SolverSolution[]>([]);
	const [cachedSecond, setCachedSecond] =
		React.useState<SolverSolution | null>(null);
	const [phase, setPhase] = React.useState<Phase>('idle');
	const [uniqueness, setUniqueness] = React.useState<Uniqueness>('unchecked');
	const [exhausted, setExhausted] = React.useState(false);
	const [message, setMessage] = React.useState('');
	const [error, setError] = React.useState<{
		message: string;
		invalidInput?: boolean;
	}>();
	const client = React.useRef<SolverClient>();
	const generation = React.useRef(0);
	const stop = React.useCallback(() => {
		generation.current++;
		client.current?.dispose();
		client.current = undefined;
	}, []);
	React.useEffect(() => {
		const onPageHide = () => {
			stop();
			setCachedSecond(null);
			setPhase('idle');
			setUniqueness((value) =>
				value === 'checking' ? 'cancelled' : value
			);
		};
		window.addEventListener('pagehide', onPageHide);
		return () => {
			window.removeEventListener('pagehide', onPageHide);
			stop();
		};
	}, [stop]);

	const changeInput = React.useCallback(
		(value: string) => {
			stop();
			setBeforeFormat(undefined);
			setText(value);
			onTextChange?.(value);
			setSolutions([]);
			setCachedSecond(null);
			setPhase('idle');
			setUniqueness('unchecked');
			setExhausted(false);
			setMessage('');
			setError(undefined);
		},
		[stop, onTextChange]
	);
	React.useEffect(() => {
		const shared = inputs.find((input) =>
			hash.startsWith(gridPrefix(input.geometry))
		);
		if (!shared) {
			return;
		}
		const sharedType = shared.geometry;
		let sharedText: string;
		try {
			sharedText = decodeURIComponent(
				hash.slice(gridPrefix(sharedType).length)
			);
		} catch (error) {
			if (!(error instanceof URIError)) {
				throw error;
			}
			setError({
				message:
					'Invalid puzzle URL: the shared grid could not be decoded. Paste the puzzle text or ask for a new link.',
			});
			return;
		}
		setGridType(sharedType);
		onGridChange?.(sharedType);
		changeInput(sharedText);
	}, [hash, changeInput, inputs, onGridChange]);
	const canFormat = !!parser.format && !!text.trim();
	const formatGrid = () => {
		if (!parser.format) {
			return;
		}
		try {
			const formatted = parser.format(text);
			if (formatted !== text) {
				changeInput(formatted);
				setBeforeFormat(text);
			}
		} catch (error) {
			setError({
				message: errorMessage(error) || 'Cannot format this grid.',
				invalidInput: true,
			});
		}
	};
	const handleFormatShortcut = (
		event: React.KeyboardEvent<HTMLTextAreaElement>
	) => {
		if (
			!canFormat ||
			event.defaultPrevented ||
			event.nativeEvent.isComposing ||
			!event.shiftKey ||
			!event.altKey ||
			event.ctrlKey ||
			event.metaKey ||
			(event.key.toLowerCase() !== 'f' && event.code !== 'KeyF')
		) {
			return;
		}
		event.preventDefault();
		if (!event.repeat) {
			formatGrid();
		}
	};
	const reportError = (message: string, invalidInput = false) => {
		stop();
		setError({ message, invalidInput });
		setPhase('done');
		setUniqueness((value) => (value === 'checking' ? 'unknown' : value));
	};
	const start = (event: React.FormEvent) => {
		event.preventDefault();
		stop();
		const id = generation.current;
		setSolutions([]);
		setCachedSecond(null);
		setUniqueness('unchecked');
		setExhausted(false);
		setMessage('');
		setError(undefined);
		setPhase('first');
		let receivedFirst = false;
		let probing = false;
		try {
			const onResponse = (response: SolverResponse) => {
				if (generation.current !== id) {
					return;
				}
				if (response.type === 'solution') {
					if (!receivedFirst) {
						receivedFirst = true;
						probing = true;
						setSolutions([response]);
						setPhase('uniqueness');
						setUniqueness('checking');
						client.current.next();
					} else if (probing) {
						probing = false;
						setCachedSecond(response);
						setUniqueness('multiple');
						setPhase('ready');
					} else {
						setSolutions((previous) => [...previous, response]);
						setPhase('ready');
					}
				} else if (response.type === 'terminal') {
					setExhausted(response.status === 'unsat' && receivedFirst);
					stop();
					setPhase('done');
					if (response.status === 'unknown') {
						if (probing) {
							setUniqueness('unknown');
						}
						setMessage(
							'The solver returned unknown. This does not prove that no further solutions exist.'
						);
					} else if (!receivedFirst) {
						setMessage(
							'This puzzle has no solutions. Check that the clues are correct and do not contradict each other.'
						);
					} else if (probing) {
						setUniqueness('unique');
					} else {
						setMessage('No more solutions.');
					}
				} else if (response.type === 'error') {
					reportError(response.message, response.stage === 'parse');
				}
			};
			client.current = createClient(
				puzzleType,
				text,
				onResponse,
				gridType
			);
		} catch (error) {
			reportError(formatSolverError(error, 'runtime', puzzleType));
		}
	};
	const next = () => {
		if (cachedSecond !== null) {
			setSolutions((previous) => [...previous, cachedSecond]);
			setCachedSecond(null);
			return;
		}
		setPhase('next');
		try {
			client.current.next();
		} catch (error) {
			console.log(error);
			reportError(formatSolverError(error, 'solve', puzzleType));
		}
	};
	const busy =
		phase === 'first' || phase === 'uniqueness' || phase === 'next';
	const first = solutions[0];
	const [settled, setSettled] = React.useState<SolverSolution>();
	const finishDiagram = React.useCallback(() => setSettled(first), [first]);
	const showPreview = !!(
		diagrams &&
		preferredFormat === 'diagram' &&
		parser.preview &&
		text.trim() &&
		(!first || (first.scene && first !== settled))
	);
	const preview = useGridPreview(parser, showPreview && !first ? text : '');
	return (
		<>
			<section
				id="solver-input-pane"
				className="solver-input"
				aria-labelledby="puzzle-title"
			>
				<h1 id="puzzle-title">{definition.name}</h1>
				<p id="input-help">
					{instructions}
					{gridType && gridType !== 'square' ? (
						<GridHelp type={gridType} />
					) : syntax === 'clue-lists' || plainText ? null : syntax ===
					  'double-resolution' ? (
						' Enter the puzzle in a doubled-resolution grid. Use "#" for empty faces, "-" for empty horizontal edges, "|" for empty vertical edges, and "·" or "." for empty vertices. Whitespace other than line endings is ignored.'
					) : (
						' Use a dot (".") for an empty position and "#" for dark-square givens where supported. Whitespace other than line endings is ignored. Enclose multi-digit clues in [], (), or {} (for example, [10]). Rows must have equal numbers of cells.'
					)}
				</p>
				<form onSubmit={start}>
					<div className="solver-input-controls">
						<label htmlFor="puzzle-input">Puzzle text</label>
						<SharePuzzle
							puzzleType={puzzleType}
							text={text}
							gridType={gridType}
						/>
						<button
							type="button"
							onClick={() => changeInput(example)}
						>
							Load example
						</button>
					</div>
					<div className="solver-grid-editor">
						<textarea
							id="puzzle-input"
							value={text}
							placeholder={`${example}\n\n(example)`}
							onChange={(event) =>
								changeInput(event.target.value)
							}
							onKeyDown={handleFormatShortcut}
							aria-invalid={error?.invalidInput || undefined}
							aria-describedby={
								error?.invalidInput
									? 'input-help solver-error'
									: 'input-help'
							}
							spellCheck={false}
							rows={12}
							required
						/>
						<GridToolbar
							types={types}
							selected={gridType}
							onChange={(type) => {
								setGridType(type);
								onGridChange?.(type);
								changeInput(text);
							}}
							canFormat={canFormat}
							onFormat={parser.format && formatGrid}
							onUndo={
								beforeFormat === undefined
									? undefined
									: () => changeInput(beforeFormat)
							}
						/>
					</div>
					<div className="solver-actions">
						<button
							type="button"
							disabled={!client.current}
							onClick={() => {
								stop();
								setCachedSecond(null);
								setPhase('idle');
								setUniqueness((value) =>
									value === 'checking' ? 'cancelled' : value
								);
								setMessage(
									'Solving cancelled. Displayed solutions are preserved; solve again to start a new session.'
								);
							}}
						>
							Cancel
						</button>
						<div className="solver-forward-actions">
							<button
								type="button"
								disabled={phase !== 'ready'}
								onClick={next}
							>
								Find next solution
							</button>
							<button
								type="submit"
								disabled={busy || !text.trim()}
							>
								Solve
							</button>
						</div>
					</div>
					{syntax === 'double-resolution' && <EmptyGridGenerator />}
					{preview.error && !error && (
						<p role="status">
							<samp className="solver-parse-diagnostic">
								{preview.error}
							</samp>
						</p>
					)}
				</form>
			</section>
			{divider}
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
							<PreferredFormatSelector format={preferredFormat} />
						)}
					{showPreview && (
						<Diagram
							key={gridType}
							label="Puzzle preview"
							scene={preview.scene}
							preview={{
								invalid: !!(
									preview.error || error?.invalidInput
								),
								preparingSolution: !!first,
							}}
						/>
					)}
					{solutions.map((solution, index) => (
						<SolutionView
							key={index}
							number={index + 1}
							solution={solution}
							format={diagrams ? preferredFormat : 'text'}
							plainText={plainText}
							waitForDiagram={showPreview}
							onDiagramSettled={
								index === 0 ? finishDiagram : undefined
							}
						/>
					))}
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
				<div role="status" aria-live="polite">
					{phase === 'idle' &&
						solutions.length === 0 &&
						!message &&
						!error && (
							<p>
								Enter a puzzle and choose Solve to see its
								solutions.
							</p>
						)}
					{phase === 'first' && (
						<p>
							Solving... <ElapsedText key={phase} />
						</p>
					)}
					{phase === 'next' && (
						<p>
							Finding the next solution...{' '}
							<ElapsedText key={phase} />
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
				{error && (
					<ErrorMessage id="solver-error">
						{(plainText || parser.preview) && error.invalidInput ? (
							<samp className="solver-parse-diagnostic">
								{error.message}
							</samp>
						) : (
							error.message
						)}
					</ErrorMessage>
				)}
			</section>
		</>
	);
}
