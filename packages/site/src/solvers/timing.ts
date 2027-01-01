import * as React from 'react';

export function useDebouncedValue<T>(value: T, delay: number) {
	const [settled, setSettled] = React.useState<T>();
	React.useEffect(() => {
		const timer = window.setTimeout(() => setSettled(() => value), delay);
		return () => window.clearTimeout(timer);
	}, [value, delay]);
	return settled;
}

export function useDelayedVisibility(active: boolean, delay: number) {
	const [visible, setVisible] = React.useState(false);
	React.useEffect(() => {
		if (!active) {
			setVisible(false);
			return;
		}
		const timer = window.setTimeout(() => setVisible(true), delay);
		return () => window.clearTimeout(timer);
	}, [active, delay]);
	return active && visible;
}
