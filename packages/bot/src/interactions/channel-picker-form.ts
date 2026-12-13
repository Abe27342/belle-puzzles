import { isDeepStrictEqual } from 'node:util';
import { LruCache } from '@belle-puzzles/puzzlehunt-model/lruCache';
import {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	ComponentType,
	LabelBuilder,
	MessageFlags,
	ModalBuilder,
	StringSelectMenuBuilder,
	type ButtonInteraction,
	type ModalSubmitInteraction,
} from 'discord.js';
import {
	applyRoles,
	channelChoices,
	getMember,
	pageSize,
	selectionChanges,
	sessionLifetime,
	stale,
	type ChannelChoices,
	type Choice,
	type RoleChange,
} from './channel-choices.js';
import type { Registration } from '../interaction-registrations.js';

export const channelFormLimit = pageSize * 2;
const forms = new LruCache<string, ChannelChoices>(1000);

function fields(state: ChannelChoices) {
	const groups: {
		id: string;
		label: string;
		description?: string;
		choices: Choice[];
	}[] = [];
	for (let i = 0; i < state.choices.length; i += pageSize) {
		const choices = state.choices.slice(i, i + pageSize);
		const range =
			state.choices.length > pageSize
				? ` (${i + 1}-${i + choices.length})`
				: '';
		groups.push({
			id: `puzzles:${i}`,
			label: `Individual puzzle channels${range}`,
			description:
				i === 0
					? 'You may also see channels through a round or hunt role.'
					: undefined,
			choices,
		});
	}
	const wide = [
		{
			id: 'round',
			name: 'View all puzzles in this round',
			role: state.roundRole,
		},
		{
			id: 'hunt',
			name: 'View all puzzles in this hunt',
			role: state.huntRole,
		},
	].filter((c) => c.role);
	if (wide.length) {
		groups.push({
			id: 'broader',
			label: 'Broader access',
			description:
				'These add to your individual choices. Turning them off keeps those choices.',
			choices: wide,
		});
	}
	return groups;
}

function buildForm(token: string, state: ChannelChoices) {
	const title = `Choose channels: ${state.name}`;
	return new ModalBuilder()
		.setCustomId(`${channelFormSubmit.name}:${token}`)
		.setTitle(
			title.length <= 45
				? title
				: title.slice(0, 42).replace(/[\uD800-\uDBFF]$/, '') + '...'
		)
		.addLabelComponents(
			fields(state).map(({ id, label, description, choices }) => {
				const field = new LabelBuilder()
					.setLabel(label)
					.setStringSelectMenuComponent(
						new StringSelectMenuBuilder()
							.setCustomId(id)
							.setRequired(false)
							.setMinValues(0)
							.setMaxValues(choices.length)
							.setPlaceholder('None selected')
							.setOptions(
								choices.map((c) => ({
									value: c.id,
									label: c.name,
									default: c.role.selected,
								}))
							)
					);
				if (description) {
					field.setDescription(description);
				}
				return field;
			})
		);
}

export async function offerChannelForm(
	interaction: ButtonInteraction,
	state: ChannelChoices
) {
	const token = interaction.id;
	forms.set(token, state, Date.now() + sessionLifetime);
	if (!interaction.deferred) {
		await interaction.showModal(buildForm(token, state));
	} else {
		await interaction.editReply({
			content: 'Your channel choices are ready.',
			components: [
				new ActionRowBuilder<ButtonBuilder>().addComponents(
					new ButtonBuilder()
						.setStyle(ButtonStyle.Primary)
						.setLabel('Open channel form')
						.setCustomId(`${openPreparedChannelForm.name}:${token}`)
				),
			],
		});
	}
}

function belongsTo(
	state: ChannelChoices | undefined,
	interaction: ButtonInteraction | ModalSubmitInteraction
) {
	return (
		state &&
		state.userId === interaction.user.id &&
		state.guildId === interaction.guildId &&
		state.channelId === interaction.channelId
	);
}

export const openPreparedChannelForm = {
	kind: 'button',
	name: 'openChannelForm',
	argCount: 1,
	async run(interaction, [token]) {
		const state = forms.get(token);
		if (
			!interaction.message.flags.has(MessageFlags.Ephemeral) ||
			!belongsTo(state, interaction)
		) {
			await interaction.reply({
				content: stale,
				flags: MessageFlags.Ephemeral,
			});
			return;
		}
		await interaction.showModal(buildForm(token, state));
	},
} satisfies Registration;

export const channelFormSubmit = {
	kind: 'modalSubmit',
	name: 'channelFormSubmit',
	argCount: 1,
	async runWithHunt(context, interaction, [token]) {
		const before = forms.get(token);
		if (!interaction.guild || !belongsTo(before, interaction)) {
			await interaction.editReply(stale);
			return;
		}
		const member = await getMember(interaction);
		const current = channelChoices(context, interaction, member);
		if (
			forms.get(token) !== before ||
			!isDeepStrictEqual(current, before)
		) {
			await interaction.editReply(stale);
			return;
		}
		const changes: RoleChange[] = [];
		for (const { id, choices } of fields(before)) {
			const field = interaction.fields.fields.get(id);
			const diff =
				field?.type === ComponentType.StringSelect &&
				Array.isArray(field.values) &&
				selectionChanges(choices, field.values);
			if (!diff) {
				await interaction.editReply(stale);
				return;
			}
			changes.push(...diff);
		}
		forms.delete(token);
		await applyRoles(member, changes);
		await interaction.editReply('Channel preferences saved.');
	},
} satisfies Registration;
