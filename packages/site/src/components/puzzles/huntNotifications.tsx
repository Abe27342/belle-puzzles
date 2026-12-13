import { NotificationCard, NotificationStack } from '../notificationCard';
import { getDiscordUserId } from '../../store/auth';
import { useAppSelector } from '../../store/hooks';
import { useHuntSession } from './huntSession';
import { useSolveNotifications } from './useSolveNotifications';
import type { HuntSyncPhase, HuntSyncStatus } from './browserHuntSync';

const notices: Record<
	Exclude<HuntSyncPhase, 'live'>,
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

export function HuntNotifications({ status }: { status: HuntSyncStatus }) {
	const { phase, firstLiveRevision } = status;
	const notice = phase && phase !== 'live' && notices[phase];
	const { postgresModel } = useHuntSession();
	const userId = useAppSelector(getDiscordUserId);
	const solves = useSolveNotifications(
		postgresModel,
		userId,
		firstLiveRevision
	);
	return (
		<NotificationStack>
			{notice && (
				<NotificationCard key={phase} title={notice.title}>
					{notice.detail}
				</NotificationCard>
			)}
			{solves.notices.map((solve) => {
				const node =
					postgresModel?.committedSnapshot.document.nodes[
						solve.puzzleId
					];
				return (
					node?.type === 'puzzle' &&
					node.answer && (
						<NotificationCard
							key={`${solve.puzzleId}:${solve.through}`}
							title={`Solved: ${node.name}`}
							autoDismissMs={5_000}
							onDismiss={() => solves.dismiss(solve)}
						>
							{node.answer}
						</NotificationCard>
					)
				);
			})}
		</NotificationStack>
	);
}
