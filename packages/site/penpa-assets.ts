import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { isolationHeaders } from './solver-assets';

const root = new URL('../../vendor/penpa-edit/', import.meta.url);
const base = '/solver-assets/penpa/';
const bridgeEntry = '/src/solvers/penpa/bridge.ts';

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
const vendorScripts = [
	'libs/CanvasRenderingContext2D.ext.js',
	'style.js',
	'conflicts.js', // The base puzzle constructor instantiates the conflict checker, so we need it despite not using it.
	'class_p.js',
	'class_square.js',
	'class_hex.js',
	'class_tri.js',
];

function buildPenpaBundle() {
	const scripts = vendorScripts
		.map((name) => readVendor(`docs/js/${name}`))
		.join('\n;\n');
	// Every Puzzle constructor installs clipboard listeners that capture the
	// whole board. The read-only renderer must not retain every live preview.
	return `window.Penpa = (function (document) {
			let pu;
			const UserSettings = { displaysize: 36, show_solution: true, custom_colors_on: true };
			const PenpaUI = { set_visible_modes_by_gridtype() {} };
			${scripts}
			return { Puzzle_square, Puzzle_hex, Puzzle_tri, Color, set_font_style,
				displaySize: UserSettings.displaysize,
				setPuzzle(puzzle) { pu = puzzle; }
			};
		})({
			getElementById: id => document.getElementById(id),
			addEventListener() {}
		});`;
}

export function penpaAssets(): Plugin {
	let building = false;
	const bundle = buildPenpaBundle();
	const hash = createHash('sha256').update(bundle).digest('hex');
	const bundleUrl = `${base}vendor/${hash}.js`;
	const hostUrl = `${base}host.html`;
	const files = new Map([
		[bundleUrl, bundle],
		[`${base}LICENSE.txt`, readVendor('LICENSE')],
		[`${base}CREDITS.md`, readVendor('CREDITS.md')],
	]);
	const renderHost = (bridgeUrl: string) =>
		readFileSync(
			new URL('./src/solvers/penpa-host.html', import.meta.url),
			'utf8'
		)
			.replace('__PENPA_BUNDLE_URL__', bundleUrl)
			.replace('__PENPA_BRIDGE_URL__', bridgeUrl);
	return {
		name: 'penpa-assets',
		configResolved(config) {
			building = config.command === 'build';
		},
		buildStart() {
			if (!building) {
				return;
			}
			this.emitFile({
				type: 'chunk',
				id: fileURLToPath(new URL(`.${bridgeEntry}`, import.meta.url)),
				fileName: `${base.slice(1)}bridge.js`,
			});
		},
		configureServer(server) {
			server.middlewares.use((req, res, next) => {
				const path = req.url?.split('?')[0] ?? '';
				const source =
					path === hostUrl
						? renderHost(bridgeEntry)
						: files.get(path);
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
				source: renderHost('bridge.js'),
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
