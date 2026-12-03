// Without the tabs permission the worker cannot read an arbitrary tab's URL.
// Check the current top document (including SPA navigation), not a cached tab ID.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
	if (sender.id === chrome.runtime.id && message.type === 'belleRoute') {
		reply(location.origin + location.pathname);
	}
});
