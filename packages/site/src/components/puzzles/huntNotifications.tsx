import type { RefObject } from 'react';
import { NotificationCard, NotificationStack } from '../notificationCard';
import { getDiscordUserId } from '../../store/auth';
import { useAppSelector } from '../../store/hooks';
import { useHuntSession } from './huntSession';
import { useSolveNotifications } from './useSolveNotifications';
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
	firstCaughtUpRevision,
}: {
	status?: HuntSyncStatus;
	firstCaughtUpRevision: RefObject<number>;
}) {
	const notice = status && status !== 'live' && notices[status];
	const { postgresModel } = useHuntSession();
	const userId = useAppSelector(getDiscordUserId);
	const solves = useSolveNotifications(
		postgresModel,
		userId,
		firstCaughtUpRevision
	);
	return (
		<NotificationStack>
			{notice && (
				<NotificationCard key={status} title={notice.title}>
					{notice.detail}
				</NotificationCard>
			)}
			{solves.notices.map((solve) => (
				<NotificationCard
					key={`${solve.storageKey}:${solve.before}`}
					title={`Solved: ${solve.name}`}
					autoDismissMs={5_000}
					onDismiss={() => solves.dismiss(solve)}
				>
					{solve.answer}
				</NotificationCard>
			))}
		</NotificationStack>
	);
}
