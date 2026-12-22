/** A syntax failure with half-open UTF-16 offsets into the parsed string. */
export interface ParseDiagnostic {
	readonly reason: string;
	readonly start: number;
	readonly end: number;
}

export class ParseError extends SyntaxError implements ParseDiagnostic {
	constructor(
		source: string,
		readonly reason: string,
		readonly start: number,
		readonly end: number
	) {
		super(formatParseError(source, { reason, start, end }));
		this.name = 'ParseError';
	}
}

/**
 * Display a parse diagnostic against its original source. If the parser read
 * only a fragment, pass the full source and the offset where that fragment began.
 * `error.message` already contains the standalone diagnostic.
 */
export function formatParseError(
	source: string,
	error: ParseDiagnostic,
	fragmentStart = 0
): string {
	const start = fragmentStart + error.start;
	const lines = source.slice(0, start).split(/\r\n|[\r\n]/);
	const prefix = lines[lines.length - 1];
	const suffix = source.slice(start).split(/[\r\n]/, 1)[0];
	const line = String(lines.length);
	const width = Math.max(1, Math.min(error.end - error.start, suffix.length));
	// Preserve tabs on both lines so the caret aligns at the viewer's tab width.
	const indent = prefix.replace(/[^\t]/g, ' ');
	return [
		`Line ${line}, column ${prefix.length + 1}: ${error.reason}`,
		`${line} | ${prefix}${suffix}`,
		`${' '.repeat(line.length)} | ${indent}${'^'.repeat(width)}`,
	].join('\n');
}
