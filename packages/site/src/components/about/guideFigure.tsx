import type { ReactNode } from 'react';

export function GuideFigure({
	src,
	alt,
	width,
	height,
	children,
	loading = 'lazy',
}: {
	src: string;
	alt: string;
	width: number;
	height: number;
	children: ReactNode;
	loading?: 'eager' | 'lazy';
}) {
	return (
		<figure>
			<a href={src}>
				<img {...{ src, alt, width, height, loading }} />
			</a>
			<figcaption>{children}</figcaption>
		</figure>
	);
}
