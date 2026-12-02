import * as React from 'react';
import { useLocation, Navigate } from 'react-router';
import { useIsLoggedIn } from './login';

export const LoginGate: React.FC<{ children: React.ReactNode }> = ({
	children,
}) => {
	const isLoggedIn = useIsLoggedIn();

	const location = useLocation();
	if (!isLoggedIn) {
		const searchParams = new URLSearchParams({
			postLoginPathname:
				location.pathname + location.search + location.hash,
		});
		return <Navigate to={`/login?${searchParams}`} replace />;
	}

	return <>{children}</>;
};
