import tseslint from 'typescript-eslint';

export default [
	{
		ignores: [
			'vendor/**',
			'packages/site-api/**',
			'**/dist/**',
			'**/coverage/**',
			'**/vite.config.ts.timestamp-*',
		],
	},
	{
		files: ['**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx}'],
		languageOptions: {
			parser: tseslint.parser,
			parserOptions: {
				// Tests and build scripts not owned by a package tsconfig use the fallback.
				project: [
					'./packages/*/tsconfig.json',
					'./tsconfig.eslint.json',
				],
				tsconfigRootDir: import.meta.dirname,
			},
		},
		plugins: { '@typescript-eslint': tseslint.plugin },
		rules: {
			curly: ['error', 'all'],
			'@typescript-eslint/no-floating-promises': 'error',
			'no-async-promise-executor': 'error',
			'no-dupe-keys': 'error',
			'no-unsafe-finally': 'error',
		},
	},
];
