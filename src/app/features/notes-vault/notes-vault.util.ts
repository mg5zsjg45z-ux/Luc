/**
 * Luc "Notas": everything (title, links, tags) is derived from the note's
 * markdown content, so the persisted Note model and sync wire stay unchanged.
 */

export const NOTE_LINK_HREF_PREFIX = '#nota:';

const WIKI_LINK_RE = /\[\[([^\[\]\n|]+?)(?:\|([^\[\]\n]+?))?\]\]/g;
// #tag preceded by start/space; letters (incl. accents), digits, -, _, /
const TAG_RE = /(^|\s)#([\p{L}\d][\p{L}\d_\-/]*)/gu;
const CODE_RE = /```[\s\S]*?```|`[^`\n]*`/g;

export const normalizeTitle = (title: string): string =>
  title.trim().toLocaleLowerCase('pt-BR');

/** First non-empty line, without leading markdown heading/list markers. */
export const getNoteTitle = (content: string): string => {
  const line = (content || '').split('\n').find((l) => l.trim().length > 0);
  if (!line) return '';
  return line
    .replace(/^\s*#{1,6}\s+/, '')
    .replace(/^\s*[-*+]\s+(\[[ xX]\]\s+)?/, '')
    .trim();
};

const stripCode = (content: string): string => (content || '').replace(CODE_RE, ' ');

/** Titles referenced via [[Title]] or [[Title|label]], normalized and unique. */
export const getNoteLinks = (content: string): string[] => {
  const out = new Set<string>();
  for (const m of stripCode(content).matchAll(WIKI_LINK_RE)) {
    out.add(normalizeTitle(m[1]));
  }
  return [...out];
};

/** Linked titles as written (first spelling wins), unique by normalized title. */
export const getNoteLinkTitles = (content: string): string[] => {
  const out = new Map<string, string>();
  for (const m of stripCode(content).matchAll(WIKI_LINK_RE)) {
    const key = normalizeTitle(m[1]);
    if (!out.has(key)) out.set(key, m[1].trim());
  }
  return [...out.values()];
};

/** #tags in the content (lowercase, unique). Headings ("# x") are not tags. */
export const getNoteTags = (content: string): string[] => {
  const out = new Set<string>();
  for (const m of stripCode(content).matchAll(TAG_RE)) {
    out.add(m[2].toLocaleLowerCase('pt-BR'));
  }
  return [...out];
};

/** Turns [[Title|label]] into markdown links handled by the notes page. */
export const renderWikiLinks = (content: string): string =>
  (content || '').replace(WIKI_LINK_RE, (_all, title: string, label?: string) => {
    const text = (label || title).trim().replace(/[\[\]]/g, '');
    return `[${text}](${NOTE_LINK_HREF_PREFIX}${encodeURIComponent(title.trim())})`;
  });

export const titleFromLinkHref = (href: string): string | null => {
  const i = href.indexOf(NOTE_LINK_HREF_PREFIX);
  if (i === -1) return null;
  try {
    return decodeURIComponent(href.slice(i + NOTE_LINK_HREF_PREFIX.length));
  } catch {
    return null;
  }
};

export interface VaultNoteLike {
  id: string;
  content: string;
}

/** Ids of notes whose content links to `title`. */
export const getBacklinkIds = (
  notes: VaultNoteLike[],
  title: string,
  selfId?: string,
): string[] => {
  const key = normalizeTitle(title);
  if (!key) return [];
  return notes
    .filter((n) => n.id !== selfId && getNoteLinks(n.content).includes(key))
    .map((n) => n.id);
};

/** Case/accent-insensitive search over all words of the query. */
export const matchesQuery = (content: string, query: string): boolean => {
  const fold = (s: string): string =>
    s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const hay = fold(content || '');
  return fold(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
};
