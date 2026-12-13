import {
	CacheType,
	CategoryChannel,
	ChatInputCommandInteraction,
	Guild,
	TextBasedChannel,
} from 'discord.js';
import {
	IPuzzlehunt,
	Puzzle,
	Round,
	type DocumentNode,
	type DocumentRound,
} from '@belle-puzzles/puzzlehunt-model';
import '../register-env/index.js';

export function* descendantPuzzles(round: Round): Iterable<Puzzle> {
	for (const child of round.children) {
		switch (child.type) {
			case 'puzzle':
				yield child;
				break;
			case 'round':
				yield* descendantPuzzles(child);
				break;
		}
	}
}

export function findRoundByChannelId(
	channelId: string,
	puzzlehunt: IPuzzlehunt
): Round | undefined {
	for (const round of puzzlehunt.rounds) {
		if (
			round.discord?.channelId === channelId ||
			round.discord?.indexChannelId === channelId
		) {
			return round;
		}
	}
}

export function computeAssociatedRoundOrPuzzle(
	channel: TextBasedChannel | CategoryChannel,
	puzzlehunt: IPuzzlehunt
): Round | Puzzle | undefined {
	const round = findRoundByChannelId(channel.id, puzzlehunt);
	if (round) {
		return round;
	}
	for (const puzzle of puzzlehunt.puzzles) {
		const { discord: discordInfo } = puzzle;
		if (discordInfo?.channelId === channel.id) {
			return puzzle;
		}
	}

	return undefined;
}

export const ROUND_ARG = 'parent_round';

export async function computeParentRound(
	interaction: ChatInputCommandInteraction<CacheType>,
	puzzlehunt: IPuzzlehunt
): Promise<{ valid: boolean; parentRound?: Round }> {
	const puzzleObj = computeAssociatedRoundOrPuzzle(
		interaction.channel,
		puzzlehunt
	);
	let parentRound: Round;
	const parentRoundArg = interaction.options.getChannel(ROUND_ARG);
	if (parentRoundArg) {
		parentRound = findRoundByChannelId(parentRoundArg.id, puzzlehunt);
		if (!parentRound) {
			await interaction.editReply(
				'parent_round should be one of the round channels.'
			);
			return { valid: false };
		}
	} else {
		parentRound =
			puzzleObj?.type === 'puzzle'
				? puzzlehunt.getRound(puzzleObj.parentId)
				: puzzleObj;
	}
	return { valid: true, parentRound };
}

export const BELLE_USER_ID = process.env.CLIENT_ID;

export function assert(condition: boolean, message: string): asserts condition {
	if (!condition) {
		throw new Error(`Assertion failed: ${message}`);
	}
}

// inclusive
export function getAncestorRounds(
	puzzlehunt: { getRound(id: string): DocumentRound },
	puzzleObj: DocumentNode
): DocumentNode[] {
	const ancestorRounds = [];
	for (
		let ancestorRound = puzzleObj;
		ancestorRound !== undefined;
		ancestorRound =
			ancestorRound.parentId !== undefined
				? puzzlehunt.getRound(ancestorRound.parentId)
				: undefined
	) {
		ancestorRounds.push(ancestorRound);
	}
	return ancestorRounds;
}

export const PUZZLE_ADMIN_CHANNEL = 'belle-bot-admin';

/** Include non-text name collisions so they cannot be mistaken for a clean setup. */
export function getHuntAdminChannels(guild: Guild) {
	return guild.channels.cache.filter(
		(channel) => channel.name === PUZZLE_ADMIN_CHANNEL
	);
}
