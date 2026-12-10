export const solverHomePath = '/solvers';

export function isolatedSolverPath(pathname: string): string {
	return `/isolated${pathname}`;
}

const isolatedHome = isolatedSolverPath(solverHomePath);

export function isIsolatedSolverPath(pathname: string): boolean {
	const path = pathname.toLowerCase();
	return path === isolatedHome || path.startsWith(`${isolatedHome}/`);
}
