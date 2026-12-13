function fitDiscordMessage(message: string): string {
	const limit = 2000;
	if (message.length <= limit) {
		return message;
	}
	// Leave room for the omission marker without splitting a surrogate pair.
	const prefix = message.slice(0, limit - 3).replace(/[\uD800-\uDBFF]$/, '');
	return `${prefix}...`;
}

export const puzzleAddedMessage = (parentName: string, name: string): string =>
	fitDiscordMessage(
		`New puzzle unlocked in round "${parentName}": "${name}".`
	);

export const puzzleSolvedMessage = (name: string, answer: string): string =>
	fitDiscordMessage(`${name} solved! Answer: "${answer}".`);

export const puzzleStatusMessage = (name: string, status?: string): string =>
	fitDiscordMessage(
		status
			? `Status updated for ${name}: "${status}".`
			: `Status cleared for ${name}.`
	);
