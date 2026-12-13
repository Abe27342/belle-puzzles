import { replace, type LoaderFunctionArgs } from 'react-router-dom';
import {
	getPostRedirectPath,
	localReturnPath,
	setPostRedirectPath,
} from '../redirect';
import { login, readDiscordLogin } from '../store/auth';
import { logout } from '../store/logout';
import { store } from '../store/store';

export async function finishAuthReturn({ request }: LoaderFunctionArgs) {
	const destination = localReturnPath(getPostRedirectPath());
	try {
		const session = await readDiscordLogin(request.signal);
		request.signal.throwIfAborted();
		if (session) {
			store.dispatch(login(session));
		}
	} catch (error) {
		if (request.signal.aborted) {
			throw error;
		}
		await store.dispatch(logout());
		const params = new URLSearchParams({ error: 'discord' });
		if (destination) {
			params.set('postLoginPathname', destination);
		}
		return replace(`/login?${params}`);
	}
	setPostRedirectPath(null);
	return replace(destination ?? '/home');
}
