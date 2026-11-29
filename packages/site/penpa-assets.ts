import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { isolationHeaders } from './solver-assets';

// Bundle the necessary penpa assets to support puzzle rendering.
export function penpaAssets(): Plugin {
	const root = new URL('../../vendor/penpa-edit/', import.meta.url);
	const base = '/solver-assets/penpa/';
	const files = new Map(
		[
			['LICENSE.txt', 'LICENSE'],
			['CREDITS.md', 'CREDITS.md'],
			...[
				'style.js',
				'conflicts.js', // Penpa implementation detail related to puzzle conflicts; not used directly, but necessary for other scripts to work
				'class_p.js', // Base puzzle class
				'class_square.js', // Square grid geometry and draw order
				'libs/CanvasRenderingContext2D.ext.js',
			].map((name) => [name, `docs/js/${name}`]),
		].map(([name, path]) => {
			try {
				return [
					base + name,
					readFileSync(new URL(path, root)),
				] as const;
			} catch (cause) {
				throw new Error(
					`Cannot read Penpa ${path}. Run git submodule update --init.`,
					{ cause }
				);
			}
		})
	);
	return {
		name: 'penpa-assets',
		configureServer(server) {
			server.middlewares.use((req, res, next) => {
				const path = req.url?.split('?')[0] ?? '';
				const source = files.get(path);
				if (!source) return next();
				res.writeHead(200, {
					...isolationHeaders,
					'Content-Type': path.endsWith('.js')
						? 'text/javascript'
						: 'text/plain',
					'Cache-Control': 'no-cache',
				});
				res.end(source);
			});
		},
		generateBundle() {
			for (const [path, source] of files)
				this.emitFile({
					type: 'asset',
					fileName: path.slice(1),
					source,
				});
		},
	};
}
