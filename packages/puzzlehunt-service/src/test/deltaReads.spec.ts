import { describe, expect, it, vi } from 'vitest';
import {
	snowflake,
	type HuntStateUpdate,
} from '@belle-puzzles/puzzlehunt-model/document';
import { createDeltaReader } from '../deltaReads.js';

const scope = {
	guildId: snowflake('1'),
	huntId: '00000000-0000-4000-8000-000000000001',
};
const update: HuntStateUpdate = {
	type: 'snapshot',
	snapshot: {
		...scope,
		revision: 400,
		schemaVersion: 1,
		document: { name: 'Hunt', configuration: {}, nodes: {} },
	},
};

describe('in-flight delta reads', () => {
	it('separates guilds, hunts and base revisions', async () => {
		const readUpdates = vi.fn(async () => update);
		const read = createDeltaReader({ readUpdates });
		const reads = [
			read(scope, 400),
			read({ ...scope, guildId: snowflake('2') }, 400),
			read(
				{ ...scope, huntId: '00000000-0000-4000-8000-000000000002' },
				400
			),
			read(scope, 401),
		];
		expect(read({ ...scope }, 400)).toBe(reads[0]);
		await Promise.all(reads);
		expect(readUpdates).toHaveBeenCalledTimes(4);
	});

	it('allows a new attempt after a shared failure', async () => {
		const error = new Error('read failed');
		const readUpdates = vi
			.fn(async () => update)
			.mockRejectedValueOnce(error);
		const read = createDeltaReader({ readUpdates });
		const first = read(scope, 400);
		expect(read(scope, 400)).toBe(first);
		await expect(first).rejects.toBe(error);
		expect(await read(scope, 400)).toBe(update);
		expect(readUpdates).toHaveBeenCalledTimes(2);
	});

	it('does not remove a pending replacement when the evicted read settles', async () => {
		let resolve!: (value: HuntStateUpdate) => void;
		const pending = new Promise<HuntStateUpdate>(
			(done) => (resolve = done)
		);
		const readUpdates = vi
			.fn(async (): Promise<HuntStateUpdate> => update)
			.mockResolvedValueOnce(update)
			.mockResolvedValueOnce(update)
			.mockReturnValueOnce(pending);
		const read = createDeltaReader({ readUpdates }, 1);
		const old = read(scope, 400);
		const other = read(scope, 401);
		const replacement = read(scope, 400);
		await Promise.all([old, other]);
		expect(read(scope, 400)).toBe(replacement);
		resolve(update);
		await replacement;
		expect(readUpdates).toHaveBeenCalledTimes(3);
	});
});
