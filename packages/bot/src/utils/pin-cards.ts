import {
	ButtonStyle,
	ComponentType,
	MessageFlags,
	type APIContainerComponent,
	type APISectionComponent,
	type APITextDisplayComponent,
} from 'discord.js';
import type {
	DocumentPuzzle,
	DocumentRound,
	IPuzzlehunt,
	Round,
} from '@belle-puzzles/puzzlehunt-model';
import {
	puzzleSolveAction,
	puzzleStatusAction,
} from './puzzle-form-actions.js';
import { chooseChannelsAction } from './round-pin-actions.js';

/** Wire components, usable as both a Discord message create and edit payload. */
export interface PinContent {
	flags: MessageFlags.IsComponentsV2;
	components: [APIContainerComponent];
	allowedMentions: { parse: [] };
}

function card(components: APIContainerComponent['components']): PinContent {
	return {
		flags: MessageFlags.IsComponentsV2,
		components: [{ type: ComponentType.Container, components }],
		allowedMentions: { parse: [] },
	};
}

function text(content: string): APITextDisplayComponent {
	return { type: ComponentType.TextDisplay, content };
}

function section(
	title: string,
	label: string,
	url: string
): APISectionComponent {
	return {
		type: ComponentType.Section,
		components: [text(title)],
		accessory: {
			type: ComponentType.Button,
			style: ButtonStyle.Link,
			emoji: { name: '🐱' },
			label,
			url,
		},
	};
}

function button(
	label: string,
	custom_id: string,
	style: ButtonStyle.Primary | ButtonStyle.Secondary
) {
	return { type: ComponentType.Button as const, style, custom_id, label };
}

function singleLine(value: string, limit: number): string {
	const line = value
		.replace(/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]+/g, ' ')
		.trim();
	if (line.length <= limit) {
		return line;
	}
	// Don't split a surrogate pair, or cut a generated Markdown escape in half.
	return line.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, '') + '…';
}

