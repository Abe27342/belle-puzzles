import type { RequestHandler } from 'express';
import { snowflake } from '@belle-puzzles/puzzlehunt-model/document';
import type { HuntScope } from '@belle-puzzles/puzzlehunt-model/document';
import type { PuzzlehuntAppOptions } from '../app.js';
import { HuntChangesUnavailableError } from '../changes.js';
import type { HuntTelemetry, StreamEnd } from '../telemetry.js';

export function createObserveChangesHandler(
	options: Pick<PuzzlehuntAppOptions, 'store' | 'changes'>,
	telemetry: HuntTelemetry
): RequestHandler {
	return async function observeChanges(req, res) {
		if (res.destroyed) {
			return;
		}
		const scope: HuntScope = {
			guildId: snowflake(req.params.guildId),
			huntId: req.params.huntId,
		};
		let highest = -1;
		let disconnected = false;
		let cleaned = false;
		let heartbeat: ReturnType<typeof setInterval> | undefined;
		let rotation: ReturnType<typeof setTimeout> | undefined;
		let unsubscribe: (() => void) | undefined;
		let endStream: ((reason: StreamEnd) => void) | undefined;
		const cleanup = (reason: StreamEnd) => {
			if (cleaned) {
				return;
			}
			cleaned = true;
			clearInterval(heartbeat);
			clearTimeout(rotation);
			unsubscribe?.();
			endStream?.(reason);
		};
		const write = (revision: number) => {
			if (cleaned || revision <= highest) {
				return;
			}
			highest = revision;
			if (
				!res.write(
					`event: revision\ndata: ${JSON.stringify({
						huntId: scope.huntId,
						revision,
					})}\n\n`
				)
			) {
				cleanup('backpressure');
				res.end();
			}
		};
		res.once('close', () => cleanup('client_close'));
		// Register before the baseline read; hints received during that read are coalesced.
		unsubscribe = options.changes.subscribe(
			scope.huntId,
			(revision) => {
				if (res.headersSent) {
					write(revision);
				} else {
					highest = Math.max(highest, revision);
				}
			},
			() => {
				disconnected = true;
				cleanup('feed_closed');
				if (res.headersSent) {
					res.end();
				}
			}
		);
		if (cleaned) {
			unsubscribe();
		}
		try {
			const baseline = await options.store.readRevision(scope);
			if (disconnected) {
				throw new HuntChangesUnavailableError();
			}
			if (cleaned) {
				return;
			}
			const initial = Math.max(baseline, highest);
			highest = -1;
			res.status(200).set({
				'Content-Type': 'text/event-stream; charset=utf-8',
				'Cache-Control': 'no-store, no-transform',
				'X-Accel-Buffering': 'no',
			});
			if (req.method === 'HEAD') {
				cleanup('client_close');
				res.end();
				return;
			}
			res.flushHeaders();
			endStream = telemetry.openStream();
			write(initial);
			if (cleaned) {
				return;
			}
			heartbeat = setInterval(() => {
				if (!res.write(': keepalive\n\n')) {
					cleanup('backpressure');
					res.end();
				}
			}, 15000);
			heartbeat.unref();
			rotation = setTimeout(() => {
				cleanup('rotation');
				res.end();
			}, 180000);
			rotation.unref();
		} catch (error) {
			cleanup('error');
			throw error;
		}
	};
}
