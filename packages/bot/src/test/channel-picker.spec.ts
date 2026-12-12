import {
	projectPuzzlehuntView,
	type DocumentNode,
	type DocumentPuzzle,
	type DocumentRound,
} from '@belle-puzzles/puzzlehunt-model';
import { snowflake } from '@belle-puzzles/puzzlehunt-model/document';
import {
	ChannelType,
	ComponentType,
	MessageFlags,
	MessageFlagsBitField,
	type ActionRowBuilder,
	type ButtonBuilder,
	type ButtonInteraction,
	type ModalBuilder,
	type ModalSubmitInteraction,
	type StringSelectMenuBuilder,
	type StringSelectMenuInteraction,
} from 'discord.js';
import { expect, it, vi } from 'vitest';
import {
	chooseChannels,
	pickerButton,
	pickerSelect,
} from '../interactions/channel-picker.js';
import {
	channelFormSubmit,
	openPreparedChannelForm,
} from '../interactions/channel-picker-form.js';
import {
	getHuntContext,
	type PuzzlehuntContext,
} from '../puzzlehunt-context.js';

vi.mock('../puzzlehunt-context.js', () => ({ getHuntContext: vi.fn() }));

type Reply = {
	content: string;
	components: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[];
};

function fixture(count = 51) {
	const assoc = (n: number) => ({
		channelId: snowflake(`${1000 + n}`),
		roleId: snowflake(`${2000 + n}`),
	});
	const round: DocumentRound = {
		id: 'round',
		type: 'round',
		name: 'Main round',
		url: '',
		position: 0,
		discord: { ...assoc(100), indexChannelId: snowflake('10') },
	};
	const nested: DocumentRound = {
		...round,
		id: 'nested',
		parentId: round.id,
		discord: { ...assoc(101), indexChannelId: snowflake('11') },
	};
	const puzzle = (n: number): DocumentPuzzle => ({
		id: `p${n}`,
		type: 'puzzle',
		name: `Puzzle ${n}`,
		url: '',
		position: n,
		parentId: round.id,
		discord: assoc(n),
	});
	const direct = Array.from({ length: count }, (_, n) => puzzle(n));
	const nodes: Record<string, DocumentNode> = Object.fromEntries(
		[
			round,
			nested,
			...direct,
			{ ...puzzle(102), parentId: nested.id },
			{ ...puzzle(103), discord: undefined },
		].map((n) => [n.id, n])
	);
	const channels = new Map<string, { type: ChannelType }>();
	const roles = new Map<string, { editable: boolean }>();
	const huntRole = snowflake('4000');
	roles.set(huntRole, { editable: true });
	for (const { discord } of Object.values(nodes)) {
		if (!discord) continue;
		channels.set(discord.channelId, {
			type: discord.indexChannelId
				? ChannelType.GuildCategory
				: ChannelType.GuildText,
		});
		if (discord.indexChannelId)
			channels.set(discord.indexChannelId, {
				type: ChannelType.GuildText,
			});
		roles.set(discord.roleId, { editable: true });
	}
	const memberRoles = new Set<string>();
	const add = vi.fn(async (id: string) => memberRoles.add(id));
	const remove = vi.fn(async (id: string) => memberRoles.delete(id));
	const guildId = snowflake('1');
	const userId = '2';
	const member = {
		id: userId,
		guild: { id: guildId },
		roles: { cache: memberRoles, add, remove },
	};
	const guild = {
		id: guildId,
		roles: { cache: roles },
		channels: { cache: channels },
		members: { fetch: vi.fn(async () => member) },
	};
	const context = {
		address: { guildId, huntId: 'hunt' },
		allPuzzlesRoleId: huntRole,
		puzzlehunt: {
			guildId,
			get view() {
				return projectPuzzlehuntView({ nodes });
			},
		},
	} as unknown as PuzzlehuntContext;

	const privateId = crypto.randomUUID();
	let shown: Reply;
	const editReply = vi.fn(async (reply: string | Reply) => {
		if (typeof reply !== 'string') shown = reply;
		return { id: privateId };
	});
	const edit = vi.fn();
	const showModal = vi.fn(async (_form: ModalBuilder) => {});
	function event(customId: string, values?: string[]) {
		const opening = customId === 'chooseChannels';
		return {
			guild,
			guildId,
			channelId: round.discord.indexChannelId,
			user: { id: userId },
			client: { user: { id: 'bot' } },
			member,
			inCachedGuild: () => true,
			customId,
			id: crypto.randomUUID(),
			values,
			isButton: () => !values,
			isStringSelectMenu: () => !!values,
			deferred: !opening,
			ephemeral: null as boolean | null,
			replied: false,
			message: {
				id: opening ? 'pin' : privateId,
				channelId: round.discord.indexChannelId,
				author: { id: 'bot' },
				pinned: opening,
				flags: new MessageFlagsBitField(
					opening
						? MessageFlags.IsComponentsV2
						: MessageFlags.Ephemeral
				),
				edit,
			},
			deferReply: vi.fn(async function () {
				this.deferred = true;
				this.ephemeral = true;
			}),
			showModal,
			deferUpdate: vi.fn(),
			reply: vi.fn(),
			followUp: vi.fn(),
			editReply,
		};
	}
	const open = (e = event('chooseChannels'), load = async () => context) => {
		vi.mocked(getHuntContext).mockImplementation(load);
		return chooseChannels.run(e as unknown as ButtonInteraction);
	};
	const form = () => showModal.mock.calls[0][0].toJSON();
	const submit = (values: Record<string, string[]>) => {
		const e = {
			...event('chooseChannels'),
			customId: form().custom_id,
			isModalSubmit: () => true,
			fields: {
				fields: new Map(
					Object.entries(values).map(([id, selected]) => [
						id,
						{ type: ComponentType.StringSelect, values: selected },
					])
				),
			},
		};
		return channelFormSubmit.runWithHunt(
			context,
			e as unknown as ModalSubmitInteraction,
			e.customId.split(':').slice(1)
		);
	};
	const press = (e: ReturnType<typeof event>) =>
		(e.isButton() ? pickerButton : pickerSelect).runWithHunt(
			context,
			e as unknown as ButtonInteraction | StringSelectMenuInteraction,
			e.customId.split(':').slice(1)
		);
	const controls = () =>
		shown.components.flatMap((r) => r.toJSON().components);
	const menu = () =>
		controls().find((c) => c.type === ComponentType.StringSelect);
	const control = (action: string) => {
		const component = controls().find(
			(c) => 'custom_id' in c && c.custom_id.endsWith(`:${action}`)
		);
		if (!component || !('custom_id' in component))
			throw new Error(`Missing ${action}`);
		return component.custom_id;
	};
	const use = (action: string, values?: string[]) =>
		press(event(control(action), values));
	return {
		open,
		form,
		submit,
		showModal,
		press,
		use,
		control,
		controls,
		menu,
		event,
		context,
		round,
		nested,
		direct,
		nodes,
		roles,
		channels,
		huntRole,
		memberRoles,
		add,
		remove,
		editReply,
		edit,
		get content() {
			return shown.content;
		},
	};
}

