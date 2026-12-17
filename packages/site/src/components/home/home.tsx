import * as React from 'react';
import './home.css';
import { Button } from '../../fast';
import { createAddBotToServerUrl } from '../../store/auth';
import belleUrl from './assets/belle.jpg';

export const Home: React.FC = () => {
	const onClick = () => {
		window.location.href = createAddBotToServerUrl();
	};
	return (
		<main className="home">
			<div className="home-intro">
				<h1>Puzzlehunt Collab Made Easy</h1>
				<p>
					Organize rounds, track solves, and share puzzle sheets with
					your team in Discord.
				</p>
				<Button appearance="accent" onClick={onClick}>
					Install on Discord
				</Button>
				<p>
					Already solving? Use the{' '}
					<a href="/about#chrome-extension">
						Belle Puzzles Chrome extension
					</a>{' '}
					to open a puzzle and its sheet side by side.
				</p>
			</div>
			<img src={belleUrl} width={3024} height={4032} alt="Belle" />
		</main>
	);
};
