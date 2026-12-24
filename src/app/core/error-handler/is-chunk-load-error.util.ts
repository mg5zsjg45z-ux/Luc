/**
 * A lazy part of the app could not be downloaded. On the web this almost always
 * means a newer version was deployed while the old page was still open, so its
 * hashed files no longer exist on the server.
 */
const CHUNK_LOAD_ERROR_PATTERNS: readonly RegExp[] = [
  // Angular: a `@defer` block failed to load its dependencies
  /NG0?750\b/,
  // Chrome / Edge
  /Failed to fetch dynamically imported module/i,
  // Firefox
  /error loading dynamically imported module/i,
  // Safari
  /Importing a module script failed/i,
  // Safari, when the server answers the missing file with index.html
  /is not a valid JavaScript MIME type/i,
];

export const isChunkLoadError = (err: unknown): boolean => {
  const txt = String(err);
  return CHUNK_LOAD_ERROR_PATTERNS.some((pattern) => pattern.test(txt));
};
