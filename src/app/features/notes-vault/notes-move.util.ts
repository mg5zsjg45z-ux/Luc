import { isBoardNote, parseBoardResult, serializeBoard } from './notes-board.util';
import { NoteRefIndex, resolveUniqueNoteId } from './notes-resolver.util';
import { normalizeTitle, replaceWikiLinks } from './notes-vault.util';

/**
 * Luc "Notas": when notes change folder, references written as a path
 * (`[[Pasta/Título]]` links and the cards of a board) follow them. References
 * by title or id already survive a move and stay exactly as written.
 *
 * `index` describes the notes BEFORE the move; `newFolderById` holds the notes
 * that moved.
 */
export const rewriteMovedNoteRefs = (
  content: string,
  index: NoteRefIndex,
  newFolderById: ReadonlyMap<string, string>,
): string => {
  const movedRef = (ref: string): string | null => {
    const raw = ref.trim();
    const path = raw.replace(/\.md$/i, '');
    const id = resolveUniqueNoteId(index, raw);
    const note = id && id !== raw ? index.byId.get(id) : undefined;
    const folder = id ? newFolderById.get(id) : undefined;
    if (!note?.folder || folder === undefined) return null;
    if (normalizeTitle(path) !== normalizeTitle(`${note.folder}/${note.title}`)) {
      return null;
    }
    const moved = folder ? `${folder}/${note.title}` : note.title;
    return raw === path ? moved : `${moved}.md`;
  };

  const out = replaceWikiLinks(content, (all, title, label) => {
    const next = movedRef(title);
    return next === null ? all : `[[${next}${label ? `|${label}` : ''}]]`;
  });
  if (!isBoardNote(out)) return out;
  const { board, status } = parseBoardResult(out);
  if (status !== 'ok') return out;
  let hasChanged = false;
  const nodes = board.nodes.map((n) => {
    const file = n.type === 'file' && n.file ? movedRef(n.file) : null;
    if (file === null) return n;
    hasChanged = true;
    return { ...n, file };
  });
  return hasChanged ? serializeBoard(out, { ...board, nodes }) : out;
};
