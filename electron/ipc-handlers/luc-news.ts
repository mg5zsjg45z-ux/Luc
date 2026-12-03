import { ipcMain, net } from 'electron';
import { IPC } from '../shared-with-frontend/ipc-events.const';
import {
  LUC_NEWS_FEEDS,
  LucNewsItem,
  LucNewsKind,
  mergeNews,
  parseFeed,
} from '../luc-news';

// eslint-disable-next-line @typescript-eslint/naming-convention
const HEADERS = { 'user-agent': 'Mozilla/5.0 Luc', accept: 'application/rss+xml, */*' };
const CACHE_MS = 15 * 60 * 1000;
const cache = new Map<string, { at: number; items: LucNewsItem[] }>();

const fetchFeed = async (source: string, url: string): Promise<LucNewsItem[]> => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await net.fetch(url, {
      signal: ctrl.signal,
      headers: HEADERS,
    });
    if (!res.ok) return [];
    const text = await res.text();
    return parseFeed(text.slice(0, 3_000_000), source);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
};

export const initLucNewsIpc = (): void => {
  ipcMain.handle(
    IPC.LUC_FETCH_NEWS,
    async (_ev, kind: unknown): Promise<LucNewsItem[]> => {
      if (kind !== 'politica' && kind !== 'medicina') return [];
      const k: LucNewsKind = kind;
      const hit = cache.get(k);
      if (hit && Date.now() - hit.at < CACHE_MS) return hit.items;
      const lists = await Promise.all(
        LUC_NEWS_FEEDS[k].map((f) => fetchFeed(f.source, f.url)),
      );
      const items = mergeNews(lists, 8);
      // Sem internet: devolve o último resultado em vez de esvaziar o painel.
      if (!items.length) return hit?.items ?? [];
      cache.set(k, { at: Date.now(), items });
      return items;
    },
  );
};
