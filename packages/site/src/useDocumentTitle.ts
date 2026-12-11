import { useEffect } from 'react';

const siteTitle = 'Belle Puzzles';

/** Call from the active page; routes without a page title keep the site title. */
export function useDocumentTitle(page?: string) {
	useEffect(() => {
		document.title = page ? `${page} | ${siteTitle}` : siteTitle;
		return () => {
			document.title = siteTitle;
		};
	}, [page]);
}