function escapeText(line: string): string {
	return line
		.replace(/[\\`*_~|[\]()>]/g, '\\$&')
		.replace(/[@<]/g, '$&\u200b');
}

function huntUrl(guildId: string): string {
	const origin = new URL(
		process.env.BELLE_SITE_ORIGIN || 'https://belle-puzzles.com'
	);
	if (
		!['https:', 'http:'].includes(origin.protocol) ||
		origin.username ||
		origin.password
	) {
		throw new Error('BELLE_SITE_ORIGIN must be an HTTP(S) website origin.');
	}
	return `${origin.origin}/hunt/${encodeURIComponent(guildId)}`;
}

function workspaceUrl(hunt: string, puzzle: DocumentPuzzle): string {
	return `${hunt}/puzzle/${encodeURIComponent(puzzle.id)}`;
}

const textRepresentations = {
	name(value: string, limit: number): string {
		return escapeText(singleLine(value, limit)) || 'Untitled';
	},

	ancestry(
		parentId: string,
		hunt: { getRound(id: string): DocumentRound }
	): string {
		const names: string[] = [];
		let id: string | undefined = parentId;
		let remaining = 400;
		while (id !== undefined) {
			const round = hunt.getRound(id);
			if (!round) {
				break;
			}
			const label = textRepresentations.name(round.name, 48);
			remaining -= label.length + ' · '.length;
			if (remaining < 0) {
				break;
			}
			names.unshift(label);
			id = round.parentId;
		}
		if (id !== undefined && names.length) {
			names.unshift('…');
		}
		return names.join(' · ');
	},

	answer(value: string, limit: number): string {
		const answer = singleLine(value, limit);
		// Backslashes aren't escapes inside code spans. For literal backticks,
		// use escaped normal text rather than corrupting the copied answer.
		return answer && !answer.includes('`')
			? `\`${answer}\``
			: escapeText(answer);
	},

	status(value: string | undefined, limit: number): string {
		return escapeText(singleLine(value ?? '', limit));
	},

	originalLink(value: string): string | undefined {
		if (!value || value.length > 1400) {
			return;
		}
		try {
			const url = new URL(value);
			if (
				!['https:', 'http:'].includes(url.protocol) ||
				url.username ||
				url.password
			) {
				return;
			}
			// Parentheses and backslashes in a valid URL can escape the Markdown link.
			const href = url.href.replace(
				/[()\\<>]/g,
				(c) => '%' + c.charCodeAt(0).toString(16)
			);
			if (href.length <= 1400) {
				return `🧩 [puzzle](${href})`;
			}
		} catch {
			// Older hunts may have no usable original URL.
		}
	},
};

export function generatePuzzleCard(
	puzzle: DocumentPuzzle,
	hunt: {
		guildId: string;
		getRound(id: string): DocumentRound;
	},
	huntId: string
): PinContent {
	const { name, ancestry, answer, status, originalLink } =
		textRepresentations;
	const trail = ancestry(puzzle.parentId, hunt);
	const title = `## ${name(puzzle.name, 100)}${trail ? `\n-# ${trail}` : ''}`;
	const parts: APIContainerComponent['components'] = [
		section(
			title,
			'Open on belle-puzzles',
			workspaceUrl(huntUrl(hunt.guildId), puzzle)
		),
	];
	const solved = puzzle.answer !== undefined;
	if (solved) {
		parts.push(text(`✅ **Solved** · ${answer(puzzle.answer, 240)}`));
	}
	const statusLine = status(puzzle.status, 400);
	if (statusLine) {
		const ms = puzzle.lastStatusUpdate;
		const updated =
			ms !== undefined && Number.isSafeInteger(ms) && ms >= 0
				? `\n-# Updated <t:${Math.floor(ms / 1000)}:R>`
				: '';
		parts.push(text(`**Status:** ${statusLine}${updated}`));
	}
	const original = originalLink(puzzle.url);
	const links = original ? [original] : [];
	if (/^[a-zA-Z0-9_-]{1,256}$/.test(puzzle.sheetId ?? '')) {
		links.push(
			`📊 [sheet](https://docs.google.com/spreadsheets/d/${puzzle.sheetId})`
		);
	}
	if (links.length) {
		parts.push(text(links.join(' · ')));
	}
	if (!solved) {
		const target = `${huntId}:${puzzle.id}`;
		parts.push(
			{ type: ComponentType.Separator },
			{
				type: ComponentType.ActionRow,
				components: [
					button(
						'Update status',
						`${puzzleStatusAction}:${target}`,
						ButtonStyle.Secondary
					),
					button(
						'Solve',
						`${puzzleSolveAction}:${target}`,
						ButtonStyle.Primary
					),
				],
			}
		);
	}
	return card(parts);
}

const previewRows = 12;

function projectedChildren(
	id: string,
	rounds: Iterable<Round>
): Round['children'] {
	for (const projected of rounds) {
		if (projected.id === id) {
			return projected.children;
		}
	}
	throw new Error(`Round ${id} is not in the hunt view.`);
}

export function generateRoundCard(
	round: DocumentRound,
	hunt: Pick<IPuzzlehunt, 'guildId' | 'rounds'> & {
		getRound(id: string): DocumentRound;
	}
): PinContent {
	const { name, answer, status } = textRepresentations;
	const url = huntUrl(hunt.guildId);
	const rows: string[] = [];
	let total = 0;
	let solved = 0;
	for (const puzzle of projectedChildren(round.id, hunt.rounds)) {
		if (puzzle.type !== 'puzzle') {
			continue;
		}
		total++;
		const isSolved = puzzle.answer !== undefined;
		if (isSolved) {
			solved++;
		}
		if (rows.length === previewRows) {
			continue;
		}
		const link = `[${name(puzzle.name, 80)}](${workspaceUrl(url, puzzle)})`;
		const detail = isSolved
			? answer(puzzle.answer, 80)
			: status(puzzle.status, 100);
		rows.push(
			`${isSolved ? '✅' : '🧩'} **${link}**${
				detail ? `\n-# ${detail}` : ''
			}`
		);
	}
	const parentChannelId =
		round.parentId &&
		hunt.getRound(round.parentId)?.discord?.indexChannelId;
	const parent = /^\d{1,20}$/.test(parentChannelId ?? '')
		? `\n-# Parent round: <#${parentChannelId}>`
		: '';
	const title = `## ${name(
		round.name,
		100
	)}\n${solved} of ${total} solved${parent}`;
	const more = `[See all ${total} puzzles](${url}#round-obj-${encodeURIComponent(
		round.id
	)})`;
	// Discord's 4000-character budget spans ALL Text Displays in a message.
	// Remove whole rows, never cut a link or the route to the complete list.
	const directory = () =>
		(rows.length < total ? [...rows, more] : rows).join('\n');
	while (rows.length && title.length + directory().length > 4000) {
		rows.pop();
	}
	return card([
		section(title, 'Open hunt', url),
		text(directory() || 'No puzzles in this round yet.'),
		{ type: ComponentType.Separator },
		{
			type: ComponentType.ActionRow,
			components: [
				button(
					'Choose channels…',
					chooseChannelsAction,
					ButtonStyle.Primary
				),
			],
		},
	]);
}
