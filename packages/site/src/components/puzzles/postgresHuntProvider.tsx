import * as React from 'react';
import { useStore } from 'react-redux';
import { Outlet, useBeforeUnload, useBlocker } from 'react-router-dom';
import { snowflake } from '@belle-puzzles/puzzlehunt-model/document';
import {
	HttpHuntDocumentClient,
	type PostgresHuntDescriptor,
} from '@belle-puzzles/puzzlehunt-model/http';
import { PuzzlehuntModel } from '@belle-puzzles/puzzlehunt-model/model';
import { readHuntEndpoints } from '../../services/huntEndpoints';
import { IndexedDbHuntSnapshotCache } from '../../services/huntSnapshots';
import {
	getDiscordToken,
	getDiscordUserId,
	isLoggedIn,
} from '../../store/auth';
import { useAppSelector } from '../../store/hooks';
import type { AppStore } from '../../store/store';
import { HuntContext } from './huntSession';
import { HuntNotifications } from './huntNotifications';
import { NotificationCard } from '../notificationCard';
import { useSolveNotifications } from './useSolveNotifications';
import { observeBrowserHunt, type HuntSyncStatus } from './browserHuntSync';

export function PostgresHuntProvider({
	descriptor,
	userId,
}: {
	descriptor: PostgresHuntDescriptor;
	userId: string;
}) {
	const store: AppStore = useStore();
	const token = useAppSelector(getDiscordToken);
	const { guildId, huntId } = descriptor;
	const [session, setSession] = React.useState<{
		client: HttpHuntDocumentClient;
		model: PuzzlehuntModel;
	}>();
	const [loadError, setLoadError] = React.useState<string>();
	const [syncStatus, setSyncStatus] = React.useState<HuntSyncStatus>();
	const [, notify] = React.useReducer((n: number) => n + 1, 0);

	React.useEffect(() => {
		let closed = false;
		let unsubscribe: (() => void) | undefined;
		async function open() {
			const { documentBaseUrl } = readHuntEndpoints(
				import.meta.env,
				window.location
			);
			if (!documentBaseUrl) {
				throw new Error(
					'No PostgreSQL document service configured for this website build.'
				);
			}
			function sessionToken() {
				const state = store.getState();
				return !closed &&
					getDiscordUserId(state) === userId &&
					isLoggedIn(state)
					? getDiscordToken(state)
					: undefined;
			}
			const client = new HttpHuntDocumentClient({
				baseUrl: documentBaseUrl,
				getToken: () => sessionToken() ?? '',
				snapshotCache: new IndexedDbHuntSnapshotCache(
					{ owner: userId, service: documentBaseUrl },
					() => Boolean(sessionToken())
				),
			});
			const model = await PuzzlehuntModel.load(client, {
				guildId: snowflake(guildId),
				huntId,
			});
			if (!sessionToken()) {
				return;
			}
			unsubscribe = model.subscribe(notify);
			setSession({ client, model });
		}
		open().catch((error: unknown) => {
			if (!closed) {
				setLoadError(
					error instanceof Error ? error.message : String(error)
				);
			}
		});
		return () => {
			closed = true;
			unsubscribe?.();
		};
	}, [store, guildId, huntId, userId]);

	const model = session?.model;
	const { notices, dismiss, onLive } = useSolveNotifications(model, userId);
	// Renew the authenticated stream without replacing the open document or its edits.
	React.useEffect(() => {
		if (!session || !token) {
			return;
		}
		return observeBrowserHunt(
			(options) => session.client.syncModel(session.model, options),
			(status) => {
				if (status === 'live') {
					onLive();
				}
				setSyncStatus(status);
			}
		);
	}, [session, token, onLive]);

	const blocker = useBlocker(() => !!model?.isPending);
	React.useEffect(() => {
		if (blocker.state === 'blocked' && !model?.isPending) {
			blocker.reset();
		}
	}, [blocker, model?.isPending]);
	useBeforeUnload(
		React.useCallback(
			(event) => {
				if (model?.isPending) {
					event.preventDefault();
					event.returnValue = '';
				}
			},
			[model]
		)
	);

	return (
		<HuntContext.Provider
			value={{
				puzzlehunt: model,
				postgresModel: model,
				navigationBlocked: blocker.state === 'blocked',
				loadError,
				name: descriptor.name,
				googleFolderId: descriptor.configuration.googleFolderId,
			}}
		>
			<Outlet />
			<HuntNotifications status={syncStatus}>
				{notices.map((notice) => {
					const node =
						model?.committedSnapshot.document.nodes[
							notice.puzzleId
						];
					return (
						node?.type === 'puzzle' &&
						node.answer && (
							<NotificationCard
								key={`${notice.puzzleId}:${notice.through}`}
								title={`Solved: ${node.name}`}
								autoDismissMs={5_000}
								onDismiss={() => dismiss(notice)}
							>
								{node.answer}
							</NotificationCard>
						)
					);
				})}
			</HuntNotifications>
		</HuntContext.Provider>
	);
}
