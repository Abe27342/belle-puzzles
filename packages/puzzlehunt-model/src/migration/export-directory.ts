import { lstat, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { HuntDocument } from '../document.js';
import { convertFluidSnapshot } from './fluid-snapshot.js';

const id = z.string().regex(/^\d+$/);
const guild = z.object({ id, name: z.string() });
const fluid = z.object({
	endpoint: z.string().min(1),
	tenantId: z.string().optional(),
});
const header = {
	format: z.literal('belle-puzzlehunt-export'),
	schemaVersion: z.literal(1),
	exportId: z.uuid(),
};
const count = z.number().int().nonnegative();
const metadata = z.looseObject({ fluidFileId: z.string().min(1) });
const pin = z.object({
	channelId: id,
	messageId: id,
	authorId: id,
	content: z.string(),
	editedAt: z.string().nullable(),
	pinnedAt: z.string(),
});
const outcome = z.object({
	guild,
	status: z.enum(['exported', 'no-hunt', 'failed']),
	file: z.string().optional(),
	metadata: z.unknown().optional(),
	adminMessage: z.unknown().optional(),
});
const manifestSchema = z.object({
	...header,
	status: z.enum(['running', 'finished']),
	complete: z.boolean(),
	guildDiscoveryComplete: z.boolean(),
	source: z.object({ discordBotId: id, fluid }),
	counts: z.object({
		discovered: count,
		exported: count,
		noHunt: count,
		failed: count,
	}),
	guilds: z.array(outcome),
	failures: z.array(z.unknown()),
});
const snapshotEnvelope = z.object({
	...header,
	source: z.object({
		guild,
		adminMessage: pin,
		fluid: fluid.extend({
			documentId: z.string().min(1),
			model: z.literal('@fluid-experimental/tree'),
			writeFormat: z.literal('0.1.1'),
		}),
	}),
	metadata,
	state: z.object({ guildId: id }),
});

function parse<T>(schema: z.ZodType<T>, value: unknown, label: string): T {
	const parsed = schema.safeParse(value);
	if (!parsed.success) {
		const path = parsed.error.issues[0].path.join('.');
		throw new Error(`Invalid ${label}${path ? ` at ${path}` : ''}.`);
	}
	return parsed.data;
}

function parseJson(text: string, label: string): unknown {
	try {
		return JSON.parse(text);
	} catch (error) {
		if (error instanceof SyntaxError)
			throw new Error(`${label} is not valid JSON.`);
		throw error;
	}
}

async function readJson(directory: string, name: string) {
	const path = join(directory, name);
	if (!(await lstat(path)).isFile())
		throw new Error(`${name} is not a regular file.`);
	return parseJson(await readFile(path, 'utf8'), name);
}

type Manifest = z.infer<typeof manifestSchema>;
type Outcome = z.infer<typeof outcome>;
type PreparedGuild =
	| {
			guildId: string;
			status: 'valid';
			source: { endpoint: string; tenantId?: string; documentId: string };
			document: HuntDocument;
	  }
	| { guildId: string; status: 'no-hunt' }
	| { guildId: string; status: 'blocked'; reason: string };

async function validateGuild(
	directory: string,
	manifest: Manifest,
	entry: Outcome
): Promise<PreparedGuild> {
	const guildId = entry.guild.id;
	if (entry.status === 'no-hunt') return { guildId, status: 'no-hunt' };
	if (entry.status === 'failed')
		throw new Error(
			'Exporter reported a failure; review the original manifest.'
		);
	const filename = `${guildId}.json`;
	if (entry.file !== filename)
		throw new Error(`Expected snapshot filename ${filename}.`);
	const raw = await readJson(directory, filename);
	const snapshot = parse(snapshotEnvelope, raw, 'snapshot');
	const source = snapshot.source;
	if (
		snapshot.exportId !== manifest.exportId ||
		!isDeepStrictEqual(source.guild, entry.guild) ||
		snapshot.state.guildId !== guildId ||
		source.fluid.endpoint !== manifest.source.fluid.endpoint ||
		source.fluid.tenantId !== manifest.source.fluid.tenantId ||
		source.fluid.documentId !== snapshot.metadata.fluidFileId ||
		source.adminMessage.authorId !== manifest.source.discordBotId ||
		!isDeepStrictEqual(source.adminMessage, entry.adminMessage) ||
		!isDeepStrictEqual(snapshot.metadata, entry.metadata) ||
		!isDeepStrictEqual(
			snapshot.metadata,
			parseJson(source.adminMessage.content, 'Pinned metadata')
		)
	)
		throw new Error(
			'Snapshot identity or pinned metadata does not match the export inventory.'
		);

	return {
		guildId,
		status: 'valid',
		source: {
			...manifest.source.fluid,
			documentId: source.fluid.documentId,
		},
		document: convertFluidSnapshot(raw),
	};
}

/** Read only this export's inventory and its named snapshots. No environment, database, or Discord client. */
export async function readExportDirectory(
	directory: string,
	guildIds?: readonly string[]
) {
	let raw: unknown;
	try {
		raw = await readJson(directory, 'manifest.json');
	} catch (error) {
		if (
			error instanceof Error &&
			'code' in error &&
			error.code === 'ENOENT'
		)
			throw new Error(
				`No export manifest at ${join(directory, 'manifest.json')}. ` +
					'Pass the directory containing an existing export, not a new output directory. ' +
					'If you have not exported yet, run export:hunts on the exporter branch first.'
			);
		throw error;
	}
	const manifest = parse(manifestSchema, raw, 'manifest');
	const inventoryIssues: string[] = [];
	if (
		manifest.status !== 'finished' ||
		!manifest.complete ||
		!manifest.guildDiscoveryComplete ||
		manifest.failures.length
	)
		inventoryIssues.push(
			'Export is incomplete; inspect the manifest before proceeding.'
		);
	const counts = {
		discovered: manifest.guilds.length,
		exported: 0,
		noHunt: 0,
		failed: 0,
	};
	const occurrences = new Map<string, number>();
	for (const { guild } of manifest.guilds)
		occurrences.set(guild.id, (occurrences.get(guild.id) ?? 0) + 1);
	const selected = guildIds === undefined ? undefined : new Set(guildIds);
	if (selected) {
		if (!selected.size) throw new Error('The guild selection is empty.');
		for (const guildId of selected) {
			if (!id.safeParse(guildId).success)
				throw new Error('Expected a numeric Discord guild ID.');
			if (!occurrences.has(guildId))
				throw new Error(
					`Guild ${guildId} is not in the export manifest.`
				);
		}
	}
	const guilds: PreparedGuild[] = [];
	for (const entry of manifest.guilds) {
		counts[entry.status === 'no-hunt' ? 'noHunt' : entry.status]++;
		if (selected && !selected.has(entry.guild.id)) continue;
		try {
			if (occurrences.get(entry.guild.id) !== 1)
				throw new Error('Duplicate guild in the manifest.');
			guilds.push(await validateGuild(directory, manifest, entry));
		} catch (error) {
			guilds.push({
				guildId: entry.guild.id,
				status: 'blocked',
				reason:
					error instanceof Error
						? error.message
						: 'Snapshot validation failed.',
			});
		}
	}
	const countsMatch = isDeepStrictEqual(counts, manifest.counts);
	if (!countsMatch)
		inventoryIssues.push('Manifest counts do not match guild outcomes.');
	const finished =
		manifest.status === 'finished' &&
		manifest.guildDiscoveryComplete &&
		manifest.failures.length === 0;
	const flagsMatch = manifest.complete === (finished && counts.failed === 0);
	if (!flagsMatch)
		inventoryIssues.push(
			'Manifest completion flag does not match outcomes.'
		);
	return {
		exportId: manifest.exportId,
		inventoryIssues,
		// A per-guild export failure does not invalidate other, verified snapshots.
		canImport: finished && countsMatch && flagsMatch,
		guilds,
	};
}

export async function validateExportDirectory(directory: string) {
	const { exportId, inventoryIssues, guilds } = await readExportDirectory(
		directory
	);
	return {
		ok:
			!inventoryIssues.length &&
			!guilds.some((g) => g.status === 'blocked'),
		exportId,
		inventoryIssues,
		guilds: guilds.map((g) => {
			if (g.status !== 'valid') return g;
			const nodes = Object.values(g.document.nodes);
			const rounds = nodes.filter((n) => n.type === 'round').length;
			return {
				guildId: g.guildId,
				status: g.status,
				rounds,
				puzzles: nodes.length - rounds,
				loggingConfigured:
					g.document.configuration.loggingChannelIds !== undefined,
			};
		}),
	};
}