it('pages through every associated direct puzzle with selections local to each page', async () => {
	const f = fixture(53);
	const role = (i: number) => f.direct[i].discord.roleId;
	const broader = [f.round.discord.roleId, f.huntRole, 'unrelated'];
	for (const id of [role(0), role(25), role(52), ...broader])
		f.memberRoles.add(id);
	await f.open();
	const selections = (start: number, end: number) =>
		expect(f.menu().options.map((o) => [o.value, o.default])).toEqual(
			f.direct
				.slice(start, end)
				.map((p) => [p.id, f.memberRoles.has(p.discord.roleId)])
		);
	expect(f.content).toContain('Page 1 of 3');
	selections(0, 25);
	expect(f.menu()).toMatchObject({ min_values: 0, max_values: 25 });
	await f.use('next');
	selections(25, 50);
	await f.use('select', ['p26', 'p49']);
	expect(f.remove.mock.calls).toEqual([[role(25)]]);
	expect(f.add.mock.calls).toEqual([[role(26)], [role(49)]]);
	selections(25, 50);
	await f.use('next');
	selections(50, 53);
	await f.use('select', []);
	expect(f.memberRoles).toEqual(
		new Set([role(0), role(26), role(49), ...broader])
	);
	await f.use('previous');
	selections(25, 50);
	expect(f.edit).not.toHaveBeenCalled();
});

