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
import {
	puzzleSolveAction,
	puzzleStatusAction,
} from '../utils/puzzle-form-actions.js';

type Action = typeof puzzleStatusAction | typeof puzzleSolveAction;
const submitActionName = (action: Action) => `${action}Submit`;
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
			const solve = action === puzzleSolveAction;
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
					.setCustomId(
						`${submitActionName(action)}:${huntId}:${puzzleId}`
					)
					.setTitle(solve ? 'Solve puzzle' : 'Update puzzle status')
					.addLabelComponents(label)
			);
		},
	} satisfies Registration;
}

function submitForm(action: Action) {
	return {
		kind: 'modalSubmit',
		name: submitActionName(action),
		argCount: 2,
		async runWithHunt(
			{ address, puzzlehunt },
			interaction,
			[huntId, puzzleId]
		) {
			const puzzle = puzzleForChannel(puzzlehunt, interaction.channelId);
			// A Discord server can host multiple hunts over time. An old pin or
			// open form must never write to the server's next active hunt.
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
				action === puzzleSolveAction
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

export const puzzleStatus = openForm(puzzleStatusAction);
export const puzzleSolve = openForm(puzzleSolveAction);
export const puzzleStatusSubmit = submitForm(puzzleStatusAction);
export const puzzleSolveSubmit = submitForm(puzzleSolveAction);
