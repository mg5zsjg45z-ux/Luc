/**
 * Luc "Notas": search over many notes without folding every note's text on
 * each keystroke. Folded (lowercase, no accents) text is cached per note and
 * recomputed only for notes whose content changed. Results are ranked:
 * title matches first, then whole-word matches, then the rest.
 */
export const foldForSearch = (s: string): string =>
  (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const isWordChar = (c: string | undefined): boolean => !!c && /[\p{L}\d]/u.test(c);

/** True when `word` appears starting at a word boundary. */
const hasWholeWord = (text: string, word: string): boolean => {
  let at = text.indexOf(word);
  while (at !== -1) {
    if (!isWordChar(text[at - 1])) return true;
    at = text.indexOf(word, at + 1);
  }
  return false;
};

interface Entry {
  content: string;
  title: string;
  body: string;
}

export class NoteSearchIndex {
  private readonly _entries = new Map<string, Entry>();

  /** Brings the index up to date; only changed notes are folded again. */
  update(notes: readonly { id: string; content: string; title: string }[]): void {
    const seen = new Set<string>();
    for (const n of notes) {
      seen.add(n.id);
      const cur = this._entries.get(n.id);
      if (cur && cur.content === n.content) continue;
      this._entries.set(n.id, {
        content: n.content,
        title: foldForSearch(n.title),
        body: foldForSearch(n.content),
      });
    }
    for (const id of this._entries.keys()) if (!seen.has(id)) this._entries.delete(id);
  }

  /** Ids matching every word of `query`, best first (stable for equal scores). */
  search(query: string): string[] {
    const words = foldForSearch(query).split(/\s+/).filter(Boolean);
    if (!words.length) return [...this._entries.keys()];
    const hits: { id: string; score: number; order: number }[] = [];
    let order = 0;
    for (const [id, e] of this._entries) {
      order++;
      if (!words.every((w) => e.body.includes(w))) continue;
      let score = 0;
      for (const w of words) {
        if (e.title.includes(w)) score += 4;
        if (e.title.startsWith(w)) score += 2;
        if (hasWholeWord(e.body, w)) score += 1;
      }
      hits.push({ id, score, order });
    }
    return hits.sort((a, b) => b.score - a.score || a.order - b.order).map((h) => h.id);
  }

  /** A short piece of the note around the first match, for result lists. */
  snippet(id: string, query: string, radius = 40): string {
    const e = this._entries.get(id);
    const word = foldForSearch(query).split(/\s+/).filter(Boolean)[0];
    if (!e || !word) return '';
    const at = e.body.indexOf(word);
    if (at === -1) return '';
    // NFD folding can shift offsets only for decomposed input; the original is
    // composed text in practice, so the index is used on the original directly.
    const from = Math.max(0, at - radius);
    const text = e.content.slice(from, at + word.length + radius).replace(/\s+/g, ' ');
    return `${from > 0 ? '…' : ''}${text.trim()}`;
  }
}
