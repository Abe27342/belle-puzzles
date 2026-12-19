import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServerLogger } from '../server-log.js';

const log = createServerLogger<{
	'test.operation': { operation: string };
	'test.fields': Record<string, string>;
}>('test');

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

describe('server log records', () => {
	it('writes one JSON argument without exposing error messages, headers, or absolute paths', () => {
		const sink = vi.spyOn(console, 'error').mockImplementation(() => {});
		const message =
			'private-puzzle-answer\n    at /credentials/private-file.js:2:1';
		const error = Object.assign(new TypeError(message), {
			config: { headers: { authorization: 'private-bearer' } },
			code: 'ECONNRESET',
		});
		error.stack = `TypeError: ${message}\n    at send (/private-dir/send.js:10:4)\n    at handle (/private-dir/handle.js:4:5)`;

		log('error', 'test.operation', { operation: 'submit_command' }, error);

		expect(sink).toHaveBeenCalledTimes(1);
		expect(sink.mock.calls[0]).toHaveLength(1);
		const [line] = sink.mock.calls[0];
		expect(line).not.toMatch(/[\r\n]|private-/);
		expect(JSON.parse(line)).toEqual({
			time: expect.any(String),
			level: 'error',
			event: 'test.operation',
			component: 'test',
			operation: 'submit_command',
			error: {
				type: 'TypeError',
				code: 'ECONNRESET',
				stack: 'send.js:10:4\nhandle.js:4:5',
			},
		});
	});

	it('bounds the encoded UTF-8 line, including JSON escaping and the newline', () => {
		const sink = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const fields = Object.fromEntries(
			Array.from({ length: 10 }, (_, n) => [
				`field${n}`,
				'\u0000'.repeat(500),
			])
		);
		log('warn', 'test.fields', fields);
		const [line] = sink.mock.calls[0];
		expect(Buffer.byteLength(line) + 1).toBeLessThanOrEqual(4096);
		expect(JSON.parse(line)).toMatchObject({
			event: 'test.fields',
			truncated: true,
		});
	});

	it('keeps debug off by default and supports changing the minimum level', () => {
		const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
		const info = vi.spyOn(console, 'info').mockImplementation(() => {});
		vi.stubEnv('BELLE_LOG_LEVEL', '');
		log('debug', 'test.fields', {});
		expect(debug).not.toHaveBeenCalled();
		vi.stubEnv('BELLE_LOG_LEVEL', 'debug');
		log('debug', 'test.fields', {});
		expect(debug).toHaveBeenCalledOnce();
		vi.stubEnv('BELLE_LOG_LEVEL', 'warn');
		log('info', 'test.fields', {});
		expect(info).not.toHaveBeenCalled();
	});
});
