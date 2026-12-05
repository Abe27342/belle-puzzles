/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { isolationHeaders, solverAssets } from './solver-assets';
import { penpaAssets } from './penpa-assets';
import { combinedHostEndpoints } from './src/services/huntEndpoints';
import type { Connect } from 'vite';

const setPageHeaders: Connect.NextHandleFunction = (req, res, next) => {
	const path = req.url?.split('?')[0];
	if (path === '/solvers' || path?.startsWith('/solvers/')) {
		for (const [name, value] of Object.entries(isolationHeaders)) {
			res.setHeader(name, value);
		}
	} else if (
		path?.startsWith('/assets/bootstrap-') ||
		path?.startsWith('/solver-assets/z3/') ||
		path === '/solver-assets/penpa/host.html'
	) {
		res.setHeader(
			'Cross-Origin-Embedder-Policy',
			isolationHeaders['Cross-Origin-Embedder-Policy']
		);
	}
	next();
};

// https://vitejs.dev/config/
export default defineConfig({
	build: {
		sourcemap: true,
	},
	worker: {
		format: 'es',
	},
	optimizeDeps: {
		include: [
			'@belle-puzzles/solver > z3-solver',
			'@belle-puzzles/solver > z3-solver/build/kill-threads.js',
		],
	},
	plugins: [
		{
			name: 'validate-combined-host',
			configResolved({ mode, env }) {
				if (mode === 'combined-host')
					combinedHostEndpoints(
						env.VITE_COMBINED_HOST_ORIGIN,
						env.VITE_BELLE_BOT_CLIENT_ID
					);
			},
		},
		!process.env.VITEST && react(),
		{
			name: 'page-isolation',
			configureServer(server) {
				server.middlewares.use(setPageHeaders);
			},
			configurePreviewServer(server) {
				server.middlewares.use(setPageHeaders);
			},
		},
		solverAssets(),
		penpaAssets(),
	],
	server: {
		port: 5173,
		strictPort: true,
	},
	preview: {
		port: 5173,
		strictPort: true,
	},
	test: {
		globals: true,
		environment: 'jsdom',
		setupFiles: './tests/setup.ts',
		testTimeout: process.env.DEBUGGING ? 999_999_999 : 5_000,
		hookTimeout: process.env.DEBUGGING ? 999_999_999 : 10_000,
	},
});