it('offers wider roles in the form even for an empty round', async () => {
	const f = fixture(0);
	f.memberRoles.add('unrelated');
	await f.open();
	expect(f.form().components).toMatchObject([
		{
			label: 'Broader access',
			component: {
				options: [{ value: 'round' }, { value: 'hunt' }],
			},
		},
	]);
	await f.submit({ broader: ['hunt'] });
	expect(f.memberRoles).toEqual(new Set(['unrelated', f.huntRole]));
});

it.each([1, 25, 26, 32, 50])(
	'prefills %i puzzles in optional selects of at most 25 without writing roles',
	async (count) => {
		const f = fixture(count);
		f.memberRoles.add(f.direct[count - 1].discord.roleId);
		f.memberRoles.add(f.huntRole);
		await f.open();
		const selects = f
			.form()
			.components.flatMap((c) =>
				c.type === ComponentType.Label &&
				c.component.type === ComponentType.StringSelect
					? [c.component]
					: []
			);
		expect(selects).toHaveLength(Math.ceil(count / 25) + 1);
		expect(
			selects.every(
				(s) =>
					!s.required &&
					s.min_values === 0 &&
					s.max_values === s.options.length &&
					s.options.length <= 25
			)
		).toBe(true);
		expect(
			selects
				.slice(0, -1)
				.flatMap((s) => s.options.map((o) => [o.value, o.default]))
		).toEqual(f.direct.map((p, i) => [p.id, i === count - 1]));
		expect(selects.at(-1).options).toMatchObject([
			{ value: 'round', default: false },
			{ value: 'hunt', default: true },
		]);
		expect(f.add).not.toHaveBeenCalled();
		expect(f.remove).not.toHaveBeenCalled();
		expect(f.editReply).not.toHaveBeenCalled();
	}
);

it('submits both groups and broader access together, preserving unoffered roles; rejects replay', async () => {
	const f = fixture(32);
	for (const r of ['other', f.huntRole, f.direct[31].discord.roleId])
		f.memberRoles.add(r);
	await f.open();
	const selection: Record<string, string[]> = {
		'puzzles:0': ['p1'],
		'puzzles:25': [],
		broader: ['round'],
	};
	await f.submit(selection);
	expect(f.memberRoles).toEqual(
		new Set(['other', f.round.discord.roleId, f.direct[1].discord.roleId])
	);
	await f.submit(selection);
	expect(f.editReply).toHaveBeenLastCalledWith(
		expect.stringContaining('out of date')
	);
});

it('rejects invalid second-group values without applying valid first-group changes', async () => {
	const f = fixture(32);
	await f.open();
	await f.submit({ 'puzzles:0': ['p0'], 'puzzles:25': ['p0'], broader: [] });
	expect(f.editReply).toHaveBeenCalledWith(
		expect.stringContaining('out of date')
	);
	expect(f.add).not.toHaveBeenCalled();
	expect(f.remove).not.toHaveBeenCalled();
});

it('can still open the form privately after a slow model lookup', async () => {
	vi.useFakeTimers();
	try {
		const f = fixture(1);
		let resolve!: (context: PuzzlehuntContext) => void;
		const delayed = new Promise<PuzzlehuntContext>((r) => {
			resolve = r;
		});
		const pin = f.event('chooseChannels');
		const work = f.open(pin, () => delayed);
		await vi.advanceTimersByTimeAsync(1500);
		expect(pin.deferReply).toHaveBeenCalledWith({
			flags: MessageFlags.Ephemeral,
		});
		resolve(f.context);
		await work;
		expect(f.showModal).not.toHaveBeenCalled();
		const openButton = f.controls()[0];
		if (!('custom_id' in openButton))
			throw new Error('Expected private form launcher.');
		const button = f.event(openButton.custom_id);
		await openPreparedChannelForm.run(
			button as unknown as ButtonInteraction,
			button.customId.split(':').slice(1)
		);
		expect(f.showModal).toHaveBeenCalledOnce();
		expect(f.add).not.toHaveBeenCalled();
	} finally {
		vi.useRealTimers();
	}
});

