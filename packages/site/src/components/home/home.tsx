import * as React from 'react';
import './home.css';
import { Button } from '../../fast';
import { chromeExtensionStoreUrl } from '../../chromeExtension';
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
				<div className="home-actions">
					<Button appearance="accent" onClick={onClick}>
						Install on Discord
					</Button>
					<Button
						appearance="neutral"
						onClick={() => {
							window.location.href = chromeExtensionStoreUrl;
						}}
					>
						Install optional Chrome extension
					</Button>
				</div>
			</div>
			<img src={belleUrl} width={3024} height={4032} alt="Belle" />
		</main>
	);
};
