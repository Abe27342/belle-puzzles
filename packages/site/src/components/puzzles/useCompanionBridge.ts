import { useLayoutEffect } from 'react';
import {
	companionReadyEvent,
	companionRequestEvent,
	companionResultEvent,
	isCompanionRequest,
	type CompanionDirectory,
	type CompanionDraft,
	type CompanionResult,
} from '@belle-puzzles/extension/protocol';
import type { HuntSnapshot } from '@belle-puzzles/puzzlehunt-model/document';
import type { PuzzlehuntModel } from '@belle-puzzles/puzzlehunt-model/model';

function directory(
	owner: string,
	snapshot: HuntSnapshot,
	includeLegacySolveStatus: boolean
): CompanionDirectory {
	const { guildId, huntId, revision, document } = snapshot;
	const puzzles: CompanionDirectory['puzzles'] = [];
	const rounds: CompanionDirectory['rounds'] = [];
	for (const node of Object.values(document.nodes)) {
		const { id, name, url } = node;
		if (node.type === 'round') {
			rounds.push({ id, name, url });
		} else {
			puzzles.push({
				id,
				name,
				url,
				sheetId: node.sheetId,
				// Old companions require this field to validate an unversioned directory.
				...(includeLegacySolveStatus && {
					solved: Boolean(node.answer),
				}),
			});
		}
	}
	return {
		owner,
		guildId,
		huntId,
		name: document.name,
		revision,
		puzzles,
		rounds,
	};
}

export function useCompanionBridge(
	model: PuzzlehuntModel | undefined,
	getAuthenticatedOwner: (() => string | undefined) | undefined,
	openDraft: (draft: CompanionDraft) => void
) {
	useLayoutEffect(() => {
		if (!model || !getAuthenticatedOwner || window.top !== window) {
			return;
		}
		function handle(event: Event): CompanionResult {
			const owner = getAuthenticatedOwner();
			if (!owner) {
				return { ok: false, error: 'Sign in to this hunt first.' };
			}
			let request: unknown;
			if (
				event instanceof CustomEvent &&
				typeof event.detail === 'string'
			) {
				try {
					request = JSON.parse(event.detail);
				} catch {
					// Invalid JSON is not a request.
				}
			}
			if (!isCompanionRequest(request)) {
				return {
					ok: false,
					error: 'Invalid companion request. Drafts require an HTTPS URL without credentials.',
				};
			}
			const snapshot = model.committedSnapshot;
			if (request.type === 'directory') {
				return {
					ok: true,
					directory: directory(
						owner,
						snapshot,
						request.format === undefined
					),
				};
			}
			if (
				owner !== request.owner ||
				snapshot.guildId !== request.guildId ||
				snapshot.huntId !== request.huntId
			) {
				return {
					ok: false,
					error: 'The signed-in account or active hunt changed.',
				};
			}
			if (model.isPending) {
				return {
					ok: false,
					error: 'Wait for the pending hunt edit to finish.',
				};
			}
			openDraft(request.draft);
			return { ok: true };
		}
		const receive = (event: Event) => {
			document.dispatchEvent(
				new CustomEvent(companionResultEvent, {
					detail: JSON.stringify(handle(event)),
				})
			);
		};
		document.addEventListener(companionRequestEvent, receive);
		if (getAuthenticatedOwner()) {
			document.dispatchEvent(new CustomEvent(companionReadyEvent));
		}
		return () =>
			document.removeEventListener(companionRequestEvent, receive);
	}, [model, getAuthenticatedOwner, openDraft]);
}
