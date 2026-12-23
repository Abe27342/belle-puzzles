import type { Lexer } from './lexer.js';

type Match<T> = { ok: true; value: T };
type Mismatch = { ok: false; start: number; expected: string };

/**
 * @remarks
 * These parser utilities are useful for a more functional style of writing a parser.
 * I've opted to retain them in case they're later useful, though the current precedence climbing parser doesn't use most of them.
 */

/**
 * Functional-style parser representation that's suitable for building up larger parsers using smaller ones and combinators.
 * @remarks
 * As the lexer is stateful, this is not a purely functional parser. Literature typically represents the return type as a
 * combination of the parsed value and the remaining input.
 *
 * Parsed values are expected to consume tokens from the lexer on match, and leave the lexer's cursor in place on mismatch.
 */
export type Parser<T> = (lexer: Lexer) => Match<T> | Mismatch;

export function match<T>(value: T): Match<T> {
	return { ok: true, value };
}

export function mismatch(lexer: Lexer, expected: string): Mismatch {
	return { ok: false, start: lexer.peekSpan().start, expected };
}

export function constant<S extends string>(token: S): Parser<S> {
	const expected = JSON.stringify(token);
	return (lexer) =>
		lexer.match(token) ? match(token) : mismatch(lexer, expected);
}

export function sequence<A, B>(a: Parser<A>, b: Parser<B>): Parser<[A, B]> {
	return (lexer) => {
		const first = a(lexer);
		if (!first.ok) {
			return first;
		}
		const second = b(lexer);
		return second.ok ? match([first.value, second.value]) : second;
	};
}

export function map<A, B>(
	parser: Parser<A>,
	transform: (value: A) => B
): Parser<B> {
	return (lexer) => {
		const result = parser(lexer);
		return result.ok ? match(transform(result.value)) : result;
	};
}

/** Parse all three parts, returning just the value between the delimiters. */
export function between<A, T, B>(
	open: Parser<A>,
	inner: Parser<T>,
	close: Parser<B>
): Parser<T> {
	return map(sequence(open, sequence(inner, close)), ([, [value]]) => value);
}

/** Try alternatives from the same offset; a mismatch after a consumed token commits the choice. */
export function oneOf<T extends [unknown, ...unknown[]]>(
	...alternatives: { [K in keyof T]: Parser<T[K]> }
): Parser<T[number]> {
	return (lexer) => {
		const start = lexer.peekSpan().start;
		const expected = new Set<string>();
		for (const alternative of alternatives) {
			const result = alternative(lexer);
			if (result.ok || result.start !== start) {
				return result;
			}
			expected.add(result.expected);
		}
		return mismatch(lexer, [...expected].join(' or '));
	};
}

/** Name a rule in diagnostics without replacing errors inside a partially matched rule. */
export function labeled<T>(description: string, parser: Parser<T>): Parser<T> {
	return (lexer) => {
		const start = lexer.peekSpan().start;
		const result = parser(lexer);
		return !result.ok && result.start === start
			? mismatch(lexer, description)
			: result;
	};
}

/** Absence succeeds without consuming input; a mismatch after a partial match still fails. */
export function optional<T>(parser: Parser<T>): Parser<T | undefined> {
	return (lexer) => {
		const start = lexer.peekSpan().start;
		const result = parser(lexer);
		return !result.ok && result.start === start ? match(undefined) : result;
	};
}

export function many<T>(parser: Parser<T>): Parser<T[]> {
	return (lexer) => {
		const values: T[] = [];
		for (;;) {
			const start = lexer.peekSpan().start;
			const result = parser(lexer);
			if (!result.ok) {
				return result.start === start ? match(values) : result;
			}
			if (lexer.peekSpan().start === start) {
				throw new Error(
					'many() requires a parser that consumes a token on success.'
				);
			}
			values.push(result.value);
		}
	};
}

export type BinaryOp<T> = (left: T, right: T) => T;
export type InfixChain<T> = [first: T, rest: [op: BinaryOp<T>, operand: T][]];

export function infixChain<T>(
	operand: Parser<T>,
	op: Parser<BinaryOp<T>>
): Parser<InfixChain<T>> {
	return sequence(operand, many(sequence(op, operand)));
}

export function foldLeft<T>([first, rest]: InfixChain<T>): T {
	return rest.reduce((left, [op, right]) => op(left, right), first);
}

export function foldRight<T>([first, rest]: InfixChain<T>): T {
	if (rest.length === 0) {
		return first;
	}
	let right = rest[rest.length - 1][1];
	for (let i = rest.length - 1; i >= 0; i--) {
		const left = i === 0 ? first : rest[i - 1][1];
		right = rest[i][0](left, right);
	}
	return right;
}

export function chainLeft<T>(
	operand: Parser<T>,
	op: Parser<BinaryOp<T>>
): Parser<T> {
	return map(infixChain(operand, op), foldLeft);
}

export function chainRight<T>(
	operand: Parser<T>,
	op: Parser<BinaryOp<T>>
): Parser<T> {
	return map(infixChain(operand, op), foldRight);
}
