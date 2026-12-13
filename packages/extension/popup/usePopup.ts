import { useCallback, useEffect, useRef, useState } from 'react';
import type { Command, MenuReply, MenuRequest, View } from '../src/menu';

const tabsPermission: chrome.permissions.Permissions = {
	permissions: ['tabs'],
};

async function send<T extends MenuRequest>(request: T) {
	const reply = await chrome.runtime.sendMessage<T, MenuReply<T>>(request);
	if (!reply?.ok) {
		throw new Error(
			reply?.error || 'No response from the Belle extension.'
		);
	}
	return reply;
}

function message(error: unknown) {
	return error instanceof Error ? error.message : String(error);
}

export function usePopup() {
	const [view, setView] = useState<View>();
	const [shortcuts, setShortcuts] = useState<chrome.commands.Command[]>([]);
	const [tabAccess, setTabAccess] = useState(false);
	const [busy, setBusy] = useState(true);
	const [error, setError] = useState('');
	// A command may move focus; retries must still act on the original tab.
	const source = useRef<number>();

	const refresh = useCallback(async () => {
		try {
			const [access, keys] = await Promise.all([
				chrome.permissions.contains(tabsPermission),
				chrome.commands.getAll(),
			]);
			setTabAccess(access);
			setShortcuts(keys);
			source.current ??= (
				await chrome.tabs.query({ active: true, currentWindow: true })
			)[0]?.id;
			if (source.current === undefined) {
				throw new Error('No active tab in this window.');
			}
			setView(
				(await send({ type: 'inspect', tabId: source.current })).view
			);
		} catch (cause) {
			setView(undefined);
			setError(message(cause));
		} finally {
			setBusy(false);
		}
	}, []);

	useEffect(() => {
		void refresh();
	}, [refresh]);

	async function act(operation?: () => Promise<unknown>, close = false) {
		setBusy(true);
		setError('');
		try {
			if (operation) {
				await operation();
			}
			if (close) {
				window.close();
				return;
			}
		} catch (cause) {
			setError(message(cause));
		}
		await refresh();
	}

	return {
		view,
		shortcuts,
		tabAccess,
		busy,
		error,
		retry: () => act(),
		run: (command: Command) =>
			act(() => {
				if (source.current === undefined) {
					throw new Error('No active tab in this window.');
				}
				return send({ type: 'run', command, tabId: source.current });
			}, true),
		save: (
			settings: Omit<
				Extract<MenuRequest, { type: 'preferences' }>,
				'type'
			>
		) => act(() => send({ type: 'preferences', ...settings })),
		changeAccess: (grant: boolean) =>
			act(async () => {
				// Chrome requires request() to happen inside the user's gesture.
				const changed = grant
					? await chrome.permissions.request(tabsPermission)
					: await chrome.permissions.remove(tabsPermission);
				if (!changed) {
					throw new Error('Tab access was not changed.');
				}
			}),
		openShortcuts: () =>
			act(
				() =>
					chrome.tabs.create({
						url: 'chrome://extensions/shortcuts',
					}),
				true
			),
	};
}
