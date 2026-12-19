import express from 'express';
import cors from 'cors';
import { HuntCommandError } from '@belle-puzzles/puzzlehunt-model/document';
import type { PostgresPuzzlehuntStore } from '@belle-puzzles/puzzlehunt-model/postgres';
import type { HuntChangeFeed } from './changes.js';
import { createErrorHandler } from './middleware.js';
import { createHuntRouter } from './routes/hunts.js';
import type { RequestLimits } from './request-limits.js';
import type { HuntTelemetry } from './telemetry.js';
export {
	HuntChangesUnavailableError,
	PostgresHuntChangeFeed,
} from './changes.js';
export type { HuntChangeFeed, HuntListenerConnection } from './changes.js';
export { createDiscordHuntAuthorizer } from './auth.js';

export type HuntPrincipal =
	| { readonly kind: 'service' }
	| { readonly kind: 'user'; readonly userId: string };

export interface HuntAuthorizer {
	(
		authorization: string | undefined,
		guildId: string
	): Promise<HuntPrincipal>;
	/** Optional local grant for this guild. A miss continues through IP quota and normal authorization. */
	authorizeService?(
		authorization: string | undefined,
		guildId: string
	): Extract<HuntPrincipal, { kind: 'service' }> | undefined;
}

export interface PuzzlehuntAppOptions {
	readonly store: Pick<
		PostgresPuzzlehuntStore,
		| 'read'
		| 'readActive'
		| 'submit'
		| 'readUpdates'
		| 'readRevision'
		| 'create'
		| 'list'
		| 'selectActive'
	>;
	readonly changes: HuntChangeFeed;
	readonly authorize: HuntAuthorizer;
	readonly requestLimits?: RequestLimits;
	readonly allowedOrigins?: readonly string[];
	/** Observes unexpected errors after the middleware logs them. */
	readonly onError?: (error: unknown) => void;
	readonly telemetry?: HuntTelemetry;
}

/** Construction has no network or environment side effects; the host owns dependencies and listen/close. */
export function createPuzzlehuntApp(
	options: PuzzlehuntAppOptions
): express.Express {
	const app = express();
	const origins = options.allowedOrigins ?? [];
	app.disable('x-powered-by');
	app.disable('etag');
	app.use(function enforceRequestPolicy(req, res, next) {
		res.set('Cache-Control', 'no-store');
		res.set('X-Content-Type-Options', 'nosniff');
		if (
			req.headers.origin !== undefined &&
			!origins.includes(req.headers.origin)
		) {
			next(
				new HuntCommandError(
					'forbidden',
					'This browser origin is not allowed.'
				)
			);
			return;
		}
		next();
	});
	app.use(
		cors({
			origin: [...origins],
			methods: ['GET', 'POST', 'PUT'],
			allowedHeaders: ['Authorization', 'Content-Type'],
			exposedHeaders: ['Retry-After'],
			maxAge: 600,
		})
	);
	app.get('/liveness', function liveness(_req, res) {
		res.sendStatus(200);
	});
	app.use(createHuntRouter(options));
	app.use(function notFound(_req, res) {
		res.status(404).json({
			error: { code: 'not-found', message: 'API route not found.' },
		});
	});
	app.use(createErrorHandler(options.onError));
	return app;
}
