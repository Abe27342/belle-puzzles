import {
	ButtonStyle,
	ComponentType,
	ContainerBuilder,
	MessageFlags,
} from 'discord.js';
import { expect, it } from 'vitest';
import type {
	DocumentPuzzle,
	DocumentRound,
	Round,
} from '@belle-puzzles/puzzlehunt-model';
import { snowflake } from '@belle-puzzles/puzzlehunt-model/document';
import {
	generatePuzzleCard,
	generateRoundCard,
	type PinContent,
} from '../utils/pin-cards.js';

const guildId = '123456789012345678';
const huntId = crypto.randomUUID();
const huntUrl = `https://belle-puzzles.com/hunt/${guildId}`;
const root: DocumentRound = {
	type: 'round',
	id: crypto.randomUUID(),
	position: 0,
	name: 'Opening Round',
	url: '',
	discord: {
		channelId: snowflake('100'),
		roleId: snowflake('101'),
		indexChannelId: snowflake('102'),
	},
};
const round: DocumentRound = {
	...root,
	id: crypto.randomUUID(),
	parentId: root.id,
	name: 'The Library',
};
const puzzle: DocumentPuzzle = {
	type: 'puzzle',
	id: crypto.randomUUID(),
	parentId: round.id,
	position: 0,
	name: 'Hidden Cipher',
	url: 'https://hunt.example/cipher',
	sheetId: 'sheet-id',
};
const hunt = {
	guildId,
	getRound: (id: string) => [root, round].find((r) => r.id === id),
};

function directoryFor(children: Round['children']) {
	const projected = { ...round, children };
	return generateRoundCard(round, {
		...hunt,
		rounds: [{ ...root, children: [projected] }, projected],
	});
}

function readCard(pin: PinContent) {
	expect(pin.flags).toBe(MessageFlags.IsComponentsV2);
	expect(pin.allowedMentions).toEqual({ parse: [] });
	expect(pin).not.toHaveProperty('embeds');
	const { components } = new ContainerBuilder(pin.components[0]).toJSON();
	const header = components.find((c) => c.type === ComponentType.Section);
	expect(header).toBeDefined();
	const title = header.components.map((c) => c.content).join('\n');
	const body = components
		.filter((c) => c.type === ComponentType.TextDisplay)
		.map((c) => c.content)
		.join('\n');
	const controls = components
		.filter((c) => c.type === ComponentType.ActionRow)
		.flatMap((c) => c.components);
	expect(title.length + body.length).toBeLessThanOrEqual(4000);
	return { title, link: header.accessory, body, controls };
}

it('renders a puzzle handoff with its workspace, ancestor names, source links and modal actions', () => {
	const handoff = {
		...puzzle,
		status: 'Need someone who reads music',
		lastStatusUpdate: 1700000000987,
	};
	const pin = readCard(generatePuzzleCard(handoff, hunt, huntId));
	expect(pin.title).toBe('## Hidden Cipher\n-# Opening Round · The Library');
	expect(pin.link).toMatchObject({
		type: ComponentType.Button,
		style: ButtonStyle.Link,
		label: 'Open on belle-puzzles',
		emoji: { name: '🐱' },
		url: `${huntUrl}/puzzle/${puzzle.id}`,
	});
	expect(pin.body).toContain(
		'**Status:** Need someone who reads music\n-# Updated <t:1700000000:R>'
	);
	expect(pin.body).toContain(
		'🧩 [puzzle](https://hunt.example/cipher) · 📊 [sheet](https://docs.google.com/spreadsheets/d/sheet-id)'
	);
	const target = `${huntId}:${puzzle.id}`;
	expect(pin.controls).toMatchObject([
		{
			type: ComponentType.Button,
			label: 'Update status',
			custom_id: `puzzleStatus:${target}`,
		},
		{
			type: ComponentType.Button,
			label: 'Solve',
			custom_id: `puzzleSolve:${target}`,
		},
	]);
});

it('renders a solved answer as inline code without an empty status or mutation actions', () => {
	const pin = readCard(
		generatePuzzleCard({ ...puzzle, answer: 'BINGO_*' }, hunt, huntId)
	);
	expect(pin.body).toContain('✅ **Solved** · `BINGO_*`');
	expect(pin.body).not.toContain('Status:');
	expect(pin.body).not.toContain('Updated');
	expect(pin.controls).toHaveLength(0);
});

it('does not invent a status timestamp or links for missing data', () => {
	const pin = readCard(
		generatePuzzleCard(
			{
				...puzzle,
				status: 'Extracting',
				url: 'javascript:alert(1)',
				sheetId: undefined,
			},
			hunt,
			huntId
		)
	);
	expect(pin.body).toBe('**Status:** Extracting');
});

