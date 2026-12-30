/** Zero-based, half-open UTF-16 offsets into the string passed to the parser. */
export interface SourceSpan {
	readonly start: number;
	readonly end: number;
}
