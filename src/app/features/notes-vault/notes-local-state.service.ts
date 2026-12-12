import { Injectable, signal } from '@angular/core';

const FAVORITES_KEY = 'caderno.favorites';
const TABS_KEY = 'caderno.tabs';
export const MAX_TABS = 12;

const readIds = (key: string): string[] => {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
};

const writeIds = (key: string, ids: readonly string[]): void => {
  try {
    localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    // Keep the state for this session when storage is unavailable.
  }
};

/**
 * Per-device state of the Caderno that is not part of the synced notes:
 * favourite notes and open tabs. Kept out of the page component so it can be
 * tested alone.
 */
@Injectable({ providedIn: 'root' })
export class NotesLocalStateService {
  readonly favorites = signal<Set<string>>(new Set(readIds(FAVORITES_KEY)));
  readonly tabIds = signal<string[]>(readIds(TABS_KEY));

  toggleFavorite(id: string): void {
    const next = new Set(this.favorites());
    if (!next.delete(id)) next.add(id);
    this.favorites.set(next);
    writeIds(FAVORITES_KEY, [...next]);
  }

  /** Adds a tab for a note; over the limit the oldest tab goes, never the new one. */
  addTab(id: string): void {
    const tabs = this.tabIds();
    if (tabs.includes(id)) return;
    const next = [...tabs, id];
    while (next.length > MAX_TABS) next.shift();
    this.tabIds.set(next);
    writeIds(TABS_KEY, next);
  }

  removeTab(id: string): string[] {
    const next = this.tabIds().filter((t) => t !== id);
    this.tabIds.set(next);
    writeIds(TABS_KEY, next);
    return next;
  }
}
