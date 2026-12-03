import * as React from 'react';
import { Button } from '../../fast';
import {
	extensionId,
	type WorkspaceCommand as MessageType,
	type WorkspaceSuccess as Reply,
	type WorkspaceMessage,
	type WorkspaceReply,
} from '@belle-puzzles/extension/protocol';

export function workspacePath(guildId: string, puzzleId: string) {
	return `/workspace/${encodeURIComponent(guildId)}/${encodeURIComponent(
		puzzleId
	)}`;
}

interface ExternalRuntime {
	lastError?: { message?: string };
	sendMessage(
		id: string,
		message: WorkspaceMessage,
		callback: (response?: WorkspaceReply) => void
	): void;
}

export function sendWorkspaceCommand(
	type: 'status'
): Promise<Reply | undefined>;
export function sendWorkspaceCommand(
	type: Exclude<MessageType, 'status'>,
	url?: string
): Promise<Reply>;
export async function sendWorkspaceCommand(
	type: MessageType,
	url?: string
): Promise<Reply | undefined> {
	const runtime = (
		window as Window & { chrome?: { runtime?: ExternalRuntime } }
	).chrome?.runtime;
	if (!runtime?.sendMessage && type === 'status') return undefined;
	if (!runtime?.sendMessage)
		throw new Error('The Belle workspace extension is not available.');
	return new Promise((resolve, reject) => {
		runtime.sendMessage(extensionId, { type, url }, (response) => {
			const error = runtime.lastError;
			if (error || !response?.ok) {
				if (
					type === 'status' &&
					error?.message?.includes('Receiving end does not exist')
				) {
					resolve(undefined);
				} else {
					reject(
						new Error(
							error?.message ??
								(response?.ok === false ? response.error : undefined) ??
								'No response from the Belle workspace extension.'
						)
					);
				}
			} else resolve(response);
		});
	});
}

export function useWorkspaceExtension() {
	const [status, setStatus] = React.useState<Reply>();
	const [error, setError] = React.useState<string>();
	React.useEffect(function detectWorkspaceExtension() {
		let mounted = true;
		sendWorkspaceCommand('status').then(
			(reply) => {
				if (mounted) setStatus(reply);
			},
			(err) => {
				if (mounted) setError(String(err));
			}
		);
		return () => {
			mounted = false;
		};
	}, []);
	return { status, setStatus, error, setError };
}

export function ActiveHuntButton({ guildId }: { guildId: string }) {
	const { status, setStatus, error, setError } = useWorkspaceExtension();
	const active =
		status?.activeHunt ===
		`${location.origin}/hunt/${encodeURIComponent(guildId)}`;
	async function toggleActiveHunt() {
		try {
			setError(undefined);
			await sendWorkspaceCommand(active ? 'clearHunt' : 'setHunt');
			setStatus(await sendWorkspaceCommand('status'));
		} catch (err) {
			setError(String(err));
		}
	}
	return (
		<>
			{status && (
				<Button onClick={toggleActiveHunt}>
					{active ? 'Clear active hunt' : 'Set as active hunt'}
				</Button>
			)}
			{error && <span role="alert">{error}</span>}
		</>
	);
}
