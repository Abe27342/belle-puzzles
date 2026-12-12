import type { ReactNode } from 'react';
import './feedback.css';

export function ErrorMessage({
	children,
	id,
}: {
	children: ReactNode;
	id?: string;
}) {
	return (
		<p role="alert" className="site-feedback-error" id={id}>
			{children}
		</p>
	);
}
