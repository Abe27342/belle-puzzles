import { readFile } from 'node:fs/promises';
import { defineConfig } from 'vite';
import productionManifest from './manifest.json';

export default defineConfig(({ mode }) => ({
	base: './',
	build: {
		rollupOptions: {
			input: { popup: 'popup.html', worker: 'src/worker.ts' },
			output: { entryFileNames: '[name].js' },
		},
	},
	plugins: [
		{
			name: 'extension-manifest',
			async generateBundle() {
				const manifest = structuredClone(productionManifest);
				for (const fileName of Object.values(manifest.icons)) {
					const url = new URL(
						`../site/public/${fileName}`,
						import.meta.url
					);
					this.emitFile({
						type: 'asset',
						fileName,
						source: await readFile(url),
					});
				}
				if (mode === 'development') {
					const [bridge] = manifest.content_scripts;
					for (const host of ['127.0.0.1', 'localhost']) {
						const pattern = `http://${host}/*`;
						manifest.host_permissions.push(pattern);
						bridge.matches.push(pattern);
						for (const port of [5173, 5174, 9000]) {
							bridge.include_globs.push(
								`http://${host}:${port}/*`
							);
						}
					}
				}
				this.emitFile({
					type: 'asset',
					fileName: 'manifest.json',
					source: JSON.stringify(manifest, null, 2),
				});
			},
		},
	],
}));
