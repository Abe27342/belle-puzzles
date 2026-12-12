import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';

const defaultLimits = { ipRequestsPerMinute: 6000, userRequestsPerMinute: 120 };
type LimitConfiguration = typeof defaultLimits;

export function readRequestLimitConfiguration(
	environment: Readonly<Record<string, string | undefined>>
): LimitConfiguration {
	function read(name: string, fallback: number): number {
		const text = environment[name];
		if (text === undefined) return fallback;
		const value = Number(text);
		if (!/^\d+$/.test(text) || !Number.isSafeInteger(value) || value < 1)
			throw new Error(`${name} must be a positive safe integer.`);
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
	/** Run only after authentication has set res.locals.discordUserId. */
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
		standardHeaders: 'draft-8' as const,
		legacyHeaders: false,
		handler: ((_req, _res, next) =>
			next(new RequestQuotaError())) satisfies RequestHandler,
	};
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
				const id: unknown = res.locals.discordUserId;
				if (typeof id !== 'string' || !id)
					throw new Error('Expected an authenticated Discord user.');
				return id;
			},
		}),
	};
}
