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

// Pastas: an optional first line `pasta: A/B`. It lives in the content so the
// synced Note model stays unchanged.
const FOLDER_LINE_RE = /^pasta:[ \t]*(.*)$/;

const normalizeFolder = (folder: string): string =>
  (folder || '')
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean)
    .join('/');

const splitFirstLine = (content: string): [string, string | null] => {
  const text = content || '';
  const i = text.indexOf('\n');
  if (i === -1) return [text, null];
  // CRLF: the \r belongs to the line break, not to the line.
  const end = i > 0 && text[i - 1] === '\r' ? i - 1 : i;
  return [text.slice(0, end), text.slice(i + 1)];
};

/** Folder path from a leading `pasta:` line, normalized; '' when absent. */
export const getNoteFolder = (content: string): string => {
  const m = splitFirstLine(content)[0].match(FOLDER_LINE_RE);
  return m ? normalizeFolder(m[1]) : '';
};

/** True when `folder` is `path` itself or one of its subfolders; an empty `path` means every folder. */
export const isInFolder = (folder: string, path: string): boolean =>
  !path || folder === path || folder.startsWith(path + '/');

/** Content without the leading `pasta:` line. */
export const getNoteBody = (content: string): string => {
  const [first, rest] = splitFirstLine(content);
  return FOLDER_LINE_RE.test(first) ? (rest ?? '') : content || '';
};

/**
 * Joins a folder and a body. A body whose own first line looks like
 * `pasta: x` must not be read back as a folder, so with no folder it gets an
 * empty `pasta:` line in front (which reads as "no folder" and is stripped
 * again by `getNoteBody`; old clients just show it as a first line).
 */
const composeNote = (folder: string, body: string): string => {
  const path = normalizeFolder(folder);
  if (path) return `pasta: ${path}\n${body}`;
  return FOLDER_LINE_RE.test(splitFirstLine(body)[0]) ? `pasta:\n${body}` : body;
};

/** Adds, replaces or (for an empty folder) removes the `pasta:` line. */
export const setNoteFolder = (content: string, folder: string): string =>
  composeNote(folder, getNoteBody(content));

/** Replaces the body while keeping the note's folder line. The body is taken as is. */
export const withNoteBody = (content: string, body: string): string =>
  composeNote(getNoteFolder(content), body);

/**
 * New path of a note's `folder` when the folder `from` is renamed or moved to
 * `to` (subfolders follow). `to` '' moves it to the top. Other folders are
 * returned unchanged.
 */
export const moveFolderPath = (folder: string, from: string, to: string): string => {
  const source = normalizeFolder(from);
  if (!source || !isInFolder(folder, source)) return folder;
  return normalizeFolder(`${normalizeFolder(to)}/${folder.slice(source.length)}`);
};

