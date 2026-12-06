import type { HuntDatabasePool } from '../postgres/database.js';
import { readExportDirectory } from './export-directory.js';
import { importFluidHunt } from './import-hunt.js';

export async function importExportDirectory(
	pool: HuntDatabasePool,
	directory: string,
	guildIds?: readonly string[]
) {
	const { exportId, inventoryIssues, canImport, guilds } =
		await readExportDirectory(directory, guildIds);
	if (guildIds !== undefined) {
		// Preflight the entire named batch before committing its first hunt.
		for (const g of guilds) {
			if (g.status !== 'valid')
				throw new Error(
					`Cannot import guild ${g.guildId}: ${
						g.status === 'blocked'
							? g.reason
							: 'No hunt was exported.'
					} Nothing written.`
				);
		}
	}
	type Result =
		| { guildId: string; status: 'blocked'; reason: string }
		| { guildId: string; status: 'no-hunt' }
		| ({ guildId: string } & Awaited<ReturnType<typeof importFluidHunt>>);
	const results: Result[] = [];
	for (const guild of guilds) {
		if (guild.status !== 'valid') {
			results.push(guild);
			continue;
		}
		const { guildId } = guild;
		if (!canImport) {
			results.push({
				guildId,
				status: 'blocked',
				reason: 'Unfinished or inconsistent inventory; nothing written.',
			});
			continue;
		}
		try {
			results.push({ guildId, ...(await importFluidHunt(pool, guild)) });
		} catch (error) {
			// SQL errors can contain puzzle contents; only expose the diagnostic code.
			const code =
				error instanceof Error &&
				'code' in error &&
				typeof error.code === 'string' &&
				/^[A-Z0-9_]{2,32}$/.test(error.code)
					? ` (${error.code})`
					: '';
			results.push({
				guildId,
				status: 'blocked',
				reason: `Database import failed${code}. Check the destination and retry.`,
			});
		}
	}
	return {
		ok: canImport && !results.some((g) => g.status === 'blocked'),
		exportId,
		inventoryIssues,
		guilds: results,
	};
}
