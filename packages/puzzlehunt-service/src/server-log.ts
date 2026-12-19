type Level = 'debug' | 'info' | 'warn' | 'error';
type Scalar = string | number | boolean | null | undefined;
const priority = { debug: 0, info: 1, warn: 2, error: 3 };

function minimumLevel(): Level {
	const value = process.env.BELLE_LOG_LEVEL;
	return value === 'debug' || value === 'warn' || value === 'error'
		? value
		: 'info';
}

export function isDebugLogging(): boolean {
	return minimumLevel() === 'debug';
}

const knownCodes = new Set([
	'ECONNREFUSED',
	'ECONNRESET',
	'ENOTFOUND',
	'ETIMEDOUT',
	'EAI_AGAIN',
	'EADDRINUSE',
	'ENETUNREACH',
	'EPIPE',
	'ERR_TLS_CERT_ALTNAME_INVALID',
	'28P01',
	'3D000',
	'42P01',
	'53300',
	'57P01',
	'23505',
	'40001',
	'40P01',
]);

function errorDetails(error: unknown) {
	if (!(error instanceof Error)) {
		return { type: 'UnknownError' };
	}
	const type = [
		'TypeError',
		'RangeError',
		'SyntaxError',
		'AbortError',
	].includes(error.name)
		? error.name
		: 'Error';
	const code =
		'code' in error &&
		typeof error.code === 'string' &&
		knownCodes.has(error.code)
			? error.code
			: undefined;
	// Messages (even their second and later lines), HTTP configs and absolute
	// paths can contain credentials. Keep only source locations from V8 frames.
	const header = error.message
		? `${error.name}: ${error.message}`
		: error.name;
	const rawStack = error.stack;
	const stack =
		typeof rawStack === 'string' && rawStack.startsWith(`${header}\n`)
			? rawStack
					.slice(header.length + 1)
					.split('\n', 8)
					.flatMap((line) => {
						const match =
							/^\s+at .*[\\/](?<site>[\w.-]{1,80}\.[cm]?[jt]s:\d{1,8}:\d{1,8})\)?$/.exec(
								line
							);
						return match?.groups ? [match.groups.site] : [];
					})
					.join('\n')
			: undefined;
	return { type, code, stack: stack || undefined };
}

/**
 * Declare allowed fields per event at the call site. Only pass known-safe
 * labels and measurements, never identifiers, free text, URLs or payloads.
 */
export function createServerLogger<
	Events extends { [E in keyof Events]: { [F in keyof Events[E]]: Scalar } }
>(component: string) {
	return function log<E extends keyof Events & string>(
		level: Level,
		event: E,
		fields: Events[E],
		error?: unknown
	): void {
		if (priority[level] < priority[minimumLevel()]) {
			return;
		}
		const record = {
			time: new Date().toISOString(),
			level,
			component,
			event,
			...(error !== undefined && {
				error: {
					...errorDetails(error),
					...(error instanceof Error &&
						error.cause instanceof Error && {
							cause: errorDetails(error.cause),
						}),
				},
			}),
		};
		// Stay below a 4 KiB pipe write (including newline); don't split an
		// oversized event into unrelated rows or truncate serialized JSON.
		const values: Record<string, Scalar> = {};
		for (const [key, value] of Object.entries<Scalar>(fields)) {
			values[key] =
				typeof value === 'string' ? value.slice(0, 256) : value;
		}
		const line = JSON.stringify({ ...values, ...record });
		console[level](
			Buffer.byteLength(line) < 4096
				? line
				: JSON.stringify({ ...record, truncated: true })
		);
	};
}
