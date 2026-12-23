export function parseDecimalInteger(text: string): number | undefined {
	const value = Number(text);
	return /^[0-9]+$/.test(text) && Number.isSafeInteger(value)
		? value
		: undefined;
}

/** Render a single grid value or positional digit, not a whole numeral. */
export function formatDigit(value: number): string {
	return value >= 10 ? `[${value}]` : String(value);
}