it('offers the hunt toggle on every page and preserves explicit round and puzzle roles when switched off', async () => {
	const f = fixture(51);
	const explicit = [
		f.round.discord.roleId,
		f.direct[0].discord.roleId,
		f.direct[50].discord.roleId,
	];
	for (const role of explicit) f.memberRoles.add(role);
	await f.open();
	const huntButton = () =>
		f
			.controls()
			.find((c) => 'custom_id' in c && c.custom_id === f.control('hunt'));
	expect(huntButton()).toMatchObject({
		label: 'View all puzzles in this hunt: Off',
		disabled: false,
	});
	await f.use('hunt');
	await f.use('next');
	expect(huntButton()).toMatchObject({
		label: 'View all puzzles in this hunt: On',
	});
	await f.use('next');
	expect(huntButton()).toMatchObject({
		label: 'View all puzzles in this hunt: On',
	});
	await f.use('hunt');
	expect(huntButton()).toMatchObject({
		label: 'View all puzzles in this hunt: Off',
	});
	expect(f.remove.mock.calls).toEqual([[f.huntRole]]);
	expect(f.memberRoles).toEqual(new Set(explicit));
});

it('does not edit a public message even if routed a misplaced control or incorrectly acknowledged pin', async () => {
	const f = fixture();
	const pin = f.event('chooseChannels');
	pin.deferred = true;
	pin.ephemeral = null; // Incorrect deferUpdate of the public pin.
	await f.open(pin);
	expect(f.editReply).not.toHaveBeenCalled();

	await f.open();
	const e = f.event(f.control('hunt'));
	e.deferred = false;
	e.message.flags = new MessageFlagsBitField();
	f.editReply.mockClear();
	await f.press(e);
	expect(e.reply).toHaveBeenCalledWith(
		expect.objectContaining({ flags: MessageFlags.Ephemeral })
	);
	expect(e.deferUpdate).not.toHaveBeenCalled();
	expect(f.editReply).not.toHaveBeenCalled();
	expect(f.edit).not.toHaveBeenCalled();
	expect(f.add).not.toHaveBeenCalled();

	const misacknowledged = f.event(f.control('hunt'));
	misacknowledged.ephemeral = false; // Incorrect deferReply without the ephemeral flag.
	await f.press(misacknowledged);
	expect(f.editReply).not.toHaveBeenCalled();
	expect(f.add).not.toHaveBeenCalled();
});

it('requires a current pinned directory in a matching round index', async () => {
	const f = fixture();
	const pin = f.event('chooseChannels');
	pin.message.pinned = false;
	await f.open(pin);
	const wrongChannel = f.event('chooseChannels');
	wrongChannel.channelId = wrongChannel.message.channelId =
		f.direct[0].discord.channelId;
	await f.open(wrongChannel);
	expect(f.editReply.mock.calls.map(([r]) => typeof r)).toEqual([
		'string',
		'string',
	]);
	expect(f.edit).not.toHaveBeenCalled();
});

it('does not apply an open form to a changed puzzle-to-role mapping', async () => {
	const f = fixture(1);
	await f.open();
	const first = f.direct[0];
	const replacement = snowflake('6000');
	f.roles.set(replacement, { editable: true });
	f.nodes[first.id] = {
		...first,
		discord: { ...first.discord, roleId: replacement },
	};
	await f.submit({ 'puzzles:0': [first.id], broader: ['hunt'] });
	expect(f.editReply).toHaveBeenLastCalledWith(
		expect.stringContaining('out of date')
	);
	expect(f.add).not.toHaveBeenCalled();
	expect(f.remove).not.toHaveBeenCalled();
});

it.each([
	['other page', ['p0', 'p25']],
	['nested puzzle', ['p102']],
	['unassociated puzzle', ['p103']],
	['role ID instead of puzzle ID', ['4000']],
	['duplicate', ['p0', 'p0']],
])('rejects the entire selection for %s', async (_reason, values: string[]) => {
	const f = fixture();
	await f.open();
	const e = f.event(f.control('select'), values);
	await f.press(e);
	expect(e.followUp).toHaveBeenCalledWith(
		expect.objectContaining({ flags: MessageFlags.Ephemeral })
	);
	expect(f.add).not.toHaveBeenCalled();
	expect(f.remove).not.toHaveBeenCalled();
});

