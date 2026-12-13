import * as React from 'react';

const storageKey = 'belle.workspace.tabPosition';
const clamp = (n: number) => Math.min(1, Math.max(0, n));

function readPosition() {
	try {
		const saved = window.localStorage.getItem(storageKey);
		if (saved === null) {
			return 0.5;
		}
		const value = Number(saved);
		if (saved.trim() && Number.isFinite(value)) {
			return clamp(value);
		}
		console.warn('Ignoring an invalid workspace tab position.');
	} catch (error) {
		if (!(error instanceof DOMException)) {
			throw error;
		}
		console.warn('Cannot read the workspace tab position.', error);
	}
	return 0.5;
}

function savePosition(value: number) {
	try {
		window.localStorage.setItem(storageKey, String(value));
	} catch (error) {
		if (!(error instanceof DOMException)) {
			throw error;
		}
		console.warn('Cannot save the workspace tab position.', error);
	}
}

export function WorkspacePullDown({
	toolbar,
	children,
}: {
	toolbar: React.RefObject<HTMLDetailsElement>;
	children: React.ReactNode;
}) {
	const [position, setPosition] = React.useState(readPosition);
	const rail = React.useRef<HTMLElement>(null);
	const handle = React.useRef<HTMLElement>(null);
	const drag = React.useRef<{
		id: number;
		startX: number;
		startPosition: number;
		travel: number;
		moved: boolean;
	}>();
	const suppressClick = React.useRef(false);

	function track(event: React.PointerEvent<HTMLElement>) {
		const d = drag.current;
		if (!d || d.id !== event.pointerId) {
			return;
		}
		const dx = event.clientX - d.startX;
		if (!d.moved && Math.abs(dx) < 5) {
			return;
		}
		d.moved = true;
		const next = clamp(d.startPosition + dx / d.travel);
		setPosition(next);
		return next;
	}
	function cancel(event: React.PointerEvent<HTMLElement>) {
		const d = drag.current;
		if (!d || d.id !== event.pointerId) {
			return;
		}
		if (d.moved) {
			setPosition(d.startPosition);
		}
		drag.current = undefined;
	}

	return (
		<header
			ref={rail}
			className="workspace-overlay"
			style={{ '--tab-position': position } as React.CSSProperties}
		>
			<details
				ref={toolbar}
				onKeyDown={(event) => {
					if (
						event.key !== 'Escape' ||
						!event.currentTarget.open ||
						event.currentTarget.querySelector('dialog[open]')
					) {
						return;
					}
					event.preventDefault();
					event.currentTarget.open = false;
					handle.current.focus();
				}}
			>
				<summary
					ref={handle}
					aria-label="Belle workspace controls"
					title="Click to toggle. Drag or use the left and right arrow keys to move."
					onPointerDown={(event) => {
						if (
							event.button !== 0 ||
							!event.isPrimary ||
							drag.current
						) {
							return;
						}
						suppressClick.current = false;
						const travel =
							rail.current.getBoundingClientRect().width -
							event.currentTarget.getBoundingClientRect().width;
						if (travel <= 0) {
							return;
						}
						drag.current = {
							id: event.pointerId,
							startX: event.clientX,
							startPosition: position,
							travel,
							moved: false,
						};
						event.currentTarget.setPointerCapture(event.pointerId);
					}}
					onPointerMove={track}
					onPointerUp={(event) => {
						if (drag.current?.id !== event.pointerId) {
							return;
						}
						const next = track(event);
						suppressClick.current = next !== undefined;
						if (next !== undefined) {
							savePosition(next);
						}
						drag.current = undefined;
					}}
					onPointerCancel={cancel}
					onLostPointerCapture={cancel}
					onClick={(event) => {
						// The click synthesized after a drag must not toggle the disclosure.
						if (suppressClick.current && event.detail !== 0) {
							event.preventDefault();
						}
						suppressClick.current = false;
					}}
					onKeyDown={(event) => {
						if (
							event.altKey ||
							event.ctrlKey ||
							event.metaKey ||
							event.shiftKey ||
							drag.current
						) {
							return;
						}
						if (
							event.key !== 'ArrowLeft' &&
							event.key !== 'ArrowRight'
						) {
							return;
						}
						event.preventDefault();
						const next = clamp(
							position +
								(event.key === 'ArrowLeft' ? -0.05 : 0.05)
						);
						setPosition(next);
						savePosition(next);
					}}
				>
					Belle
				</summary>
				<div className="workspace-tray">{children}</div>
			</details>
		</header>
	);
}
