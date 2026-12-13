import { useEffect } from 'react';

export function useWorkspaceFavicon() {
	useEffect(() => {
		const originals = new Map<HTMLLinkElement, string>();
		for (const icon of document.head.querySelectorAll<HTMLLinkElement>(
			'link[rel="icon"][data-workspace-icon]'
		)) {
			const workspaceIcon = icon.dataset.workspaceIcon;
			if (workspaceIcon) {
				originals.set(icon, icon.href);
				icon.href = workspaceIcon;
			}
		}
		return () => {
			for (const [icon, href] of originals) {
				icon.href = href;
			}
		};
	}, []);
}
