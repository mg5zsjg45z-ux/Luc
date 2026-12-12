/**
 * Luc "Notas": local drafts. While someone types, the text is also written to
 * this device's localStorage (never synced, never a real note) so a crash, a
 * closed tab or a failed save cannot lose it. A draft remembers the `base`
 * (the note text it started from) so a later change from another device can be
 * told apart from the user's own typing.
 */

const DRAFTS_KEY = 'luc.notes-drafts';

export interface NoteDraft {
  /** The text the user wrote. */
  content: string;
  /** The saved note text this draft started from. */
  base: string;
  /** When it was last edited (ms since epoch). */
  at: number;
}

export type DraftStore = Record<string, NoteDraft>;

const isDraft = (v: unknown): v is NoteDraft => {
  const d = v as NoteDraft | null;
  return (
    !!d &&
    typeof d.content === 'string' &&
    typeof d.base === 'string' &&
    typeof d.at === 'number'
  );
};

export const readDrafts = (): DraftStore => {
  try {
    const raw = localStorage.getItem(DRAFTS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : {};
    if (!parsed || typeof parsed !== 'object') return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, v]) => isDraft(v)));
  } catch {
    return {};
  }
};

const writeAll = (drafts: DraftStore): boolean => {
  try {
    if (Object.keys(drafts).length) {
      localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
    } else {
      localStorage.removeItem(DRAFTS_KEY);
    }
    return true;
  } catch {
    return false;
  }
};

/** Stores a draft; false when the device refused it (full or blocked storage). */
export const saveDraft = (id: string, draft: NoteDraft): boolean =>
  writeAll({ ...readDrafts(), [id]: draft });

export const clearDraft = (id: string): void => {
  const drafts = readDrafts();
  if (!(id in drafts)) return;
  delete drafts[id];
  writeAll(drafts);
};

export type DraftVerdict =
  /** The note already holds this text: nothing to recover. */
  | 'obsolete'
  /** The note is still as the draft started: the draft can be put back. */
  | 'restore'
  /** The note changed meanwhile and differs from the draft: ask the user. */
  | 'conflict';

export const judgeDraft = (draft: NoteDraft, noteContent: string): DraftVerdict => {
  if (draft.content === noteContent) return 'obsolete';
  return noteContent === draft.base ? 'restore' : 'conflict';
};

/**
 * Text for a safety copy of a note: same body, with the first line marked so
 * the copy does not share its title with the original.
 */
export const asCopyContent = (content: string, suffix: string): string => {
  const lines = content.split('\n');
  let i = 0;
  // Skip the `pasta:` line: the copy stays in the same folder.
  if (/^pasta:/.test(lines[0] || '')) i = 1;
  while (i < lines.length && !lines[i].trim()) i++;
  if (i >= lines.length) return `${content}${suffix.trim()}`;
  lines[i] = `${lines[i].replace(/\s+$/, '')}${suffix}`;
  return lines.join('\n');
};