it.each([
	'active hunt',
	'guild',
	'round index',
	'reader',
	'message ID',
	'message author',
	'page membership',
	'role mapping',
	'deleted role',
	'deleted channel',
	'current selection',
	'shared role',
	'wide role mapping',
])(
	'rejects a stale or misplaced control after a change to %s',
	async (change) => {
		const f = fixture();
		await f.open();
		const e = f.event(f.control('select'), ['p0']);
		const first = f.direct[0];
		switch (change) {
			case 'active hunt':
				f.context.address = {
					...f.context.address,
					huntId: 'new hunt',
				};
				break;
			case 'guild':
				f.context.address = {
					...f.context.address,
					guildId: snowflake('42'),
				};
				break;
			case 'round index':
				e.channelId = e.message.channelId =
					f.nested.discord.indexChannelId;
				break;
			case 'reader':
				e.user.id = 'other';
				break;
			case 'message ID':
				e.message.id = 'other message';
				break;
			case 'message author':
				e.message.author.id = 'other bot';
				break;
			case 'page membership':
				f.nodes[first.id] = { ...first, parentId: f.nested.id };
				break;
			case 'role mapping':
				f.roles.set('999', { editable: true });
				f.nodes[first.id] = {
					...first,
					discord: { ...first.discord, roleId: snowflake('999') },
				};
				break;
			case 'deleted role':
				f.roles.delete(first.discord.roleId);
				break;
			case 'deleted channel':
				f.channels.delete(first.discord.channelId);
				break;
			case 'current selection':
				f.memberRoles.add(f.direct[1].discord.roleId);
				break;
			case 'shared role':
				f.nodes[first.id] = {
					...first,
					discord: {
						...first.discord,
						roleId: f.huntRole,
					},
				};
				break;
			case 'wide role mapping':
				f.context.allPuzzlesRoleId = 'other';
				break;
		}
		await f.press(e);
		expect(e.followUp).toHaveBeenCalledOnce();
		expect(f.editReply).toHaveBeenCalledTimes(1); // Only the original private reply.
		expect(f.add).not.toHaveBeenCalled();
		expect(f.remove).not.toHaveBeenCalled();
	}
);

it('rejects previous renders, disabled navigation and incorrect component types without discarding the current page', async () => {
	const f = fixture();
	await f.open();
	const replay = f.event(f.control('select'), ['p0']);
	const previous = f.event(f.control('previous'));
	const wrongType = f.event(f.control('hunt'), []);
	await f.press(previous);
	await f.press(wrongType);
	await f.use('next');
	await f.press(replay);
	for (const e of [previous, wrongType, replay])
		expect(e.followUp).toHaveBeenCalledOnce();
	await f.use('select', ['p25']);
	expect(f.add.mock.calls).toEqual([[f.direct[25].discord.roleId]]);
});

it('rejects disabled buttons on the current page without consuming its controls', async () => {
	const f = fixture(51);
	f.roles.delete(f.huntRole);
	await f.open();
	await f.use('next');
	await f.use('next');
	for (const action of ['next', 'hunt']) {
		const id = f.control(action);
		expect(f.controls()).toContainEqual(
			expect.objectContaining({ custom_id: id, disabled: true })
		);
		const e = f.event(id);
		await f.press(e);
		expect(e.followUp).toHaveBeenCalledOnce();
		expect(f.content).toContain('Page 3 of 3');
	}
	expect(f.add).not.toHaveBeenCalled();
	expect(f.remove).not.toHaveBeenCalled();
	await f.use('previous');
	expect(f.content).toContain('Page 2 of 3');
});

it('consumes a render before applying writes, including when a role update fails', async () => {
	const f = fixture();
	await f.open();
	const first = f.event(f.control('select'), ['p0', 'p1']);
	const concurrent = f.event(f.control('hunt'));
	f.add.mockRejectedValueOnce(new Error('Role was deleted'));
	await Promise.all([
		expect(f.press(first)).rejects.toThrow('Role was deleted'),
		f.press(concurrent),
	]);
	await f.press(first);
	expect(concurrent.followUp).toHaveBeenCalledOnce();
	expect(first.followUp).toHaveBeenCalledOnce();
	expect(f.add.mock.calls).toEqual(
		f.direct.slice(0, 2).map((p) => [p.discord.roleId])
	);
	expect(f.editReply).toHaveBeenCalledTimes(1);
});

it('expires an idle private message', async () => {
	const f = fixture();
	await f.open();
	const clock = vi
		.spyOn(Date, 'now')
		.mockReturnValue(Date.now() + 16 * 60 * 1000);
	try {
		const e = f.event(f.control('round'));
		await f.press(e);
		expect(e.followUp).toHaveBeenCalledOnce();
		expect(f.add).not.toHaveBeenCalled();
	} finally {
		clock.mockRestore();
	}
});
