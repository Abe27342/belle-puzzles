import { NotificationCard, NotificationStack } from '../notificationCard';
import type { ReactNode } from 'react';
import type { HuntSyncStatus } from './browserHuntSync';

const notices: Record<
	Exclude<HuntSyncStatus, 'live'>,
	{ title: string; detail?: string }
> = {
	connecting: { title: 'Connecting to live updates...' },
	reconnecting: { title: 'Reconnecting to live updates...' },
	unavailable: {
		title: 'Live updates unavailable.',
		detail: 'This hunt may be out of date. Trying to reconnect.',
	},
	offline: {
		title: 'You are offline.',
		detail: "This hunt may be out of date. Belle will reconnect when you're back online.",
	},
};

export function HuntNotifications({
	status,
	children,
}: {
	status?: HuntSyncStatus;
	children?: ReactNode;
}) {
	const notice = status && status !== 'live' && notices[status];
	return (
		<NotificationStack>
			{notice && (
				<NotificationCard key={status} title={notice.title}>
					{notice.detail}
				</NotificationCard>
			)}
			{children}
		</NotificationStack>
	);
}
