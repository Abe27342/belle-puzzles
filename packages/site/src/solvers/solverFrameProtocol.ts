// Only the handshake and the transfer of a fresh worker port use window messages.
// All puzzle data stays on that worker's port, using SolverRequest/SolverResponse.
export const probe = 'belle:solver:probe';
export const supported = 'belle:solver:supported';
export const unsupported = 'belle:solver:unsupported';
export const prepare = 'belle:solver:prepare';
