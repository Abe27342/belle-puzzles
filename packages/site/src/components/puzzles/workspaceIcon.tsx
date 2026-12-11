const paths = {
	back: 'M20 12H4m7-7-7 7 7 7',
	switch: 'M3 7h17m-5-5 5 5-5 5M21 17H4m5-5-5 5 5 5',
	puzzle: 'M3 8h5V6a3 3 0 1 1 6 0v2h5v5h1a3 3 0 0 1 0 6h-1v3h-6v-2a3 3 0 0 0-6 0v2H3z',
};

export function WorkspaceIcon({ name }: { name: keyof typeof paths | 'more' }) {
	return (
		<svg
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
