/**
 * Luc (web version only): rules for cleaning this browser's local copy.
 *
 * The browser copy is only a mirror of the server (SuperSync). Anything the
 * server already has may be cleaned; anything not yet confirmed is NEVER
 * cleaned. When in doubt the answer is NONE.
 *
 * What may be cleaned:
 *  - WIPE_ALL: everything this browser stored (IndexedDB, local storage, caches,
 *    service workers), after the user was idle for WEB_AUTO_WIPE_IDLE_MINUTES.
 *  - CLEAR_CACHES_ONLY: only the downloadable app files (Cache Storage), while the
 *    user is working and the browser uses more than WEB_CACHE_SIZE_LIMIT_BYTES.
 *    The database (the user's data) is never touched by this rule.
 *
 * What is never cleaned: anything while sync is off, while a sync is running,
 * while the status is not IN_SYNC, or while any operation is still unsent.
 */
export const WEB_CACHE_SIZE_LIMIT_BYTES = 150 * 1024 * 1024;

export type WebCleanupAction = 'NONE' | 'WIPE_ALL' | 'CLEAR_CACHES_ONLY';

export interface WebCleanupInput {
  isWeb: boolean;
  isSyncEnabled: boolean;
  idleMs: number;
  idleMinutes: number;
  /** Everything is on the server: IN_SYNC, not syncing, no unsent operation. */
  isEverythingUploaded: boolean;
  /** Browser storage used, or null when the browser cannot tell. */
  usageBytes: number | null;
}

export const decideWebCleanup = (i: WebCleanupInput): WebCleanupAction => {
  if (!i.isWeb || !i.isSyncEnabled || !i.isEverythingUploaded) {
    return 'NONE';
  }
  if (i.idleMs > i.idleMinutes * 60 * 1000) {
    return 'WIPE_ALL';
  }
  if (i.usageBytes !== null && i.usageBytes > WEB_CACHE_SIZE_LIMIT_BYTES) {
    return 'CLEAR_CACHES_ONLY';
  }
  return 'NONE';
};

/** Deletes only Cache Storage entries (rebuildable app files), nothing else. */
export const clearBrowserCachesOnly = async (): Promise<void> => {
  try {
    const keys = (await caches?.keys()) ?? [];
    await Promise.all(keys.map((k) => caches.delete(k)));
  } catch {
    // ignore: nothing is lost if this fails
  }
};

export const getBrowserUsageBytes = async (): Promise<number | null> => {
  try {
    const est = await navigator.storage?.estimate?.();
    return typeof est?.usage === 'number' ? est.usage : null;
  } catch {
    return null;
  }
};
