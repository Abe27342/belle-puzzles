import * as React from 'react';
import { matchPath, Navigate, useSearchParams } from 'react-router-dom';
import { authorizeToDiscord, isLoggedIn } from '../store/auth';
import { useAppSelector } from '../store/hooks';
import { Button } from '../fast';
import { ErrorMessage } from './errorMessage';
import { localReturnPath } from '../redirect';

export const Login: React.FC = () => {
	const signedIn = useIsLoggedIn();
	const [searchParams] = useSearchParams();
	const requestedPath = localReturnPath(
		searchParams.get('postLoginPathname')
	);
	const returnPath =
		requestedPath &&
		!matchPath(
			'/login',
			new URL(requestedPath, window.location.origin).pathname
		)
			? requestedPath
			: '/home';
	if (signedIn) {
		return <Navigate replace to={returnPath} />;
	}
	return (
		<main className="site-page">
			<h1>Login</h1>
			<p>
				Sign in with the Discord account you use for your puzzlehunts to
				view them here.
			</p>
			{searchParams.get('error') === 'discord' && (
				<ErrorMessage>
					Discord sign-in failed. Please try again.
				</ErrorMessage>
			)}
			<Button
				appearance="accent"
				onClick={() => authorizeToDiscord(returnPath)}
			>
				Sign in with Discord
			</Button>
		</main>
	);
};

export function useIsLoggedIn(): boolean {
	return useAppSelector(isLoggedIn);
}
