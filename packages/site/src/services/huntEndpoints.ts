interface HuntEnvironment {
	MODE: string;
	PROD: boolean;
	VITE_BELLE_BOT_CLIENT_ID?: string;
	VITE_BELLE_BOT_BASE_URL?: string;
	VITE_PUZZLEHUNT_SERVICE_BASE_URL?: string;
	VITE_COMBINED_HOST_ORIGIN?: string;
}

interface HuntEndpoints {
	botBaseUrl: string;
	documentBaseUrl: string;
}

function isLoopback(hostname: string): boolean {
	return ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
}

function requireOrigin(value: string | undefined, local: boolean): string {
	const invalidOrigin = local
		? 'Local hunt APIs must use loopback HTTP origins.'
		: 'Set VITE_COMBINED_HOST_ORIGIN to the combined host HTTPS origin, without a path, credentials, query, or fragment.';
	let url: URL;
	try {
		url = new URL(value ?? '');
	} catch {
		throw new Error(invalidOrigin);
	}
	if (
		(local
			? url.protocol !== 'http:' || !isLoopback(url.hostname)
			: url.protocol !== 'https:') ||
		(value !== url.origin && value !== `${url.origin}/`)
	) {
		throw new Error(invalidOrigin);
	}
	return url.origin;
}

function requireClientId(value: string | undefined) {
	if (!/^\d{17,20}$/.test(value ?? '')) {
		throw new Error(
			'Set VITE_BELLE_BOT_CLIENT_ID to the bot application ID.'
		);
	}
}

export function isCombinedHostMode(mode: string): boolean {
	return ['combined-host', 'production', 'remote-bot'].includes(mode);
}

/** The same validation is used by Vite before it emits a hosted build. */
export function combinedHostEndpoints(
	origin: string | undefined,
	clientId: string | undefined
): HuntEndpoints {
	const botBaseUrl = requireOrigin(origin, false);
	requireClientId(clientId);
	return { botBaseUrl, documentBaseUrl: `${botBaseUrl}/puzzlehunt` };
}

/** Build configuration, never guild metadata, chooses the bearer token destinations. */
export function readHuntEndpoints(
	env: HuntEnvironment,
	page: Pick<Location, 'hostname' | 'protocol'>
): HuntEndpoints {
	if (isCombinedHostMode(env.MODE)) {
		return combinedHostEndpoints(
			env.VITE_COMBINED_HOST_ORIGIN,
			env.VITE_BELLE_BOT_CLIENT_ID
		);
	}
	if (['local-postgres', 'development', 'test'].includes(env.MODE)) {
		if (
			env.PROD ||
			page.protocol !== 'http:' ||
			!isLoopback(page.hostname)
		) {
			throw new Error(
				'Local PostgreSQL hunts require a loopback HTTP development page.'
			);
		}
		requireClientId(env.VITE_BELLE_BOT_CLIENT_ID);
		return {
			botBaseUrl: requireOrigin(env.VITE_BELLE_BOT_BASE_URL, true),
			documentBaseUrl: requireOrigin(
				env.VITE_PUZZLEHUNT_SERVICE_BASE_URL,
				true
			),
		};
	}
	throw new Error(`Unsupported hunt configuration mode: ${env.MODE}`);
}
