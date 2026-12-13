import type { IPuzzlehunt, Puzzle } from '@belle-puzzles/puzzlehunt-model';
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

interface PuzzleFormDefinition {
	action: typeof puzzleStatusAction | typeof puzzleSolveAction;
	title: string;
	field: {
		id: string;
		label: string;
		style: TextInputStyle;
		required: boolean;
		description?: string;
	};
	save: (hunt: IPuzzlehunt, puzzle: Puzzle, value: string) => Promise<string>;
}

const stale =
	'This puzzle card is out of date or in the wrong channel. Open the current puzzle card and try again.';

function puzzleForm({ action, title, field, save }: PuzzleFormDefinition) {
	const submitName = `${action}Submit`;
	const button = {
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
			const input = new TextInputBuilder()
				.setCustomId(field.id)
				.setStyle(field.style)
				.setRequired(field.required);
			const label = new LabelBuilder()
				.setLabel(field.label)
				.setTextInputComponent(input);
			if (field.description) {
				label.setDescription(field.description);
			}
			await interaction.showModal(
				new ModalBuilder()
					.setCustomId(`${submitName}:${huntId}:${puzzleId}`)
					.setTitle(title)
					.addLabelComponents(label)
			);
		},
	} satisfies Registration;

	const submit = {
		kind: 'modalSubmit',
		name: submitName,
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
			const value = interaction.fields.getTextInputValue(field.id);
			const result = await save(puzzlehunt, puzzle, value);
			await interaction.editReply(result);
		},
	} satisfies Registration;
	return { button, submit };
}

export const { button: puzzleSolve, submit: puzzleSolveSubmit } = puzzleForm({
	action: puzzleSolveAction,
	title: 'Solve puzzle',
	field: {
		id: 'answer',
		label: 'Answer',
		style: TextInputStyle.Short,
		required: true,
	},
	save: savePuzzleAnswer,
});

export const { button: puzzleStatus, submit: puzzleStatusSubmit } = puzzleForm({
	action: puzzleStatusAction,
	title: 'Update puzzle status',
	field: {
		id: 'status',
		label: 'New status',
		description: 'Leave empty to clear the current status.',
		style: TextInputStyle.Paragraph,
		required: false,
	},
	save: savePuzzleStatus,
});
