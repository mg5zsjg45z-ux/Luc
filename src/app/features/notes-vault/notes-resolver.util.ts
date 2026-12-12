/**
 * Luc "Notas": one place that decides which note a link or board card points
 * at, so the preview, backlinks, graph and boards always agree and an
 * ambiguous reference is never resolved by picking one note at random.
 *
 * A reference can be a note id, a path (`Pasta/Título` or `Pasta/Título.md`)
 * or a plain title (the legacy `[[Título]]` form).
 */
import { getNoteLinks, normalizeTitle, VaultNoteLike } from './notes-vault.util';

export interface ResolvableNote {
  id: string;
  title: string;
  folder: string;
}

export type NoteRefResolution =
  | { kind: 'found'; id: string }
  /** Several notes match; the caller must ask the user. */
  | { kind: 'ambiguous'; ids: string[] }
  | { kind: 'missing' };

const stripMd = (ref: string): string => ref.replace(/\.md$/i, '');

const pathKey = (note: ResolvableNote): string =>
  normalizeTitle(note.folder ? `${note.folder}/${note.title}` : note.title);

/** Index so many references can be resolved without scanning every note. */
export interface NoteRefIndex {
  byId: Map<string, ResolvableNote>;
  byTitle: Map<string, string[]>;
  byPath: Map<string, string[]>;
}

const push = (map: Map<string, string[]>, key: string, id: string): void => {
  const list = map.get(key);
  if (list) list.push(id);
  else map.set(key, [id]);
};

export const buildNoteRefIndex = (notes: readonly ResolvableNote[]): NoteRefIndex => {
  const index: NoteRefIndex = {
    byId: new Map(),
    byTitle: new Map(),
    byPath: new Map(),
  };
  for (const n of notes) {
    index.byId.set(n.id, n);
    const title = normalizeTitle(n.title);
    if (!title) continue;
    push(index.byTitle, title, n.id);
    push(index.byPath, pathKey(n), n.id);
  }
  return index;
};

export const resolveNoteRef = (index: NoteRefIndex, ref: string): NoteRefResolution => {
  const raw = (ref || '').trim();
  if (!raw) return { kind: 'missing' };
  // Ids win: they are exact and survive renames and moves.
  if (index.byId.has(raw)) return { kind: 'found', id: raw };
  const key = normalizeTitle(stripMd(raw));
  const ids = new Set<string>();
  // A path names exactly one note unless two notes share folder and title.
  const byPath = index.byPath.get(key);
  if (byPath) {
    byPath.forEach((id) => ids.add(id));
  } else {
    (index.byTitle.get(key) || []).forEach((id) => ids.add(id));
  }
  if (ids.size === 0) return { kind: 'missing' };
  if (ids.size === 1) return { kind: 'found', id: [...ids][0] };
  return { kind: 'ambiguous', ids: [...ids] };
};

/** The single note a reference points at, or null when missing or ambiguous. */
export const resolveUniqueNoteId = (index: NoteRefIndex, ref: string): string | null => {
  const r = resolveNoteRef(index, ref);
  return r.kind === 'found' ? r.id : null;
};

/**
 * Ids of notes that link to `target`, using the shared resolver: a link counts
 * only when it resolves to that exact note, so a title shared by several notes
 * is a backlink of none of them.
 */
export const getResolvedBacklinkIds = (
  notes: VaultNoteLike[],
  index: NoteRefIndex,
  targetId: string,
): string[] =>
  notes
    .filter(
      (n) =>
        n.id !== targetId &&
        getNoteLinks(n.content).some(
          (ref) => resolveUniqueNoteId(index, ref) === targetId,
        ),
    )
    .map((n) => n.id);
