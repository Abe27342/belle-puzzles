import { guildRoute } from './guild-routing.js';

export interface PostgresHuntConfiguration {
	readonly guildIds: readonly string[];
	readonly databaseUrl: string;
	readonly serviceBaseUrl: string;
}

export function postgresHuntForGuild<
	T extends { readonly guildIds: readonly string[] }
>(backend: T | undefined, guildId: string): T | undefined {
	return backend?.guildIds.includes(guildId) ? backend : undefined;
}

function ids(value: string | undefined, name: string): string[] {
	const result = value?.split(',').map((id) => id.trim());
	if (!result?.length || result.some((id) => !/^[0-9]{1,20}$/.test(id))) {
		throw new Error(`${name} must contain explicit Discord guild IDs.`);
	}
	return [...new Set(result)];
}

function connectionUrl(
	value: string | undefined,
	name: string,
	protocols: string[],
	allowRemoteDatabase = false
): URL {
	let url: URL;
	try {
		url = new URL(value ?? '');
	} catch {
		throw new Error(`${name} must be an explicit URL.`);
	}
	if (protocols.includes(url.protocol) && url.hostname && !url.hash) {
		if (allowRemoteDatabase && url.search === '?sslmode=verify-full')
			return url;
		if (
			['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
			!url.search
		)
			return url;
	}
	throw new Error(
		allowRemoteDatabase
			? `${name} must use PostgreSQL on loopback or specify only ?sslmode=verify-full.`
			: `${name} must use loopback without query overrides or fragments.`
	);
}

export const hostedServicePath = '/puzzlehunt';

export function readPuzzlehuntServiceToken(
	environment: Readonly<Record<string, string | undefined>>
): string {
	const token = environment.PUZZLEHUNT_SERVICE_TOKEN;
	if (!token || !/^\S{32,}$/.test(token)) {
		throw new Error(
			'PUZZLEHUNT_SERVICE_TOKEN requires at least 32 non-whitespace characters.'
		);
	}
	return token;
}

/** DATABASE_URL alone never opts a bot into PostgreSQL. */
export function readPostgresHuntConfiguration(
	environment: Readonly<Record<string, string | undefined>>,
	cohostedPort?: number
): PostgresHuntConfiguration | undefined {
	if (environment.POSTGRES_HUNT_GUILD_IDS === undefined) return undefined;
	const guildIds = ids(
		environment.POSTGRES_HUNT_GUILD_IDS,
		'POSTGRES_HUNT_GUILD_IDS'
	).filter(
		guildRoute(
			environment.GUILD_ALLOW_LIST?.split(',').map((id) => id.trim()),
			environment.GUILD_BLOCK_LIST?.split(',').map((id) => id.trim())
		)
	);
	if (!guildIds.length) return undefined;
	connectionUrl(
		environment.DATABASE_URL,
		'DATABASE_URL',
		['postgres:', 'postgresql:'],
		cohostedPort !== undefined
	);
	const service = connectionUrl(
		cohostedPort === undefined
			? environment.PUZZLEHUNT_SERVICE_BASE_URL
			: `http://127.0.0.1:${cohostedPort}${hostedServicePath}`,
		'PUZZLEHUNT_SERVICE_BASE_URL',
		['http:', 'https:']
	);
	if (service.username || service.password) {
		throw new Error(
			'PUZZLEHUNT_SERVICE_BASE_URL must not contain credentials.'
		);
	}
	readPuzzlehuntServiceToken(environment);
	if (!/^[0-9]{1,20}$/.test(environment.CLIENT_ID ?? '')) {
		throw new Error('CLIENT_ID must be the Discord application ID.');
	}
	if (
		environment.VITE_BELLE_BOT_CLIENT_ID !== undefined &&
		environment.VITE_BELLE_BOT_CLIENT_ID !== environment.CLIENT_ID
	) {
		throw new Error(
			'CLIENT_ID and service/browser VITE_BELLE_BOT_CLIENT_ID must match.'
		);
	}
	return {
		guildIds,
		databaseUrl: environment.DATABASE_URL,
		serviceBaseUrl: service.href.replace(/\/+$/, ''),
	};
}
