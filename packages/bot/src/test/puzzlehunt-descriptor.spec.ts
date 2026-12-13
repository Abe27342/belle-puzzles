import { describe, expect, it } from 'vitest';
import { parsePuzzlehuntDescriptor } from '@belle-puzzles/puzzlehunt-model/http';

describe('Public hunt descriptors', () => {
	it('constructs a small exact PostgreSQL DTO and rejects incomplete configuration', () => {
		const descriptor = {
			backend: 'postgres',
			guildId: '123',
			huntId: crypto.randomUUID(),
			name: 'Local',
			configuration: {
				googleFolderId: 'folder',
				indexId: 'index',
				allPuzzlesRoleId: 'role',
				loggingChannelIds: {
					puzzleAdd: 'log',
					puzzleSolve: 'log',
					puzzleStatusUpdate: 'status',
				},
			},
		};
		const { loggingChannelIds, ...configuration } =
			descriptor.configuration;
		const withoutLogs = { ...descriptor, configuration };
		expect(parsePuzzlehuntDescriptor(withoutLogs)).toStrictEqual(
			withoutLogs
		);
		expect(
			parsePuzzlehuntDescriptor({
				...descriptor,
				serviceToken: 'not-public',
				huntContextMessage: {},
			})
		).toEqual(descriptor);
		expect(() =>
			parsePuzzlehuntDescriptor({ ...descriptor, configuration: {} })
		).toThrow();
		expect(() =>
			parsePuzzlehuntDescriptor({
				...descriptor,
				configuration: {
					...configuration,
					loggingChannelIds: {
						puzzleAdd: loggingChannelIds.puzzleAdd,
					},
				},
			})
		).toThrow();
	});
});
