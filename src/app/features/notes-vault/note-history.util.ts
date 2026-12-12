/**
 * Luc "Notas": local safety net. Older texts of a note ("versions") and deleted
 * notes ("lixeira") are kept on this device only (never synced, never a note),
 * with size limits so storage cannot fill up.
 */
const VERSIONS_KEY = 'luc.notes-versions';
const TRASH_KEY = 'luc.notes-trash';

export const MIN_VERSION_GAP_MS = 2 * 60 * 1000;
export const MAX_VERSIONS_PER_NOTE = 10;
export const MAX_TRASH = 30;
/** Roughly 1.5 MB of text for all versions together. */
export const MAX_VERSION_CHARS = 1_500_000;

export interface NoteVersion {
  content: string;
  at: number;
}

export interface TrashedNote {
  id: string;
  content: string;
  at: number;
}

type VersionStore = Record<string, NoteVersion[]>;

const read = <T>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

const write = (key: string, value: unknown): boolean => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
};

const isVersion = (v: unknown): v is NoteVersion => {
  const x = v as NoteVersion | null;
  return !!x && typeof x.content === 'string' && typeof x.at === 'number';
};

const readVersions = (): VersionStore => {
  const raw = read<unknown>(VERSIONS_KEY, {});
  if (!raw || typeof raw !== 'object') return {};
  return Object.fromEntries(
    Object.entries(raw).map(([id, list]) => [
      id,
      Array.isArray(list) ? list.filter(isVersion) : [],
    ]),
  );
};

/** Newest first. */
export const getVersions = (id: string): NoteVersion[] =>
  [...(readVersions()[id] ?? [])].sort((a, b) => b.at - a.at);

/**
 * Keeps `previous` (the text being replaced) as a version, at most one every
 * two minutes per note (unless `isForced`) and never twice the same text.
 */
export const recordVersion = (
  id: string,
  previous: string,
  now = Date.now(),
  isForced = false,
): void => {
  if (!previous.trim()) return;
  const store = readVersions();
  const list = store[id] ?? [];
  const newest = list.reduce<NoteVersion | null>(
    (a, v) => (!a || v.at > a.at ? v : a),
    null,
  );
  if (newest?.content === previous) return;
  if (newest && !isForced && now - newest.at < MIN_VERSION_GAP_MS) return;
  list.push({ content: previous, at: now });
  list.sort((a, b) => b.at - a.at);
  store[id] = list.slice(0, MAX_VERSIONS_PER_NOTE);
  // Over the size limit the oldest versions of any note go first.
  let total = Object.values(store).reduce(
    (n, l) => n + l.reduce((m, v) => m + v.content.length, 0),
    0,
  );
  while (total > MAX_VERSION_CHARS) {
    let oldest: { id: string; at: number } | null = null;
    for (const [nid, l] of Object.entries(store)) {
      const last = l[l.length - 1];
      if (last && (!oldest || last.at < oldest.at)) oldest = { id: nid, at: last.at };
    }
    if (!oldest) break;
    const dropped = store[oldest.id].pop();
    total -= dropped?.content.length ?? 0;
  }
  write(VERSIONS_KEY, store);
};

export const getTrash = (): TrashedNote[] =>
  read<TrashedNote[]>(TRASH_KEY, [])
    .filter((t) => t && typeof t.content === 'string' && typeof t.id === 'string')
    .sort((a, b) => b.at - a.at);

export const addToTrash = (
  note: { id: string; content: string },
  now = Date.now(),
): void => {
  if (!note.content.trim()) return;
  const next = [
    { id: note.id, content: note.content, at: now },
    ...getTrash().filter((t) => t.id !== note.id),
  ].slice(0, MAX_TRASH);
  write(TRASH_KEY, next);
};

export const removeFromTrash = (id: string): void => {
  write(
    TRASH_KEY,
    getTrash().filter((t) => t.id !== id),
  );
};
