import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { logout } from '../store/logout';
import { useAppDispatch } from '../store/hooks';

export const Logout: React.FC = () => {
	const dispatch = useAppDispatch();
	const navigate = useNavigate();
	React.useEffect(() => {
		let active = true;
		void dispatch(logout()).then(() => {
			if (active) {
				navigate('/home', { replace: true });
			}
		});
		return () => {
			active = false;
		};
	}, [dispatch, navigate]);
	return null;
};
