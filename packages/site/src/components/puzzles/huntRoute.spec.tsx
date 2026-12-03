import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import { Provider } from 'react-redux';
import { expect, it, vi } from 'vitest';
import { Router } from '../../router';
import { clientPrincipalReceived } from '../../store/auth';
import { store } from '../../store/store';

const puzzle = {
	id: 'a',
	type: 'puzzle',
	name: 'Puzzle A',
	url: 'https://hunt.example/a',
	answer: '',
};
const listeners = new Set<() => void>();
const session = {
	state: { status: 'open' },
	puzzlehunt: {
		puzzles: [puzzle],
		rounds: [
			{
				id: 'r',
				type: 'round',
				name: 'Round',
				url: 'https://hunt.example',
				children: [puzzle],
			},
		],
		subscribe(listener: () => void) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		flush: vi.fn(async () => {}),
	},
	subscribeLifecycle: () => () => {},
	close: vi.fn(),
};
const openFile = vi.fn(async () => session);
vi.mock('@belle-puzzles/puzzlehunt-model/fluid', () => ({
	loadExistingPuzzlehunt: (...args: Parameters<typeof openFile>) =>
		openFile(...args),
}));
vi.mock('./connection', () => ({ createClient: async () => ({}) }));
vi.mock('../../loaders', () => ({
	fetchLoginInfo: async () => null,
	finishAuthReturn: async () => null,
}));
vi.mock('../../store/auth', async (original) => ({
	...(await original<typeof import('../../store/auth')>()),
	isLoggedIn: () => true,
}));
vi.mock('../../services/belleBotApi', async (original) => ({
	...(await original<typeof import('../../services/belleBotApi')>()),
	useGetPuzzlehuntContextQuery: () => ({
		currentData: { fluidFileId: 'file', name: 'Test hunt' },
	}),
}));

it('keeps one live Fluid file across the hunt and puzzle routes and releases it on exit', async () => {
	store.dispatch(
		clientPrincipalReceived({
			identityProvider: 'aad',
			userId: 'test',
			userDetails: 'Test',
			userRoles: [],
		})
	);
	window.history.replaceState(null, '', '/hunt/team');
	render(
		<Provider store={store}>
			<Router />
		</Provider>
	);
	fireEvent.click(await screen.findByText('Open sheet in Belle'));
	await screen.findByRole('link', { name: 'Back to hunt' });
	act(() => {
		puzzle.answer = 'SOLVED';
		listeners.forEach((notify) => notify());
	});
	expect(screen.getByRole('status')).toHaveTextContent('Solved: SOLVED');
	fireEvent.click(screen.getByRole('link', { name: 'Back to hunt' }));
	await screen.findByText('Answer: SOLVED');
	expect(openFile).toHaveBeenCalledTimes(1);
	expect(session.puzzlehunt.flush).not.toHaveBeenCalled();
	expect(session.close).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole('link', { name: 'Home', hidden: true }));
	await waitFor(() => expect(session.close).toHaveBeenCalledTimes(1));
	expect(session.puzzlehunt.flush).toHaveBeenCalledTimes(1);
});
