/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { isolationHeaders, solverAssets } from './solver-assets';
import { penpaAssets } from './penpa-assets';
import type { Connect } from 'vite';

const setPageHeaders: Connect.NextHandleFunction = (req, res, next) => {
	const path = req.url?.split('?')[0];
	const allowsFrames = path?.startsWith('/workspace/');
	for (const [name, value] of Object.entries(isolationHeaders)) {
		res.setHeader(
			name,
			allowsFrames && name === 'Cross-Origin-Embedder-Policy'
				? 'unsafe-none'
				: value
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
