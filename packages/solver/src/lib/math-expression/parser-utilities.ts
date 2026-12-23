import { TokenMismatch, type Lexer } from './lexer.js';

/** Report a token mismatch with lexer.expected(); other errors are not recoverable. */
export type Parser<T> = (lexer: Lexer) => T;

export function constant<S extends string>(token: S): Parser<S> {
	return (lexer) => {
		lexer.expect(token);
		return token;
	};
}

export function sequence<A, B>(a: Parser<A>, b: Parser<B>): Parser<[A, B]> {
	return (lexer) => [a(lexer), b(lexer)];
}

export function map<A, B>(
	parser: Parser<A>,
	transform: (value: A) => B
): Parser<B> {
	return (lexer) => transform(parser(lexer));
}

/** Parse all three parts, returning just the value between the delimiters. */
export function between<A, T, B>(
	open: Parser<A>,
	inner: Parser<T>,
	close: Parser<B>
): Parser<T> {
	return (lexer) => {
		open(lexer);
		const value = inner(lexer);
		close(lexer);
		return value;
	};
}

// Once a parser consumes a token it has committed: e.g. an optional "="
// followed by an operand must not hide a missing operand after the "=".
function attempt<T>(
	parser: Parser<T>,
	lexer: Lexer,
	start = lexer.peekSpan().start
) {
	try {
		return { value: parser(lexer) };
	} catch (error) {
		if (
			error instanceof TokenMismatch &&
			lexer.peekSpan().start === start
		) {
			return error;
		}
		throw error;
	}
}

/** Try alternatives in order. Their result types need not be the same. */
export function oneOf<T extends [unknown, ...unknown[]]>(
	...alternatives: { [K in keyof T]: Parser<T[K]> }
): Parser<T[number]> {
	return (lexer) => {
		const expected = new Set<string>();
		for (const alternative of alternatives) {
			const result = attempt(alternative, lexer);
			if (!(result instanceof TokenMismatch)) {
				return result.value;
			}
			expected.add(result.expectation);
		}
		return lexer.expected([...expected].join(' or '));
	};
}

/** Name a rule in diagnostics without replacing errors inside a partially matched rule. */
export function labeled<T>(description: string, parser: Parser<T>): Parser<T> {
	return (lexer) => {
		const result = attempt(parser, lexer);
		return result instanceof TokenMismatch
			? lexer.expected(description)
			: result.value;
	};
}

export function optional<T>(parser: Parser<T>, fallback: T): Parser<T> {
	return (lexer) => {
		const result = attempt(parser, lexer);
		return result instanceof TokenMismatch ? fallback : result.value;
	};
}

export function many<T>(parser: Parser<T>): Parser<T[]> {
	return (lexer) => {
		const values: T[] = [];
		for (;;) {
			const start = lexer.peekSpan().start;
			const result = attempt(parser, lexer, start);
			if (result instanceof TokenMismatch) {
				return values;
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
