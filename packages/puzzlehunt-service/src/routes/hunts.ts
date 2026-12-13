import { Router, json } from 'express';
import type { RequestHandler } from 'express';
import {
	HuntCommandError,
	isUuid,
	snowflake,
} from '@belle-puzzles/puzzlehunt-model/document';
import type { HuntScope } from '@belle-puzzles/puzzlehunt-model/document';
import {
	decodeHuntCreateRequest,
	decodeHuntRevision,
	decodeHuntSelectionRequest,
} from '@belle-puzzles/puzzlehunt-model/http';
import type { PuzzlehuntAppOptions } from '../app.js';
import { createRequestLimits } from '../request-limits.js';
import { asyncHandler, methodNotAllowed } from '../middleware.js';
import { noopHuntTelemetry } from '../telemetry.js';
import { createDeltaReader } from '../deltaReads.js';
import { createObserveChangesHandler } from './changes.js';
import {
	createSubmitCommandHandler,
	requireJsonCommandBody,
} from './commands.js';

const huntPath = '/guilds/:guildId/hunts/:huntId';
const commandPath = `${huntPath}/commands`;

export function createHuntRouter(options: PuzzlehuntAppOptions): Router {
	const router = Router();
	const telemetry = options.telemetry ?? noopHuntTelemetry;
	const limits = options.requestLimits ?? createRequestLimits();
	router.param('guildId', function traceHuntRequest(req, res, next) {
		// Start the request span before the guild check so it includes authorization.
		// Use the Express route template to keep user input out of operation labels.
		if (req.method === 'POST' && req.route?.path === commandPath) {
			telemetry.request('submit_command', res, next);
		} else if (req.method === 'GET' && req.route?.path === huntPath) {
			telemetry.request(
				req.query.since === undefined ? 'read_snapshot' : 'read_delta',
				res,
				next
			);
		} else {
			next();
		}
	});
	router.param(
		'guildId',
		function recognizeTrustedService(req, res, next, guildId: string) {
			res.locals.huntPrincipal = options.authorize.authorizeService?.(
				req.headers.authorization,
				guildId
			);
			next();
		}
	);
	router.param('guildId', limits.ip);
	router.param(
		'guildId',
		function authorizeGuild(req, res, next, guildId: string) {
			if (res.locals.huntPrincipal?.kind === 'service') {
				return next();
			}
			void telemetry
				.phase('guild.authorize', () =>
					options.authorize(req.headers.authorization, guildId)
				)
				.then((principal) => {
					res.locals.huntPrincipal = principal;
					next();
				}, next);
		}
	);
	router.param('guildId', limits.user);
	router.param(
		'huntId',
		function validateHuntId(_req, _res, next, huntId: string) {
			if (!isUuid(huntId)) {
				next(
					new HuntCommandError(
						'invalid-command',
						'Expected a lowercase hunt UUID.'
					)
				);
				return;
			}
			next();
		}
	);

	const readActiveHunt: RequestHandler = async function readActiveHunt(
		req,
		res
	) {
		res.json(await options.store.readActive(req.params.guildId));
	};
	const readDelta = createDeltaReader(options.store);
	const readHunt: RequestHandler = async function readHunt(req, res) {
		const scope: HuntScope = {
			guildId: snowflake(req.params.guildId),
			huntId: req.params.huntId,
		};
		const read = async () =>
			req.query.since === undefined
				? options.store.read(scope)
				: readDelta(scope, decodeHuntRevision(req.query.since));
		res.json(await telemetry.phase('hunt.read', read));
	};
	const listHunts: RequestHandler = async function listHunts(req, res) {
		res.json(await options.store.list(req.params.guildId));
	};
	const createHunt: RequestHandler = async function createHunt(req, res) {
		const request = decodeHuntCreateRequest(req.body);
		res.status(201).json(
			await options.store.create(req.params.guildId, request)
		);
	};
	const selectActiveHunt: RequestHandler = async function selectActiveHunt(
		req,
		res
	) {
		const { huntId } = decodeHuntSelectionRequest(req.body);
		res.json(
			await options.store.selectActive({
				guildId: snowflake(req.params.guildId),
				huntId,
			})
		);
	};
	const jsonBody = [
		requireJsonCommandBody,
		json({ limit: 1024 * 1024, strict: true, inflate: false }),
	];

	router
		.route('/guilds/:guildId/hunts')
		.get(asyncHandler(listHunts))
		.post(...jsonBody, asyncHandler(createHunt))
		.all(
			methodNotAllowed(
				'GET, HEAD, POST',
				'Use GET to list hunts or POST to create a hunt.'
			)
		);
	router
		.route('/guilds/:guildId/hunts/active')
		.get(asyncHandler(readActiveHunt))
		.put(...jsonBody, asyncHandler(selectActiveHunt))
		.all(
			methodNotAllowed(
				'GET, HEAD, PUT',
				'Use GET to read or PUT to select the active hunt.'
			)
		);
	router
		.route(huntPath)
		.get(asyncHandler(readHunt))
		.all(methodNotAllowed('GET, HEAD', 'Use GET to read a hunt.'));
	router
		.route('/guilds/:guildId/hunts/:huntId/changes')
		.get(asyncHandler(createObserveChangesHandler(options, telemetry)))
		.all(methodNotAllowed('GET, HEAD', 'Use GET to observe a hunt.'));
	router
		.route(commandPath)
		.post(
			requireJsonCommandBody,
			json({ limit: 1024 * 1024, strict: true, inflate: false }),
			asyncHandler(createSubmitCommandHandler(options.store, telemetry))
		)
		.all(methodNotAllowed('POST', 'Use POST to submit a command.'));
	return router;
}
