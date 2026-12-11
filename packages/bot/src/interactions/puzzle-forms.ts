import { isUuid } from '@belle-puzzles/puzzlehunt-model/document';
import {
	LabelBuilder,
	MessageFlags,
	ModalBuilder,
	TextInputBuilder,
	TextInputStyle,
} from 'discord.js';
import {
	puzzleForChannel,
	savePuzzleAnswer,
	savePuzzleStatus,
} from '../commands/puzzle-write.js';
import type { Registration } from '../interaction-registrations.js';

type Action = 'puzzleStatus' | 'puzzleSolve';
const stale =
	'This puzzle card is out of date or in the wrong channel. Open the current puzzle card and try again.';

function openForm(action: Action) {
	return {
		kind: 'button',
		name: action,
		argCount: 2,
		async run(interaction, [huntId, puzzleId]) {
			// showModal is the initial acknowledgement. No model lookup or queue wait here.
			if (!isUuid(huntId) || !isUuid(puzzleId)) {
				await interaction.reply({
					content: stale,
					flags: MessageFlags.Ephemeral,
				});
				return;
			}
			const solve = action === 'puzzleSolve';
			const input = new TextInputBuilder()
				.setCustomId(solve ? 'answer' : 'status')
				.setStyle(
					solve ? TextInputStyle.Short : TextInputStyle.Paragraph
				)
				.setRequired(solve);
			const label = new LabelBuilder()
				.setLabel(solve ? 'Answer' : 'New status')
				.setTextInputComponent(input);
			if (!solve)
				label.setDescription(
					'Leave empty to clear the current status.'
				);
			await interaction.showModal(
				new ModalBuilder()
					.setCustomId(`${action}Submit:${huntId}:${puzzleId}`)
					.setTitle(solve ? 'Solve puzzle' : 'Update puzzle status')
					.addLabelComponents(label)
			);
		},
	} satisfies Registration;
}

function submitForm(action: Action) {
	return {
		kind: 'modalSubmit',
		name: `${action}Submit`,
		argCount: 2,
		async runWithHunt(
			{ address, puzzlehunt },
			interaction,
			[huntId, puzzleId]
		) {
			const puzzle = puzzleForChannel(puzzlehunt, interaction.channelId);
			if (
				address.guildId !== interaction.guildId ||
				address.huntId !== huntId ||
				!puzzle ||
				puzzle.id !== puzzleId
			) {
				await interaction.editReply(stale);
				return;
			}
			const result =
				action === 'puzzleSolve'
					? await savePuzzleAnswer(
							puzzlehunt,
							puzzle,
							interaction.fields.getTextInputValue('answer')
					  )
					: await savePuzzleStatus(
							puzzlehunt,
							puzzle,
							interaction.fields.getTextInputValue('status')
					  );
			await interaction.editReply(result);
		},
	} satisfies Registration;
}

export const puzzleStatus = openForm('puzzleStatus');
export const puzzleSolve = openForm('puzzleSolve');
export const puzzleStatusSubmit = submitForm('puzzleStatus');
export const puzzleSolveSubmit = submitForm('puzzleSolve');
