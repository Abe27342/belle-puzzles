import { z } from 'zod';
import {
	createHuntDocument,
	isUuid,
	snowflake,
	validateHuntDocument,
	type DocumentNode,
	type HuntDocument,
	type Snowflake,
} from '../document.js';

const uuid = z.string().refine(isUuid, 'Expected a lowercase UUID.');
const discordId: z.ZodType<Snowflake> = z
	.string()
	.regex(/^\d+$/)
	.transform(snowflake);
const nonblank = z
	.string()
	.refine((s) => s.trim().length > 0, 'Expected a nonblank string.');
const association = z.strictObject({ channelId: discordId, roleId: discordId });
const common = { id: uuid, name: z.string(), url: z.string() };
const node = z.discriminatedUnion('type', [
	z.strictObject({
		...common,
		type: z.literal('round'),
		parentId: uuid.optional(),
		childIds: z.array(uuid),
		discordInfo: association
			.extend({ indexChannelId: discordId })
			.optional(),
	}),
	z.strictObject({
		...common,
		type: z.literal('puzzle'),
		parentId: uuid,
		discordInfo: association.optional(),
		sheetId: z.string().optional(),
		answer: z.string().optional(),
		status: z.string().optional(),
		lastStatusUpdate: z.number().optional(),
	}),
]);

const snapshot = z.object({
	// The pin can contain additional metadata which is not part of HuntDocument.
	metadata: z.object({
		name: nonblank,
		fluidFileId: nonblank,
		googleFolderId: nonblank,
		indexId: discordId,
		allPuzzlesRoleId: discordId,
	}),
	state: z.strictObject({
		guildId: discordId,
		rootIds: z.array(uuid),
		nodes: z.array(node),
		loggingChannelIds: z
			.strictObject({
				puzzleAdd: discordId,
				puzzleSolve: discordId,
				puzzleStatusUpdate: discordId,
			})
			.optional(),
	}),
});

/** Convert exporter v1 metadata and state; the caller verifies envelope provenance. */
export function convertFluidSnapshot(value: unknown): HuntDocument {
	const parsed = snapshot.safeParse(value);
	if (!parsed.success) {
		const issue = parsed.error.issues[0];
		// Paths contain schema field names and array offsets, never input values.
		// Do not stringify Zod errors: e.g. unexpected keys can contain secrets.
		const path = issue.path.join('.') || 'snapshot';
		const reason =
			issue.code === 'custom'
				? issue.message
				: issue.code === 'unrecognized_keys'
				? 'Unexpected field.'
				: 'Missing or invalid field.';
		throw new Error(`Invalid Fluid snapshot at ${path}: ${reason}`);
	}

	const { metadata, state } = parsed.data;
	const { name, googleFolderId, indexId, allPuzzlesRoleId } = metadata;
	const { loggingChannelIds } = state;
	const empty = createHuntDocument({
		name,
		configuration: {
			googleFolderId,
			indexId,
			allPuzzlesRoleId,
			...(loggingChannelIds === undefined ? {} : { loggingChannelIds }),
		},
	});
	const byId = new Map(state.nodes.map((n) => [n.id, n] as const));
	if (byId.size !== state.nodes.length)
		throw new Error('Duplicate node ID in state.nodes.');

	const nodes: Record<string, DocumentNode> = {};
	const pending: { id: string; position: number; parentId?: string }[] = [];
	function enqueueSiblings(ids: string[], parentId?: string): void {
		for (let position = ids.length - 1; position >= 0; position--)
			pending.push({ id: ids[position], position, parentId });
	}

	// Only ordered edges confer membership and position, not the flat nodes array.
	enqueueSiblings(state.rootIds);
	while (pending.length) {
		const { id, position, parentId } = pending.pop()!;
		const entry = byId.get(id);
		if (!entry)
			throw new Error('rootIds or childIds references an unknown node.');
		if (nodes[id])
			throw new Error('Repeated node reference in rootIds or childIds.');
		if (entry.parentId !== parentId)
			throw new Error(
				'Node parentId does not match rootIds or childIds.'
			);

		const { discordInfo, ...fields } = entry;
		const placement = {
			position,
			...(discordInfo === undefined ? {} : { discord: discordInfo }),
		};
		if (fields.type === 'round') {
			const { childIds, ...round } = fields;
			nodes[id] = { ...round, ...placement };
			enqueueSiblings(childIds, id);
		} else {
			nodes[id] = { ...fields, ...placement };
		}
	}
	if (Object.keys(nodes).length !== byId.size)
		throw new Error('Some nodes are unreachable from rootIds.');

	const document = { ...empty, nodes };
	validateHuntDocument(document);
	return document;
}
