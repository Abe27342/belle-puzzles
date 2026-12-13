import { useId, useState, type ReactNode } from 'react';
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
}: {
	title: string;
	children?: ReactNode;
}) {
	const titleId = useId();
	const [dismissed, setDismissed] = useState(false);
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
				onClick={() => setDismissed(true)}
			>
				<span aria-hidden="true">&times;</span>
			</button>
		</div>
	);
}
