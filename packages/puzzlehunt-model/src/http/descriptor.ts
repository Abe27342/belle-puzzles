import { z } from 'zod';
import { isUuid } from '../document.js';

const text = z.string().min(1);

export const configuredHuntSchema = z.object({
	googleFolderId: text,
	indexId: text,
	allPuzzlesRoleId: text,
	loggingChannelIds: z
		.object({
			puzzleAdd: text,
			puzzleSolve: text,
			puzzleStatusUpdate: text,
		})
		.optional(),
});

const descriptor = z.object({
	backend: z.literal('postgres'),
	guildId: text,
	huntId: text.refine(isUuid, 'Expected a lowercase hunt UUID.'),
	name: text,
	configuration: configuredHuntSchema,
});

/**
 * Public display/load metadata only. Never includes credentials or a service destination.
 *
 * @remarks
 * The bot identifies the active PostgreSQL hunt. Consumers must load that exact
 * guild/hunt scope through their configured HTTP origin rather than guessing the
 * active hunt or accepting a destination from metadata.
 * {@link parsePuzzlehuntDescriptor} validates the shape and strips unknown fields.
 */
export type PuzzlehuntDescriptor = z.infer<typeof descriptor>;
export type PostgresHuntDescriptor = PuzzlehuntDescriptor;

/**
 * Parse an opaque hunt metadata response into a {@link PuzzlehuntDescriptor}.
 */
export function parsePuzzlehuntDescriptor(
	value: unknown
): PuzzlehuntDescriptor {
	return descriptor.parse(value);
}
