import discord from './icons/discord.svg';
import drive from './icons/drive.svg';
import sheets from './icons/sheets.svg';

const paths = {
	back: 'M20 12H4m7-7-7 7 7 7',
	switch: 'M3 7h17m-5-5 5 5-5 5M21 17H4m5-5-5 5 5 5',
	puzzle: 'M3 8h5V6a3 3 0 1 1 6 0v2h5v5h1a3 3 0 0 1 0 6h-1v3h-6v-2a3 3 0 0 0-6 0v2H3z',
	round: 'M3 7V5h6l2 3h10v12H3z',
	rename: 'm4 16 10-10 4 4L8 20l-5 1zM14 6l2-2a1.4 1.4 0 0 1 2 0l2 2a1.4 1.4 0 0 1 0 2l-2 2',
	parent: 'M5 3v10a3 3 0 0 0 3 3h12m-5-5 5 5-5 5',
	link: 'm9 15 6-6m-2-2 2-2a4.2 4.2 0 0 1 6 6l-3 3a4.2 4.2 0 0 1-6 0m-1 3-2 2a4.2 4.2 0 0 1-6-6l3-3a4.2 4.2 0 0 1 6 0',
	solve: 'm4 12 5 5L20 6',
	manage: 'M3 7h4m6 0h8M3 17h10m6 0h2M7 4h6v6H7zM13 14h6v6h-6z',
	delete: 'M4 6h16M9 6V3h6v3m-9 0 1 15h10l1-15M10 10v7m4-7v7',
};

const services = { discord, drive, sheets };
export type HuntIconName = keyof typeof paths | keyof typeof services | 'more';

/** Icons accompany text or an already named button; they don't add to its accessible name. */
export function HuntIcon({ name }: { name: HuntIconName }) {
	if (name === 'discord' || name === 'drive' || name === 'sheets') {
		return (
			<img
				className="hunt-icon"
				alt=""
				width="20"
				height="20"
				src={services[name]}
			/>
		);
	}
	return (
		<svg
			className="hunt-icon"
			aria-hidden="true"
			focusable="false"
			width="20"
			height="20"
			viewBox="0 0 24 24"
		>
			{name === 'more' ? (
				<g fill="currentColor">
					<circle cx="4" cy="12" r="2" />
					<circle cx="12" cy="12" r="2" />
					<circle cx="20" cy="12" r="2" />
				</g>
			) : (
				<path
					d={paths[name]}
					fill="none"
					stroke="currentColor"
					strokeWidth="1.8"
					strokeLinecap="round"
					strokeLinejoin="round"
				/>
			)}
		</svg>
	);
}
