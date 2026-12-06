import { validateExportDirectory } from './export-directory.js';

const usage = 'Usage: pnpm migration:dry-run <export-directory>';
const args = process.argv.slice(2);
if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
	console.log(usage);
} else if (args.length !== 1 || args[0].startsWith('-')) {
	console.error(usage);
	process.exitCode = 1;
} else {
	try {
		const report = await validateExportDirectory(args[0]);
		console.log(JSON.stringify(report, null, 2));
		if (!report.ok) process.exitCode = 1;
	} catch (error) {
		console.error(
			error instanceof Error
				? error.message
				: 'Could not read the export.'
		);
		process.exitCode = 1;
	}
}
