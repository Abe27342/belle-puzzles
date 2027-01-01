import * as React from 'react';
import type { GridType } from '@belle-puzzles/solver';
import { puzzleRouteName } from './routes';
import { solverHomePath } from './solverPaths';
import { copyConfirmationMs, copyConfirmationStyle } from './copyConfirmation';
import { useBackdropDismissHandlers } from '../components/useBackdropDismissHandlers';
import '../components/feedback.css';

export function gridPrefix(type?: GridType) {
	return !type || type === 'square' ? '#grid=v1.text.' : `#grid=v2.${type}.`;
}

export function SharePuzzle({
	puzzleType,
	gridType,
	text,
}: {
	puzzleType: string;
	gridType?: GridType;
	text: string;
}) {
	const messageId = React.useId();
	const [notice, setNotice] = React.useState<{
		message: string;
		manualUrl?: string;
		sequence?: number;
	}>();
	const backdropDismissHandlers = useBackdropDismissHandlers(() =>
		setNotice(undefined)
	);
	const share = React.useCallback(async () => {
		const url = new URL(
			`${solverHomePath}/${puzzleRouteName(puzzleType)}`,
			window.location.origin
		);
		try {
			url.hash = gridPrefix(gridType) + encodeURIComponent(text);
		} catch (error) {
			if (!(error instanceof URIError)) {
				throw error;
			}
			setNotice({
				message:
					'Cannot encode this puzzle text as a URL. Copy and share the puzzle text instead.',
			});
			return;
		}
		// Record the draft without navigating or restarting an active solver.
		window.history.replaceState(window.history.state, '', url.hash);
		try {
			await navigator.clipboard.writeText(url.href);
		} catch {
			setNotice({
				message: 'Unable to copy. Copy this URL manually:',
				manualUrl: url.href,
			});
			return;
		}
		setNotice((previous) => ({
			message: 'URL copied to clipboard.',
			sequence: (previous?.sequence ?? 0) + 1,
		}));
	}, [puzzleType, gridType, text]);

	React.useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (
				event.defaultPrevented ||
				event.isComposing ||
				event.altKey ||
				event.shiftKey ||
				!(event.ctrlKey || event.metaKey) ||
				event.key.toLowerCase() !== 's'
			) {
				return;
			}
			event.preventDefault();
			if (!event.repeat) {
				void share();
			}
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [share]);

	React.useEffect(() => {
		if (!notice) {
			return;
		}
		const dismissOnEscape = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				setNotice(undefined);
			}
		};
		window.addEventListener('keydown', dismissOnEscape);
		const timer = notice.sequence
			? window.setTimeout(() => setNotice(undefined), copyConfirmationMs)
			: undefined;
		return () => {
			window.removeEventListener('keydown', dismissOnEscape);
			window.clearTimeout(timer);
		};
	}, [notice]);

	return (
		<>
			<button
				type="button"
				className="solver-copy-icon"
				aria-label="Share"
				onClick={share}
				aria-keyshortcuts="Control+S Meta+S"
				title="Share"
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
					<path
						strokeLinecap="round"
						strokeLinejoin="round"
						d="M12 15V3m-5 5 5-5 5 5M5 13v7h14v-7"
					/>
				</svg>
			</button>
			<span aria-live="polite" className="solver-share-announcer">
				{notice && (
					<span
						key={notice.sequence}
						className={`solver-share-overlay${
							notice.sequence ? ' solver-copy-confirmation' : ''
						}`}
						style={copyConfirmationStyle}
						{...backdropDismissHandlers}
					>
						<span className="solver-share-notice">
							<span
								id={messageId}
								className={
									notice.sequence
										? undefined
										: 'site-feedback-error'
								}
							>
								{notice.message}
							</span>
							{notice.manualUrl && (
								<input
									aria-label="Puzzle URL"
									aria-describedby={messageId}
									readOnly
									value={notice.manualUrl}
									onFocus={(event) => event.target.select()}
								/>
							)}
							{!notice.sequence && (
								<button
									type="button"
									onClick={() => setNotice(undefined)}
								>
									Dismiss
								</button>
							)}
						</span>
					</span>
				)}
			</span>
		</>
	);
}
