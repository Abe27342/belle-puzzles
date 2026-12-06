import { ComponentType } from 'discord.js';
import { expect, it, vi } from 'vitest';
import {
	createHuntDocument,
	snowflake,
} from '@belle-puzzles/puzzlehunt-model/document';
import { PuzzlehuntModel } from '@belle-puzzles/puzzlehunt-model/model';
import { generateRoundEmbed } from '../utils/index.js';

it.each([0, 1, 24, 25, 32])('renders a round pin with %i puzzles', (count) => {
	const root = {
		type: 'round' as const,
		id: crypto.randomUUID(),
		name: 'R',
		url: '',
		position: 0,
	};
	const puzzles = Array.from({ length: count }, (_, position) => ({
		type: 'puzzle' as const,
		id: crypto.randomUUID(),
		name: `P${position}`,
		url: '',
		parentId: root.id,
		position,
		discord: { channelId: snowflake('1'), roleId: snowflake('2') },
	}));
	const model = new PuzzlehuntModel(
		{ read: vi.fn(), submit: vi.fn() },
		{
			huntId: crypto.randomUUID(),
			guildId: snowflake('3'),
			revision: 0,
			schemaVersion: 1,
			document: {
				...createHuntDocument({ name: 'Hunt' }),
				nodes: Object.fromEntries(
					[root, ...puzzles].map((n) => [n.id, n])
				),
			},
		}
	);
	const pin = generateRoundEmbed(model.getRound(root.id), model);
	const controls = pin.components.flatMap((row) =>
		row.components.map((c) => c.toJSON())
	);
	const menus = controls.filter((c) => c.type === ComponentType.StringSelect);
	expect(menus).toHaveLength(count ? 2 : 0);
	for (const menu of menus) {
		expect(menu.max_values).toBe(Math.min(count, 24));
		expect(menu.options.map((o) => o.value)).toEqual(
			puzzles.slice(0, 24).map((p) => p.id)
		);
	}
	expect(
		controls.filter((c) => c.type === ComponentType.Button)
	).toHaveLength(2);
	const { description } = pin.embeds[0].toJSON();
	expect(description.includes('first 24')).toBe(count > 24);
	if (count) expect(description).toContain(`**P${count - 1}**`);
});
