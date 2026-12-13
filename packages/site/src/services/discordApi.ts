export interface User {
	id: string;
	avatar: string | null;
	username: string;
	global_name: string | null;
}

/** Resolve the account for this token before either is installed as the session. */
export async function fetchDiscordUser(
	token: string,
	signal: AbortSignal
): Promise<User> {
	const response = await fetch('https://discord.com/api/v10/users/@me', {
		headers: { Authorization: `Bearer ${token}` },
		credentials: 'omit',
		redirect: 'error',
		signal,
	});
	if (!response.ok) {
		throw new Error(
			`Discord profile lookup returned HTTP ${response.status}.`
		);
	}
	const { id, username, avatar, global_name } = await response.json();
	if (
		typeof id !== 'string' ||
		!id ||
		typeof username !== 'string' ||
		!(avatar === null || typeof avatar === 'string') ||
		!(global_name == null || typeof global_name === 'string')
	) {
		throw new Error('Discord returned an invalid user profile.');
	}
	return { id, username, avatar, global_name: global_name ?? null };
}
