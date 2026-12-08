// @vitest-environment node
import { expect, it } from 'vitest';
import deploymentConfig from '../staticwebapp.config.json';
import { isolationHeaders, z3AssetCacheControl } from '../solver-assets';

it('isolates the solver documents without imposing isolation on hunt pages', () => {
	expect(deploymentConfig).not.toHaveProperty('globalHeaders');
	for (const path of ['/solvers', '/solvers/*']) {
		expect(
			deploymentConfig.routes.find(({ route }) => route === path)
		).toMatchObject({
			rewrite: '/index.html',
			headers: isolationHeaders,
		});
	}
	expect(isolationHeaders).toEqual({
		'Cross-Origin-Opener-Policy': 'same-origin',
		'Cross-Origin-Embedder-Policy': 'require-corp',
	});
	expect(deploymentConfig.navigationFallback.rewrite).toBe('/index.html');
});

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
