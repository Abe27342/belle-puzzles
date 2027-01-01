import * as React from 'react';
import { copyConfirmationMs, copyConfirmationStyle } from './copyConfirmation';

export function CopySolutionButton({
	output,
	label,
	diagram,
}: {
	output: string;
	label: string;
	diagram: boolean;
}) {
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
		<>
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
		</>
	);
}
