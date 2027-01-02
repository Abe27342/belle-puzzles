import * as React from 'react';
import { NavLink, useLocation, useParams } from 'react-router-dom';
import {
	isGridInput,
	isPuzzleType,
	puzzleTypes,
	type GridType,
} from '@belle-puzzles/solver';
import {
	createSolverClient,
	prepareSolverWorker,
	type PreparedSolverWorker,
} from './client';
import { useGridPreview } from './gridInput';
import { PuzzleEditor } from './puzzleEditor';
import { usePuzzleEditor, type EditorOptions } from './usePuzzleEditor';
import { SolverDivider } from './solverDivider';
import { SolverOutputPane } from './solverOutputPane';
import { preparePenpaRenderer } from './penpaRenderer';
import { scheduleIdle } from './scheduleIdle';
import { PuzzleFilter } from '../components/puzzleFilter';
import { useSearchNavigation } from '../components/useSearchNavigation';
import {
	puzzleSearchShortcutLabel,
	usePuzzleSearchShortcut,
} from '../components/usePuzzleSearchShortcut';
import { useAppSelector } from '../store/hooks';
import { useMediaQuery } from '../useMediaQuery';
import { useSolverSession } from './useSolverSession';
import { puzzleRouteName, puzzleTypeFromRouteParam } from './routes';
import {
	isIsolatedSolverPath,
	isolatedSolverPath,
	solverHomePath,
} from './solverPaths';
import './solvers.css';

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
	const focusOnOpen = React.useRef(false);
	usePuzzleSearchShortcut(!open, (event) => {
		event.preventDefault();
		focusOnOpen.current = true;
		if (mobile) {
			setMobileOpen(true);
		} else {
			setExpanded(true);
		}
	});
	React.useLayoutEffect(() => {
		if (open && focusOnOpen.current) {
			focusOnOpen.current = false;
			searchInput.current?.focus();
			searchInput.current?.select();
		}
	}, [open]);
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
	const linkId = (type: string) => `solver-link-${puzzleRouteName(type)}`;
	const { activeId, activeLink, filter } = useSearchNavigation({
		query: search,
		items: matches.map(([type]) => type),
		controls: 'solver-results',
		linkId,
		onChange: setSearch,
	});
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
					title={
						open
							? toggleLabel
							: `${toggleLabel} (${puzzleSearchShortcutLabel()})`
					}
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
					shortcutEnabled={open}
					{...filter}
				/>
				<nav id="solver-results" aria-label="Puzzle solvers">
					<ul>
						{matches.map(([type, { name }]) => (
							<li key={type}>
								<NavLink
									id={linkId(type)}
									ref={
										type === activeId
											? activeLink
											: undefined
									}
									data-highlighted={
										type === activeId || undefined
									}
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
	const diagrams = !!puzzleTypes[puzzleType ?? '']?.inputs[0].geometry;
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

export function SolverPage({
	divider,
	createClient,
	...options
}: EditorOptions & {
	divider?: React.ReactNode;
	createClient?: typeof createSolverClient;
}) {
	const session = useSolverSession(options.puzzleType, createClient);
	const editor = usePuzzleEditor(options, session.reset);
	const { text } = editor;
	const { state } = session;
	const preferredFormat = useAppSelector((state) => state.solutionFormat);
	const error =
		editor.error ?? (state.phase === 'failed' ? state.error : undefined);
	const gridParser = isGridInput(editor) ? editor.parser : undefined;
	const format = gridParser ? preferredFormat : 'text';
	const canPreview = format === 'diagram' && !!text.trim();
	const preview = useGridPreview(
		gridParser,
		canPreview && !state.solutions.length ? text : ''
	);
	return (
		<>
			<PuzzleEditor
				editor={editor}
				invalid={error?.invalidInput}
				diagnostic={error ? undefined : preview.error}
				session={session}
			/>
			{divider}
			<SolverOutputPane
				session={session}
				editor={editor}
				format={format}
				error={error}
				preview={
					canPreview
						? {
								scene: preview.scene,
								invalid: !!(
									preview.error || error?.invalidInput
								),
						  }
						: undefined
				}
			/>
		</>
	);
}
