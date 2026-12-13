import { isDeepStrictEqual } from 'node:util';
import { LruCache } from '@belle-puzzles/puzzlehunt-model/lruCache';
import {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	escapeMarkdown,
	MessageFlags,
	StringSelectMenuBuilder,
	type ButtonInteraction,
	type MessageComponentInteraction,
	type StringSelectMenuInteraction,
} from 'discord.js';
import type { BelleBotClient } from '../client.js';
import type { Registration } from '../interaction-registrations.js';
import {
	getHuntContext,
	type PuzzlehuntContext,
} from '../puzzlehunt-context.js';
import { chooseChannelsAction } from '../utils/round-pin-actions.js';
import {
	applyRoles,
	channelChoices,
	getMember,
	pageSize,
	selectionChanges,
	sessionLifetime,
	stale,
	type ChannelChoices,
	type RoleChange,
} from './channel-choices.js';
import { channelFormLimit, offerChannelForm } from './channel-picker-form.js';

type Control = ButtonInteraction | StringSelectMenuInteraction;

function pageOf(state: ChannelChoices | undefined, index: number) {
	if (!state) {
		return;
	}
	const count = Math.max(1, Math.ceil(state.choices.length / pageSize));
	if (index < 0 || index >= count) {
		return;
	}
	return {
		...state,
		index,
		count,
		choices: state.choices.slice(index * pageSize, (index + 1) * pageSize),
	};
}

type Page = NonNullable<ReturnType<typeof pageOf>>;

// Keep only the displayed page. Expiry, eviction, and bot restarts all fail closed.
const sessions = new LruCache<string, { generation: string; page: Page }>(1000);

type PageUpdate = { index: number; changes: RoleChange[] };
type PageButton = { id: string; label: string; update?: PageUpdate };

/** Rebuild the same controls for display and for submission against the current page. */
function controlsForPage(page: Page) {
	function navigation(id: string, label: string, index: number): PageButton {
		return {
			id,
			label,
			update:
				index >= 0 && index < page.count
					? { index, changes: [] }
					: undefined,
		};
	}
	function toggle(
		id: string,
		label: string,
		role: Page['huntRole']
	): PageButton {
		const state = role ? (role.selected ? 'On' : 'Off') : 'Unavailable';
		return {
			id,
			label: `${label}: ${state}`,
			update: role
				? {
						index: page.index,
						changes: [{ id: role.id, add: !role.selected }],
				  }
				: undefined,
		};
	}

	const buttonRows: PageButton[][] = [];
	if (page.count > 1) {
		buttonRows.push([
			navigation('previous', 'Previous page', page.index - 1),
			navigation('next', 'Next page', page.index + 1),
		]);
	}
	buttonRows.push([
		toggle('round', 'View all puzzles in this round', page.roundRole),
		toggle('hunt', 'View all puzzles in this hunt', page.huntRole),
	]);
	const select = page.choices.length
		? {
				id: 'select',
				choices: page.choices,
				update(values: readonly string[]): PageUpdate | undefined {
					const changes = selectionChanges(page.choices, values);
					return changes && { index: page.index, changes };
				},
		  }
		: undefined;
	return { buttonRows, select };
}

async function show(interaction: Control, page: Page) {
	const { buttonRows, select } = controlsForPage(page);
	const components: ActionRowBuilder<
		ButtonBuilder | StringSelectMenuBuilder
	>[] = [];
	if (select) {
		const menu = new StringSelectMenuBuilder()
			.setCustomId(`${pickerSelect.name}:${interaction.id}:${select.id}`)
			.setPlaceholder('Choose individual puzzle channels on this page')
			.setMinValues(0)
			.setMaxValues(select.choices.length)
			.setOptions(
				select.choices.map(({ id, name, role }) => ({
					label: name,
					value: id,
					default: role.selected,
				}))
			);
		components.push(
			new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)
		);
	}
	for (const row of buttonRows) {
		components.push(
			new ActionRowBuilder<ButtonBuilder>().addComponents(
				row.map(({ id, label, update }) =>
					new ButtonBuilder()
						.setCustomId(
							`${pickerButton.name}:${interaction.id}:${id}`
						)
						.setLabel(label)
						.setStyle(ButtonStyle.Secondary)
						.setDisabled(!update)
				)
			)
		);
	}
	const message = await interaction.editReply({
		content: [
			`**${escapeMarkdown(page.name)}** · Page ${page.index + 1} of ${
				page.count
			}`,
			page.choices.length
				? 'Select the puzzle roles you want on this page. Other pages keep their selections.'
				: 'No individual puzzle channels are available in this round.',
			'A role for this round, a parent round, or the whole hunt can make an unselected puzzle visible. Turning off hunt-wide access keeps your round and puzzle roles; turning off round-wide access keeps your puzzle roles.',
		].join('\n'),
		components,
		allowedMentions: { parse: [] },
	});
	sessions.set(
		message.id,
		{ generation: interaction.id, page },
		Date.now() + sessionLifetime
	);
}