/** Folder name made safe for a single path segment. */
export const cleanFolderName = (name: string): string =>
  (name || '').replace(/\//g, ' ').trim().replace(/\s+/g, ' ');

export interface FolderNode {
  name: string;
  path: string;
  children: FolderNode[];
  noteIds: string[];
}

/** Folder tree for the side list; folders and notes sorted pt-BR. */
export const buildFolderTree = (
  notes: { id: string; folder: string; title: string }[],
): FolderNode => {
  const root: FolderNode = { name: '', path: '', children: [], noteIds: [] };
  const titles = new Map<string, string>();
  for (const n of notes) {
    titles.set(n.id, n.title);
    let node = root;
    for (const name of normalizeFolder(n.folder).split('/').filter(Boolean)) {
      let child = node.children.find((c) => c.name === name);
      if (!child) {
        const path = node.path ? `${node.path}/${name}` : name;
        child = { name, path, children: [], noteIds: [] };
        node.children.push(child);
      }
      node = child;
    }
    node.noteIds.push(n.id);
  }
  const sortNode = (node: FolderNode): void => {
    node.children.sort((a, b) =>
      a.name.localeCompare(b.name, 'pt-BR', { numeric: true }),
    );
    node.noteIds.sort((a, b) =>
      (titles.get(a) || '').localeCompare(titles.get(b) || '', 'pt-BR', {
        numeric: true,
      }),
    );
    node.children.forEach(sortNode);
  };
  sortNode(root);
  return root;
};

// Text colour is stored as `<font color="#rrggbb">` (see note-style.util); it
// is formatting, so it must not show up in titles or in tasks named after them.
const FONT_TAG_RE = /<\/?font\b[^>\n]*>/gi;

/** First non-empty line, without colour tags and leading markdown heading/list markers. */
export const getNoteTitle = (content: string): string => {
  const line = getNoteBody(content)
    .split('\n')
    .map((l) => l.replace(FONT_TAG_RE, ''))
    .find((l) => l.trim().length > 0);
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

/** Replaces each [[Title|label]]; code stays exactly as written. */
export const replaceWikiLinks = (
  content: string,
  replace: (all: string, title: string, label?: string) => string,
): string => {
  const render = (text: string): string => text.replace(WIKI_LINK_RE, replace);
  // Code stays exactly as written, the same parts `getNoteLinks` ignores.
  let out = '';
  let last = 0;
  for (const m of (content || '').matchAll(CODE_RE)) {
    out += render(content.slice(last, m.index)) + m[0];
    last = m.index + m[0].length;
  }
  return out + render((content || '').slice(last));
};

/** Turns [[Title|label]] into markdown links handled by the notes page. */
export const renderWikiLinks = (content: string): string =>
  replaceWikiLinks(content, (_all, title, label) => {
    const shown = (label || title).trim().replace(/[\[\]]/g, '');
    return `[${shown}](${NOTE_LINK_HREF_PREFIX}${encodeURIComponent(title.trim())})`;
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

/** Ids of notes whose content links to `title` (by title only; `getResolvedBacklinkIds` in notes-resolver.util uses the shared resolver). */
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

const foldText = (s: string): string =>
  (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/**
 * Note ids for the quick switcher (Ctrl+O). Without a query: most recently
 * modified first. With a query: notes whose title or folder contains every
 * word (accent/case-insensitive); titles starting with the query come first,
 * ties broken by most recent.
 */
export const rankNotes = (
  items: {
    id: string;
    title: string;
    folder: string;
    modified: number;
    isFavorite?: boolean;
  }[],
  query: string,
  limit = 20,
): string[] => {
  const q = foldText(query).trim();
  const words = q.split(/\s+/).filter(Boolean);
  return items
    .map((item) => {
      const title = foldText(item.title);
      const hay = `${title} ${foldText(item.folder)}`;
      return {
        item,
        isMatch: words.every((w) => hay.includes(w)),
        isPrefix: !!q && title.startsWith(q),
      };
    })
    .filter((r) => r.isMatch)
    .sort(
      (a, b) =>
        Number(b.isPrefix) - Number(a.isPrefix) ||
        Number(!!b.item.isFavorite) - Number(!!a.item.isFavorite) ||
        b.item.modified - a.item.modified,
    )
    .slice(0, limit)
    .map((r) => r.item.id);
};

export const DAILY_FOLDER = 'Diário';
export const DAILY_TEMPLATE_TITLE = 'Modelo diário';

/**
 * Content of a new daily note. If the user has a note called "Modelo diário",
 * its body is the template (`{{data}}` becomes the date); otherwise a plain title.
 */
export const dailyNoteContent = (date: string, templateBody: string | null): string => {
  const body = templateBody?.trim()
    ? templateBody.replace(/\{\{\s*data\s*\}\}/gi, date)
    : `# ${date}\n\n`;
  return setNoteFolder(body, DAILY_FOLDER);
};

export const TEMPLATE_FOLDER = 'Modelos';

/** Body of a new note made from a template: `{{data}}` becomes the date, the folder line is dropped. */
export const noteFromTemplate = (templateContent: string, date: string): string =>
  getNoteBody(templateContent).replace(/\{\{\s*data\s*\}\}/gi, date);

/** Starter templates for studying (created only when the user has none). */
export const STARTER_TEMPLATES: readonly string[] = [
  '# Aula {{data}}\n\n## Resumo\n\n## Dúvidas\n- [ ] \n\n## Cartões\nPergunta :: Resposta\n',
  '# Erro {{data}}\n\n**Questão:**\n\n**O que errei:**\n\n**Resposta certa e por quê:**\n\n**Como não errar de novo:**\n- [ ] Refazer a questão\n',
];
