import * as React from 'react';
import { Provider } from 'react-redux';
import { PersistGate } from 'redux-persist/integration/react';
import { Router } from './router';
import { applyColorScheme } from './fast/design';
import { useAppSelector } from './store/hooks';
import { persistor, store } from './store/store';
import './app.css';

export const App: React.FC = () => {
	return (
		<Provider store={store}>
			<PersistGate loading={null} persistor={persistor}>
				<ThemedSite />
			</PersistGate>
		</Provider>
	);
};

function ThemedSite() {
	const theme = useAppSelector((state) => state.theme);
	React.useLayoutEffect(() => {
		if (theme !== 'system') {
			applyColorScheme(theme);
			return;
		}
		const media = window.matchMedia('(prefers-color-scheme: dark)');
		const sync = () => applyColorScheme(media.matches ? 'dark' : 'light');
		sync();
		media.addEventListener('change', sync);
		return () => media.removeEventListener('change', sync);
	}, [theme]);
	return <Router />;
}
