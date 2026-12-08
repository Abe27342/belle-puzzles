import * as React from 'react';
import './css/login.css';
import { matchPath, Navigate, useSearchParams } from 'react-router-dom';
import { authorizeToDiscord, isLoggedIn } from '../store/auth';
import { useAppSelector } from '../store/hooks';
import { Button, Card } from '../fast';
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
	if (signedIn) return <Navigate replace to={returnPath} />;
	return (
		<Card id="login">
			<h1>Login</h1>
			<p>
				Sign in with the Discord account you use for your puzzlehunts to
				view them here.
			</p>
			{searchParams.get('error') === 'discord' && (
				<p role="alert">Discord sign-in failed. Please try again.</p>
			)}
			<Button onClick={() => authorizeToDiscord(returnPath)}>
				Sign in with Discord
			</Button>
		</Card>
	);
};

export function useIsLoggedIn(): boolean {
	return useAppSelector(isLoggedIn);
}
