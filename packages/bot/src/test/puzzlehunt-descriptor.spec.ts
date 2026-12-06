import { describe, expect, it } from 'vitest';
import {
	parsePuzzlehuntDescriptor,
	parsePuzzlehuntPin,
} from '@belle-puzzles/puzzlehunt-model/http';

describe('Backend pins and public descriptors', () => {
	const fluid = {
		name: 'Legacy',
		fluidFileId: 'file-id',
		googleFolderId: 'folder',
		indexId: 'index',
		allPuzzlesRoleId: 'role',
	};
	it('keeps legacy Fluid pins readable without inferring a backend from environment', () => {
		expect(parsePuzzlehuntPin(fluid)).toEqual(fluid);
		expect(
			parsePuzzlehuntDescriptor({ backend: 'fluid', ...fluid })
		).toEqual({ backend: 'fluid', ...fluid });
	});
	it('accepts only the versioned guild-scoped marker, never a URL or active pointer', () => {
		const pin = { version: 1, backend: 'postgres', guildId: '123' };
		expect(parsePuzzlehuntPin(pin)).toEqual(pin);
		for (const bad of [
			{ ...pin, version: 2 },
			{ ...pin, huntId: crypto.randomUUID() },
			{ ...pin, serviceUrl: 'https://attacker.example' },
			{ ...pin, ...fluid },
			{ ...fluid, backend: 'unknown' },
		])
			expect(() => parsePuzzlehuntPin(bad)).toThrow();
	});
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
		const { loggingChannelIds, ...configuration } = descriptor.configuration;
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