it('lists direct children in hunt order independent of Discord provisioning', () => {
	const pending = {
		...puzzle,
		id: crypto.randomUUID(),
		name: 'Margin Notes',
		status: 'Extracting',
	};
	const joined = {
		...puzzle,
		answer: 'BINGO',
		status: 'Previous status',
		discord: { channelId: snowflake('456'), roleId: snowflake('789') },
	};
	const unopened = { ...puzzle, id: crypto.randomUUID(), name: 'Overture' };
	const subRoundId = crypto.randomUUID();
	const subRound: Round = {
		...round,
		id: subRoundId,
		parentId: round.id,
		children: [
			{
				...puzzle,
				id: crypto.randomUUID(),
				parentId: subRoundId,
				name: 'Other',
			},
		],
	};
	const pin = readCard(directoryFor([pending, subRound, joined, unopened]));
	expect(pin.title).toBe(
		'## The Library\n1 of 3 solved\n-# Parent round: <#102>'
	);
	expect(pin.link).toMatchObject({ style: ButtonStyle.Link, url: huntUrl });
	expect(pin.body.split('\n')).toEqual([
		`🧩 **[Margin Notes](${huntUrl}/puzzle/${pending.id})**`,
		'-# Extracting',
		`✅ **[Hidden Cipher](${huntUrl}/puzzle/${joined.id})**`,
		'-# `BINGO`',
		`🧩 **[Overture](${huntUrl}/puzzle/${unopened.id})**`,
	]);
	expect(pin.controls).toMatchObject([
		{ type: ComponentType.Button, custom_id: 'chooseChannels' },
	]);
});

it('retains the private picker entry on an empty directory', () => {
	const pin = readCard(directoryFor([]));
	expect(pin.title).toContain('0 of 0 solved');
	expect(pin.body).toBe('No puzzles in this round yet.');
	expect(pin.controls).toMatchObject([{ custom_id: 'chooseChannels' }]);
});

it('omits parent channel links for roots and unprovisioned parents', () => {
	const projected: Round = { ...round, children: [] };
	const parent: Round = {
		...root,
		discord: undefined,
		children: [projected],
	};
	const view = {
		guildId,
		rounds: [parent, projected],
		getRound: () => parent,
	};
	for (const node of [parent, projected]) {
		expect(readCard(generateRoundCard(node, view)).title).not.toContain(
			'Parent round'
		);
	}
});

it.each(['short', 'long'])(
	'links from a bounded preview to the full hunt list (%s rows)',
	(size) => {
		const puzzles = Array.from({ length: 32 }, (_, i) => ({
			...puzzle,
			id: crypto.randomUUID(),
			name: `Puzzle ${i}${size === 'long' ? '['.repeat(5000) : ''}`,
			status: '_'.repeat(10000),
			answer: i === 31 ? 'LAST' : undefined,
		}));
		const pin = readCard(directoryFor(puzzles));
		expect(pin.title).toContain('1 of 32 solved');
		const lines = pin.body.split('\n');
		expect(pin.link).toMatchObject({
			label: 'Open hunt',
			emoji: { name: '🐱' },
			url: huntUrl,
		});
		expect(lines.pop()).toBe(
			`[See all 32 puzzles](${huntUrl}#round-obj-${encodeURIComponent(
				round.id
			)})`
		);
		expect(lines.length).toBeGreaterThan(0);
		expect(lines.length / 2).toBeLessThanOrEqual(12);
		for (let i = 0; i < lines.length; i += 2) {
			expect(lines[i]).toContain(`🧩 **[Puzzle ${i / 2}`);
			expect(lines[i]).toContain(
				`](${huntUrl}/puzzle/${puzzles[i / 2].id})**`
			);
			expect(lines[i + 1]).toBe('-# ' + '\\_'.repeat(99) + '…');
		}
		expect(pin.body).not.toContain('LAST');
	}
);

it('keeps untrusted text on one line and inside its intended Markdown context', () => {
	const hostile = {
		...puzzle,
		name: 'x](https://evil.example)\n## fake',
		status: '@everyone <#123> <@456> ||spoiler|| `code`',
		answer: '```\n@here\n```',
		url: 'https://hunt.example/p(1)#a\\',
		sheetId: '../../wrong?url=1',
	};
	const pin = readCard(generatePuzzleCard(hostile, hunt, huntId));
	expect(pin.body).toContain(
		'🧩 [puzzle](https://hunt.example/p%281%29#a%5c)'
	);
	expect(pin.body).not.toContain('[sheet]');
	const directory = readCard(directoryFor([hostile]));
	expect(directory.body.split('\n')).toHaveLength(2);
	for (const content of [pin.title, pin.body, directory.body]) {
		expect(content).not.toMatch(
			/\]\(https:\/\/evil|@everyone|@here|<#123>|<@456>|```|\|\|spoiler\|\|/
		);
	}
});

it('fits even when all handoff fields, links and ancestor names are at their limits', () => {
	const huge = '`' + '<'.repeat(10000);
	const deep = Array.from({ length: 30 }, (_, i) => ({
		...round,
		id: `${i}`,
		parentId: i ? `${i - 1}` : undefined,
		name: huge,
	}));
	const pin = readCard(
		generatePuzzleCard(
			{
				...puzzle,
				name: huge,
				status: huge,
				answer: huge,
				sheetId: 's'.repeat(256),
				lastStatusUpdate: Number.MAX_SAFE_INTEGER,
				url: 'https://hunt.example/' + 'a'.repeat(1378),
				parentId: '29',
			},
			{ ...hunt, getRound: (id) => deep[Number(id)] },
			huntId
		)
	);
	expect(pin.body).toContain('🧩 [puzzle]');
	expect(pin.body).toContain('📊 [sheet]');
	expect(pin.title).toContain('…');
});
