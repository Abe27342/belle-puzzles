/**
 * The page uses these window messages to find out whether the frame can host
 * Z3 without reloading the page for cross-origin isolation. If it can, the
 * page gives the frame a dedicated MessagePort for each worker. Solver
 * requests and results travel over that port, not through window messages.
 */

/** Page to frame: check for the capabilities Z3 needs without starting a worker. */
export const probe = 'belle:solver:probe';

/** Frame to page: the capability check passed; the page may request a worker. */
export const supported = 'belle:solver:supported';

/** Frame to page: the capability check failed; use the isolated page instead. */
export const unsupported = 'belle:solver:unsupported';

/** Page to frame: prepare one worker and use the transferred port to talk to it. */
export const prepare = 'belle:solver:prepare';
