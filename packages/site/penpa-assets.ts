import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';
import { isolationHeaders } from './solver-assets';

// Bundle the necessary penpa assets to support puzzle rendering.
export function penpaAssets(): Plugin {
	const root = new URL('../../vendor/penpa-edit/', import.meta.url);
	const base = '/solver-assets/penpa/';
	function readVendor(path: string) {
		try {
			return readFileSync(new URL(path, root), 'utf8');
		} catch (cause) {
			throw new Error(
				`Cannot read Penpa ${path}. Run git submodule update --init.`,
				{ cause }
			);
		}
	}
	// Penpa uses shared globals, so the order here matters and is chosen to preserve
	// the upstream's expected load order.
	const bundle = [
		'libs/CanvasRenderingContext2D.ext.js',
		'style.js',
		'conflicts.js', // The base puzzle constructor instantiates the conflict checker, so we need it despite not using it.
		'class_p.js',
		'class_square.js',
	]
		.map((name) => readVendor(`docs/js/${name}`))
		.join('\n;\n');
	const hash = createHash('sha256').update(bundle).digest('hex');
	const bundleUrl = `${base}vendor/${hash}.js`;
	const hostUrl = `${base}host.html`;
	const files = new Map([
		[bundleUrl, bundle],
		[`${base}LICENSE.txt`, readVendor('LICENSE')],
		[`${base}CREDITS.md`, readVendor('CREDITS.md')],
	]);
	const renderHost = () =>
		readFileSync(
			new URL('./src/solvers/penpa-host.html', import.meta.url),
			'utf8'
		).replace('__PENPA_BUNDLE_URL__', bundleUrl);
	return {
		name: 'penpa-assets',
		configureServer(server) {
			server.middlewares.use((req, res, next) => {
				const path = req.url?.split('?')[0] ?? '';
				const source =
					path === hostUrl ? renderHost() : files.get(path);
				if (source === undefined) {
					return next();
				}
				res.writeHead(200, {
					...isolationHeaders,
					'Content-Type':
						path === hostUrl
							? 'text/html; charset=utf-8'
							: path === bundleUrl
							? 'text/javascript'
							: 'text/plain',
					'Cache-Control':
						path === bundleUrl
							? 'public, max-age=31536000, immutable'
							: 'no-cache',
				});
				res.end(source);
			});
		},
		generateBundle() {
			this.emitFile({
				type: 'asset',
				fileName: hostUrl.slice(1),
				source: renderHost(),
			});
			for (const [path, source] of files) {
				this.emitFile({
					type: 'asset',
					fileName: path.slice(1),
					source,
				});
			}
		},
	};
}
