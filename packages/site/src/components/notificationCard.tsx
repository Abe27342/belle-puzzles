import {
	useEffect,
	useId,
	useLayoutEffect,
	useRef,
	useState,
	type ReactNode,
} from 'react';
import './notificationCard.css';

export function NotificationStack({ children }: { children: ReactNode }) {
	return (
		<aside
			className="notification-stack"
			aria-label="Notifications"
			aria-live="polite"
		>
			{children}
		</aside>
	);
}

/** Key each card by notification identity so dismissing it only hides that notice. */
export function NotificationCard({
	title,
	children,
	onDismiss,
	autoDismissMs,
}: {
	title: string;
	children?: ReactNode;
	onDismiss?: () => void;
	autoDismissMs?: number;
}) {
	const titleId = useId();
	const [dismissed, setDismissed] = useState(false);
	function dismiss() {
		setDismissed(true);
		onDismiss?.();
	}
	// Use the latest handler without restarting the card's clock on hunt updates.
	const latestDismiss = useRef(dismiss);
	useLayoutEffect(() => {
		latestDismiss.current = dismiss;
	});
	useEffect(() => {
		if (!dismissed && autoDismissMs !== undefined) {
			const timer = window.setTimeout(
				() => latestDismiss.current(),
				autoDismissMs
			);
			return () => window.clearTimeout(timer);
		}
	}, [autoDismissMs, dismissed]);
	if (dismissed) {
		return null;
	}
	return (
		<div
			className="notification-card"
			role="group"
			aria-labelledby={titleId}
		>
			<div>
				<strong id={titleId}>{title}</strong>
				{children && <div>{children}</div>}
			</div>
			<button
				type="button"
				aria-label="Dismiss notification"
				onClick={dismiss}
			>
				<span aria-hidden="true">&times;</span>
			</button>
		</div>
	);
}
