/**
 * Tiny request logger. Morgan is the production logger; this gives consistent
 * tags in dev for issues outside the HTTP path (DB, S3, etc.).
 */
export function log(...args) {
  // eslint-disable-next-line no-console
  console.log('[jaagruk]', ...args);
}

export function warn(...args) {
  // eslint-disable-next-line no-console
  console.warn('[jaagruk]', ...args);
}

export function error(...args) {
  // eslint-disable-next-line no-console
  console.error('[jaagruk]', ...args);
}
