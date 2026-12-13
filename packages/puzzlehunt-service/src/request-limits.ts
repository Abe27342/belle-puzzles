import type { RequestHandler } from 'express';
import { rateLimit, type Options } from 'express-rate-limit';
import type { HuntPrincipal } from './app.js';

const defaultLimits = { ipRequestsPerMinute: 6000, userRequestsPerMinute: 120 };
type LimitConfiguration = typeof defaultLimits;

export function readRequestLimitConfiguration(
	environment: Readonly<Record<string, string | undefined>>
): LimitConfiguration {
	function read(name: string, fallback: number): number {
		const text = environment[name];
		if (text === undefined) {
			return fallback;
		}
		const value = Number(text);
		if (!/^\d+$/.test(text) || !Number.isSafeInteger(value) || value < 1) {
			throw new Error(`${name} must be a positive safe integer.`);
		}
		return value;
	}
	return {
		ipRequestsPerMinute: read(
			'PUZZLEHUNT_IP_REQUESTS_PER_MINUTE',
			defaultLimits.ipRequestsPerMinute
		),
		userRequestsPerMinute: read(
			'PUZZLEHUNT_USER_REQUESTS_PER_MINUTE',
			defaultLimits.userRequestsPerMinute
		),
	};
}

export interface RequestLimits {
	readonly ip: RequestHandler;
	/** Run only after authentication has set res.locals.huntPrincipal. */
	readonly user: RequestHandler;
}

export class RequestQuotaError extends Error {
	constructor() {
		super('Too many requests. Try again later.');
	}
}

export function createRequestLimits({
	ipRequestsPerMinute = defaultLimits.ipRequestsPerMinute,
	userRequestsPerMinute = defaultLimits.userRequestsPerMinute,
}: Partial<LimitConfiguration> = {}): RequestLimits {
	const options = {
		windowMs: 60_000,
		skip: (_req, res) => res.locals.huntPrincipal?.kind === 'service',
		standardHeaders: 'draft-8',
		legacyHeaders: false,
		handler: (_req, _res, next) => next(new RequestQuotaError()),
	} satisfies Partial<Options>;
	return {
		ip: rateLimit({
			...options,
			limit: ipRequestsPerMinute,
			identifier: 'ip',
		}),
		user: rateLimit({
			...options,
			limit: userRequestsPerMinute,
			identifier: 'user',
			keyGenerator: (_req, res) => {
				const principal: HuntPrincipal | undefined =
					res.locals.huntPrincipal;
				if (
					principal?.kind !== 'user' ||
					typeof principal.userId !== 'string' ||
					!principal.userId
				) {
					throw new Error('Expected an authenticated Discord user.');
				}
				return principal.userId;
			},
		}),
	};
}
