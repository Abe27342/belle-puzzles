import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { build } from 'vite';

await build({
	base: './',
	build: { rollupOptions: { input: 'popup.html' } },
});

const manifest = JSON.parse(await readFile('manifest.json', 'utf8'));
if (process.argv.includes('--dev')) {
	for (const host of ['127.0.0.1', 'localhost']) {
		const pattern = `http://${host}/*`;
		manifest.host_permissions.push(pattern);
		manifest.content_scripts[0].matches.push(pattern);
		for (const port of [5173, 5174, 9000]) {
			manifest.content_scripts[0].include_globs.push(
				`http://${host}:${port}/*`
			);
		}
	}
}
await writeFile('dist/manifest.json', JSON.stringify(manifest, null, 2));
await copyFile('bridge.js', 'dist/bridge.js');
