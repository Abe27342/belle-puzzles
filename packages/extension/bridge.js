// The isolated world can talk to the worker. The site only sees these two
// synchronous, read-directory/show-form operations, never browser tab data.
(() => {
	chrome.runtime.onMessage.addListener((request, sender, reply) => {
		if (
			sender.id !== chrome.runtime.id ||
			!['directory', 'draft'].includes(request?.type)
		) {
			return;
		}
		let result = {
			ok: false,
			error: 'Open or refresh a signed-in Belle hunt.',
		};
		const receive = (event) => {
			result = JSON.parse(event.detail);
		};
		document.addEventListener('belle-companion-result-v1', receive, {
			once: true,
		});
		try {
			document.dispatchEvent(
				new CustomEvent('belle-companion-request-v1', {
					detail: JSON.stringify(request),
				})
			);
			reply(result);
		} finally {
			document.removeEventListener('belle-companion-result-v1', receive);
		}
	});
	document.addEventListener('belle-companion-ready-v1', () => {
		if (chrome.runtime.id) {
			void chrome.runtime
				.sendMessage({ type: 'ready' })
				.catch((error) => console.warn('Belle companion:', error));
		}
	});
})();
