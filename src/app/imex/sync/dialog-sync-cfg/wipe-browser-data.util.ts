/**
 * Luc (web version): erases everything this browser stored for the app
 * (IndexedDB, local/session storage, caches, service workers) and reloads.
 * Only call after a successful sync.
 */
export const wipeBrowserDataAndReload = async (): Promise<void> => {
  try {
    localStorage.clear();
    sessionStorage.clear();
  } catch {
    // storage may be blocked; continue with the rest
  }
  try {
    const dbs = (await indexedDB.databases?.()) ?? [];
    await Promise.all(
      dbs
        .filter((db): db is IDBDatabaseInfo & { name: string } => !!db.name)
        .map(
          (db) =>
            new Promise<void>((resolve) => {
              const req = indexedDB.deleteDatabase(db.name);
              req.onsuccess = req.onerror = req.onblocked = (): void => resolve();
            }),
        ),
    );
  } catch {
    // ignore
  }
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations()) ?? [];
    await Promise.all(regs.map((r) => r.unregister()));
    const keys = (await caches?.keys()) ?? [];
    await Promise.all(keys.map((k) => caches.delete(k)));
  } catch {
    // ignore
  }
  location.reload();
};
