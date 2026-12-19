import type { RequestHandler } from 'express';
import { snowflake } from '@belle-puzzles/puzzlehunt-model/document';
import type { HuntScope } from '@belle-puzzles/puzzlehunt-model/document';
import {
	decodeHuntCommandRequest,
	decodeHuntRevision,
} from '@belle-puzzles/puzzlehunt-model/http';
import type { PuzzlehuntAppOptions } from '../app.js';
import type { HuntTelemetry } from '../telemetry.js';
import { createServerLogger } from '../server-log.js';

const log = createServerLogger<{
	'hunt.command.committed_response_failed': { replayed: boolean };
}>('hunt-api');

export const requireJsonCommandBody: RequestHandler = function requireJson(
	req,
	res,
	next
) {
	if (!req.is('application/json')) {
		res.status(415).json({
			error: {
				code: 'invalid-command',
				message: 'Commands require application/json.',
			},
		});
		return;
	}
	next();
};

export function createSubmitCommandHandler(
	store: Pick<PuzzlehuntAppOptions['store'], 'submit' | 'readUpdates'>,
	telemetry: HuntTelemetry
): RequestHandler {
	return async function submitCommand(req, res) {
		const since =
			req.query.since === undefined
				? undefined
				: decodeHuntRevision(req.query.since);
		const request = decodeHuntCommandRequest(req.body);
		const scope: HuntScope = {
			guildId: snowflake(req.params.guildId),
			huntId: req.params.huntId,
		};
		const result = await telemetry.phase('command.commit', () =>
			store.submit(scope, request)
		);
		if (since === undefined) {
			res.json(result);
			return;
		}
		try {
			// A later consistent read may include newer writes; the original receipt stays intact.
			const update = await telemetry.phase('command.readback', () =>
				store.readUpdates(scope, since)
			);
			res.json({
				receipt: result.receipt,
				replayed: result.replayed,
				update,
			});
		} catch (error) {
			// Even a not-found read is not a rejection of the already committed command.
			log(
				'error',
				'hunt.command.committed_response_failed',
				{ replayed: result.replayed },
				error
			);
			throw new Error(
				'Hunt command committed but its synchronization response failed.',
				{ cause: error }
			);
		}
	};
}
