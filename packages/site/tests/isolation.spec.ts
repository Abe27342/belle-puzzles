// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, rm } from 'node:fs/promises';
import { get, type IncomingMessage } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, preview } from 'vite';
import { expect, it, onTestFinished } from 'vitest';
import deploymentConfig from '../staticwebapp.config.json';
import { isolationHeaders, z3AssetCacheControl } from '../solver-assets';

const hostHeaders = {
	'Document-Isolation-Policy': 'isolate-and-require-corp',
	'Content-Security-Policy': "frame-ancestors 'self'",
};
const siteRoot = fileURLToPath(new URL('..', import.meta.url));

it('limits SWA top-level isolation to the fallback solver pages', () => {
	expect(deploymentConfig).not.toHaveProperty('globalHeaders');
	expect(
		deploymentConfig.routes.filter(
			({ headers }) => 'Cross-Origin-Opener-Policy' in headers
		)
	).toEqual(
		['/isolated/solvers', '/isolated/solvers/*'].map((route) => ({
			route,
			rewrite: '/index.html',
			headers: isolationHeaders,
		}))
	);
	expect(isolationHeaders).toEqual({
		'Cross-Origin-Opener-Policy': 'same-origin',
		'Cross-Origin-Embedder-Policy': 'require-corp',
	});
	expect(deploymentConfig.navigationFallback.rewrite).toBe('/index.html');
});

it('keeps SWA resource isolation on the bootstrap, Z3, and Penpa host', () => {
	const resourceRoutes = deploymentConfig.routes.filter(
		({ headers }) =>
			headers['Cross-Origin-Embedder-Policy'] === 'require-corp' &&
			!('Cross-Origin-Opener-Policy' in headers)
	);
	expect(resourceRoutes.map(({ route }) => route).sort()).toEqual([
		'/assets/bootstrap-*',
		'/solver-assets/penpa/host.html',
		'/solver-assets/z3/*',
	]);
});

it('serves the SWA iframe entry without a rewrite or top-level isolation', () => {
	expect(
		deploymentConfig.routes.find(
			({ route }) => route === '/solver-host.html'
		)
	).toEqual({ route: '/solver-host.html', headers: hostHeaders });
	expect(deploymentConfig.navigationFallback.exclude).toContain(
		'/solver-host.html'
	);
});

function getPage(port: number, path: string) {
	return new Promise<IncomingMessage>((resolve, reject) => {
		get(
			{ host: '127.0.0.1', port, path, headers: { accept: 'text/html' } },
			resolve
		).on('error', reject);
	});
}

async function startHostingServer(mode: string) {
	const listen = { host: '127.0.0.1', port: 0, strictPort: false };
	if (mode === 'dev') {
		const server = await createServer({
			root: siteRoot,
			optimizeDeps: { noDiscovery: true },
			server: { ...listen, preTransformRequests: false },
		});
		return server.listen();
	}
	// Preview only needs the HTML entries to exercise routing; no production build.
	const outDir = join(
		siteRoot,
		'node_modules',
		`.hosting-preview-${randomUUID()}`
	);
	await mkdir(outDir);
	onTestFinished(() => rm(outDir, { recursive: true, force: true }));
	for (const entry of ['index.html', 'solver-host.html']) {
		await copyFile(join(siteRoot, entry), join(outDir, entry));
	}
	return preview({ root: siteRoot, preview: listen, build: { outDir } });
}

it.each(['dev', 'preview'])(
	'applies scoped isolation on Vite %s responses',
	async (mode) => {
		const server = await startHostingServer(mode);
		try {
			expect(server.config.build.rolldownOptions.input).toEqual({
				main: fileURLToPath(new URL('../index.html', import.meta.url)),
				solverHost: fileURLToPath(
					new URL('../solver-host.html', import.meta.url)
				),
			});
			const address = server.httpServer?.address();
			if (!address || typeof address === 'string') {
				throw new Error('Expected TCP listener');
			}
			for (const [path, expected] of [
				['/isolated/solvers?tab=all', isolationHeaders],
				['/isolated/solvers/masyu?example=1', isolationHeaders],
				['/solver-host.html?instance=1', hostHeaders],
				['/solvers?return=/isolated/solvers', {}],
				['/solvers/masyu', {}],
				['/isolated/solvers-old', {}],
				['/', {}],
			] as const) {
				const response = await getPage(address.port, path);
				expect(response.statusCode, path).toBe(200);
				let html = '';
				for await (const chunk of response) {
					html += chunk;
				}
				expect(html, path).toContain(
					expected === hostHeaders
						? '/src/solvers/solverHost.ts'
						: '/src/main.tsx'
				);
				for (const name of [
					...Object.keys(isolationHeaders),
					...Object.keys(hostHeaders),
				]) {
					expect(
						response.headers[name.toLowerCase()],
						`${path}: ${name}`
					).toBe(Reflect.get(expected, name));
				}
			}
		} finally {
			await server.close();
		}
	}
);

it('hosts public pages without a managed API', () => {
	expect(deploymentConfig).not.toHaveProperty('platform.apiRuntime');
	for (const rule of deploymentConfig.routes) {
		expect(rule.route).not.toMatch(/^\/api(?:\/|$)/);
		expect(rule).not.toHaveProperty('allowedRoles');
	}
});

it('caches only versioned Z3 assets with a long immutable lifetime', () => {
	expect(
		deploymentConfig.routes.find(
			({ route }) => route === '/solver-assets/z3/*'
		)
	).toMatchObject({
		route: '/solver-assets/z3/*',
		headers: { 'Cache-Control': z3AssetCacheControl },
	});
	expect(z3AssetCacheControl).toBe('public, max-age=31536000, immutable');
});