/** A modal must be the initial response. If loading a cold hunt takes too long,
 * acknowledge privately first, then offer a button to open the prepared form. */
export const chooseChannels = {
	kind: 'button',
	name: chooseChannelsAction,
	async run(interaction) {
		if (interaction.deferred || interaction.replied) {
			return;
		}
		const prepare = async () => {
			if (
				!interaction.guild ||
				!interaction.message.pinned ||
				interaction.message.flags.has(MessageFlags.Ephemeral)
			) {
				return;
			}
			const context = await getHuntContext(
				interaction.client as BelleBotClient,
				interaction.guild
			);
			if (!context) {
				return;
			}
			const member =
				interaction.inCachedGuild() && interaction.member
					? interaction.member
					: await getMember(interaction);
			return channelChoices(context, interaction, member);
		};
		const ready = prepare();
		const slow = Symbol();
		let timer: ReturnType<typeof setTimeout>;
		let state: ChannelChoices | undefined | typeof slow;
		try {
			state = await Promise.race([
				ready,
				new Promise<typeof slow>((resolve) => {
					timer = setTimeout(() => resolve(slow), 1500);
				}),
			]);
		} finally {
			clearTimeout(timer);
		}
		if (state === slow) {
			await interaction.deferReply({ flags: MessageFlags.Ephemeral });
			state = await ready;
		}
		if (
			state &&
			(state.choices.length || state.huntRole || state.roundRole) &&
			state.choices.length <= channelFormLimit
		) {
			await offerChannelForm(interaction, state);
			return;
		}
		if (!interaction.deferred) {
			await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		}
		if (!state) {
			await interaction.editReply(
				'Choose channels from the pinned directory in an active round index.'
			);
		} else if (!state.choices.length) {
			await interaction.editReply('No channel roles are available here.');
		} else {
			await show(interaction, pageOf(state, 0));
		}
	},
} satisfies Registration;

async function privateNotice(
	interaction: MessageComponentInteraction,
	content: string
) {
	const options = { content, flags: MessageFlags.Ephemeral as const };
	if (interaction.deferred || interaction.replied) {
		await interaction.followUp(options);
	} else {
		await interaction.reply(options);
	}
}

/** Subactions can only update the private message produced by chooseChannels. */
async function updatePicker(
	context: PuzzlehuntContext,
	interaction: Control,
	[generation, action]: readonly string[]
) {
	if (!interaction.message.flags.has(MessageFlags.Ephemeral)) {
		await privateNotice(
			interaction,
			'Open the private picker from the round pin.'
		);
		return;
	}
	// deferUpdate leaves ephemeral null; deferReply sets it to a boolean.
	// Never write roles or render a private picker into a separately deferred reply.
	if (!interaction.deferred || interaction.ephemeral !== null) {
		return;
	}

	const key = interaction.message.id;
	const session = sessions.get(key);
	if (!session || session.generation !== generation || !interaction.guild) {
		await privateNotice(interaction, stale);
		return;
	}
	const member = await getMember(interaction);
	const page = pageOf(
		channelChoices(context, interaction, member),
		session.page.index
	);
	if (
		!page ||
		!isDeepStrictEqual(page, session.page) ||
		sessions.get(key) !== session
	) {
		await privateNotice(interaction, stale);
		return;
	}

	const { buttonRows, select } = controlsForPage(page);
	const update = interaction.isButton()
		? buttonRows.flat().find(({ id }) => id === action)?.update
		: select && action === select.id
		? select.update(interaction.values)
		: undefined;
	if (!update) {
		await privateNotice(interaction, stale);
		return;
	}

	// Consume this render before any writes. Partial failures must be reopened, not replayed.
	sessions.delete(key);
	const { index, changes } = update;
	await applyRoles(member, changes);
	const updated = pageOf(
		channelChoices(
			context,
			interaction,
			changes.length ? await getMember(interaction) : member
		),
		index
	);
	if (updated) {
		await show(interaction, updated);
	} else {
		await privateNotice(interaction, stale);
	}
}

// Discord allows 25 options per select, so the form's two puzzle selects fit
// 50 channels. Rounds with more selectable puzzle channels use these buttons
// and the select menu to page through the choices in a private message.
export const pickerButton = {
	kind: 'button',
	name: 'picker',
	argCount: 2,
	acknowledgement: 'updatePrivateMessage',
	runWithHunt: updatePicker,
} satisfies Registration;

export const pickerSelect = {
	...pickerButton,
	kind: 'stringSelect',
} satisfies Registration;
