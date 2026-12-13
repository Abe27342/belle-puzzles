import {
	ChannelType,
	type ButtonInteraction,
	type GuildMember,
	type ModalSubmitInteraction,
	type StringSelectMenuInteraction,
} from 'discord.js';
import type { PuzzlehuntContext } from '../puzzlehunt-context.js';

type ChannelInteraction =
	| ButtonInteraction
	| StringSelectMenuInteraction
	| ModalSubmitInteraction;
export const pageSize = 25; // Discord's limit for a string select.
export const sessionLifetime = 15 * 60 * 1000;
export const stale =
	'This picker is out of date. Choose channels again from the round pin.';

function label(name: string, fallback: string) {
	return (
		name
			.trim()
			.slice(0, 100)
			.replace(/[\uD800-\uDBFF]$/, '') || fallback
	);
}

export function getMember(interaction: ChannelInteraction) {
	return interaction.guild.members.fetch({
		user: interaction.user.id,
		force: true,
	});
}

export function channelChoices(
	{ address, puzzlehunt, allPuzzlesRoleId }: PuzzlehuntContext,
	interaction: ChannelInteraction,
	member: GuildMember
) {
	const { guild, channelId, message, user } = interaction;
	if (
		!guild ||
		guild.id !== address.guildId ||
		message?.channelId !== channelId ||
		message.author.id !== interaction.client.user.id ||
		guild.channels.cache.get(channelId)?.type !== ChannelType.GuildText
	) {
		return;
	}

	const round = puzzlehunt.view.rounds.find(
		(r) => r.discord?.indexChannelId === channelId
	);
	if (!round) {
		return;
	}

	function role(id: string) {
		const target = guild.roles.cache.get(id);
		return target?.editable && id !== guild.id
			? { id, selected: member.roles.cache.has(id) }
			: undefined;
	}
	const choices = round.children.flatMap((puzzle) => {
		if (
			puzzle.type !== 'puzzle' ||
			!puzzle.discord ||
			guild.channels.cache.get(puzzle.discord.channelId)?.type !==
				ChannelType.GuildText
		) {
			return [];
		}
		const target = role(puzzle.discord.roleId);
		return target
			? [
					{
						id: puzzle.id,
						name: label(puzzle.name, 'Unnamed puzzle'),
						channelId: puzzle.discord.channelId,
						role: target,
					},
			  ]
			: [];
	});
	return {
		guildId: guild.id,
		huntId: address.huntId,
		channelId,
		roundId: round.id,
		userId: user.id,
		name: label(round.name, 'Unnamed round'),
		choices,
		roundRole: role(round.discord.roleId),
		huntRole: role(allPuzzlesRoleId),
	};
}

export type ChannelChoices = NonNullable<ReturnType<typeof channelChoices>>;
export type Choice = Pick<
	ChannelChoices['choices'][number],
	'id' | 'name' | 'role'
>;
export type RoleChange = { id: string; add: boolean };

export function selectionChanges(
	choices: readonly Choice[],
	values: readonly string[]
): RoleChange[] | undefined {
	const selected = new Set(values);
	if (
		selected.size !== values.length ||
		values.some((id) => !choices.some((c) => c.id === id))
	) {
		return undefined;
	}
	return choices
		.filter((c) => selected.has(c.id) !== c.role.selected)
		.map((c) => ({ id: c.role.id, add: selected.has(c.id) }));
}

export async function applyRoles(
	member: GuildMember,
	changes: readonly RoleChange[]
) {
	// Single-role operations preserve unrelated roles. Settle even partial failures.
	const results = await Promise.allSettled(
		changes.map(({ id, add }) =>
			add ? member.roles.add(id) : member.roles.remove(id)
		)
	);
	for (const result of results) {
		if (result.status === 'rejected') {
			throw result.reason;
		}
	}
}
