import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  HostListener,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Store } from '@ngrx/store';
import { MarkdownComponent } from 'ngx-markdown';
import { nanoid } from 'nanoid';
import { LiveMarkdownEditorComponent } from '../../ui/inline-markdown/live-markdown/live-markdown-editor.component';
import { T } from '../../t.const';
import { MatDialog } from '@angular/material/dialog';
import { DialogConfirmComponent } from '../../ui/dialog-confirm/dialog-confirm.component';
import { WindowFullscreenService } from '../../ui/fullscreen/window-fullscreen.service';
import { NoteService } from '../note/note.service';
import { Note } from '../note/note.model';
import { selectAllProjects } from '../project/store/project.selectors';
import { NotesGraphComponent } from './notes-graph.component';
import { BoardNoteRef, NotesBoardComponent } from './notes-board.component';
import { isBoardNote, newBoardContent } from './notes-board.util';
import { colorAt } from './note-style.util';
import { noteColorExtension } from './note-color.extension';
import { NoteStyleBarComponent } from './note-style-bar.component';
import {
  NoteStyle,
  noteStyleVars,
  readNoteStyle,
  writeNoteStyle,
} from './note-style.util';
import { NoteSwitcherComponent, SwitcherItem } from './note-switcher.component';
import {
  buildFormatKeymap,
  NoteFormatToolbarComponent,
} from './note-format-toolbar.component';
import {
  buildFolderTree,
  cleanFolderName,
  FolderNode,
  getNoteBody,
  getNoteFolder,
  getNoteLinkTitles,
  getNoteTags,
  getNoteTitle,
  isInFolder,
  matchesQuery,
  moveFolderPath,
  renderWikiLinks,
  setNoteFolder,
  titleFromLinkHref,
  withNoteBody,
} from './notes-vault.util';
import {
  buildNoteRefIndex,
  getResolvedBacklinkIds,
  resolveNoteRef,
} from './notes-resolver.util';

interface VaultItem {
  note: Note;
  title: string;
  folder: string;
  tags: string[];
  projectTitle: string | null;
}

export const SAVE_DELAY_MS = 600;
// Folders the user opened; everything else (new folders too) starts closed.
const EXPANDED_KEY = 'caderno.expanded';

const readExpanded = (): Set<string> => {
  try {
    const paths: unknown = JSON.parse(localStorage.getItem(EXPANDED_KEY) ?? '[]');
    return new Set(
      Array.isArray(paths) ? paths.filter((path) => typeof path === 'string') : [],
    );
  } catch {
    return new Set();
  }
};

/** Body class that hides the app chrome while the Caderno is in tela cheia. */
export const BODY_FULL_CLASS = 'isCadernoFull';

@Component({
  selector: 'notes-vault-page',
  templateUrl: './notes-vault-page.component.html',
  styleUrl: './notes-vault-page.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    NgTemplateOutlet,
    LiveMarkdownEditorComponent,
    MatIconModule,
    MatButtonModule,
    MatTooltipModule,
    TranslateModule,
    MarkdownComponent,
    NotesGraphComponent,
    NotesBoardComponent,
    NoteSwitcherComponent,
    NoteFormatToolbarComponent,
    NoteStyleBarComponent,
  ],
})
export class NotesVaultPageComponent {
  private _noteService = inject(NoteService);
  private _store = inject(Store);
  private _matDialog = inject(MatDialog);
  private _translate = inject(TranslateService);
  private _windowFullscreen = inject(WindowFullscreenService);
  private _enteredFullscreen = false;
  /** True when the browser's real fullscreen is active for this Caderno. */
  private _usesWindowFullscreen = false;

  readonly T = T;

  private _notes = toSignal(this._noteService.notes$, { initialValue: [] as Note[] });
  private _projects = toSignal(this._store.select(selectAllProjects), {
    initialValue: [],
  });

  query = signal('');
  activeTag = signal<string | null>(null);
  selectedId = signal<string | null>(null);
  isEditing = signal(false);
  private readonly _editor = viewChild<LiveMarkdownEditorComponent>('editor');
  /** Ctrl+B, Ctrl+I… like the note dialog. */
  /** The editor only exists while editing; the style bar acts on it. */
  readonly editorTarget = computed(() => (this.isEditing() ? this._editor() : null));
  readonly colorExtensions = [noteColorExtension];
  private readonly _caret = signal(0);
  /** Colour of the text under the caret, shown on the style bar. */
  readonly caretColor = computed(() => colorAt(this.body(), this._caret()));

  onCaretMoved(pos: number): void {
    this._caret.set(pos);
  }
  readonly formatKeymap = buildFormatKeymap(() => this._editor());
  /** Font, size, spacing, alignment and colour of the note text (per device). */
  readonly style = signal<NoteStyle>(readNoteStyle());
  readonly styleVars = computed(() => noteStyleVars(this.style()));
  isGraph = signal(false);
  /** Folder the graph is limited to (subfolders included); '' shows every note. */
  graphFolder = signal('');
  /** Local draft so typing is not overwritten by the store round-trip. */
  draft = signal('');
  readonly expanded = signal<Set<string>>(readExpanded());
  private _creationFolder = signal('');
  /** Inline name field: a new folder (path = where) or renaming `path`. */
  readonly folderEdit = signal<{ mode: 'new' | 'rename'; path: string } | null>(null);
  readonly isSwitcherOpen = signal(false);
  /** Set when a link matches several notes: the switcher then lists only these. */
  readonly switcherCandidates = signal<string[] | null>(null);
  /** Tela cheia: the Caderno covers the whole window and the note list is hidden. */
  readonly isFull = signal(false);

  private _saveTimer: ReturnType<typeof setTimeout> | null = null;

  items = computed<VaultItem[]>(() => {
    const projectTitles = new Map(this._projects().map((p) => [p.id, p.title]));
    return [...this._notes()]
      .sort((a, b) => (b.modified || 0) - (a.modified || 0))
      .map((note) => ({
        note,
        title: getNoteTitle(note.content),
        folder: getNoteFolder(note.content),
        tags: getNoteTags(getNoteBody(note.content)),
        projectTitle: note.projectId ? projectTitles.get(note.projectId) || null : null,
      }));
  });

  readonly itemById = computed(
    () => new Map(this.items().map((item) => [item.note.id, item])),
  );
  readonly folderTree = computed<FolderNode>(() =>
    buildFolderTree(
      this.items().map(({ note, title, folder }) => ({ id: note.id, title, folder })),
    ),
  );
  readonly folderPaths = computed(() => {
    const paths: string[] = [];
    const visit = (node: FolderNode): void => {
      for (const child of node.children) {
        paths.push(child.path);
        visit(child);
      }
    };
    visit(this.folderTree());
    return paths;
  });
  readonly switcherItems = computed<SwitcherItem[]>(() => {
    const only = this.switcherCandidates();
    return this.items()
      .filter(({ note }) => !only || only.includes(note.id))
      .map(({ note, title, folder }) => ({
        id: note.id,
        title,
        folder,
        modified: note.modified || 0,
      }));
  });
  readonly draftFolder = computed(() => getNoteFolder(this.draft()));
  readonly body = computed(() => getNoteBody(this.draft()));

  allTags = computed(() => {
    const s = new Set<string>();
    this.items().forEach((i) => i.tags.forEach((t) => s.add(t)));
    return [...s].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  });

  filtered = computed(() => {
    const q = this.query().trim();
    const tag = this.activeTag();
    return this.items().filter(
      (i) => (!tag || i.tags.includes(tag)) && (!q || matchesQuery(i.note.content, q)),
    );
  });

  /** Boards are drawn on their own, not as dots of the graph. */
  graphNotes = computed(() =>
    this.filtered()
      .filter(
        (i) => !isBoardNote(i.note.content) && isInFolder(i.folder, this.graphFolder()),
      )
      .map((i) => i.note),
  );

  /** Notes a board can show as cards. */
  readonly boardNotes = computed<BoardNoteRef[]>(() =>
    this.items()
      .filter((i) => i.title && !isBoardNote(i.note.content))
      .map((i) => ({ id: i.note.id, title: i.title, folder: i.folder })),
  );

  /** A note, board or graph is open (on a phone it replaces the note list). */
  readonly hasOpen = computed(() => this.isGraph() || !!this.selected());

  readonly isBoard = computed(() => !!this.selected() && isBoardNote(this.draft()));

  selected = computed<VaultItem | null>(
    () => this.items().find((i) => i.note.id === this.selectedId()) || null,
  );

  rendered = computed(() => renderWikiLinks(this.body()));

  backlinks = computed<VaultItem[]>(() => {
    const sel = this.selected();
    if (!sel || !sel.title) return [];
    const ids = new Set(
      getResolvedBacklinkIds(
        this.items().map((i) => i.note),
        this._refIndex(),
        sel.note.id,
      ),
    );
    return this.items().filter((i) => ids.has(i.note.id));
  });

  /** Linked titles that don't exist yet (shown so they can be created). */
  missingLinks = computed<string[]>(() =>
    getNoteLinkTitles(this.body()).filter(
      (l) => resolveNoteRef(this._refIndex(), l).kind === 'missing',
    ),
  );

  private readonly _refIndex = computed(() =>
    buildNoteRefIndex(
      this.items().map((i) => ({ id: i.note.id, title: i.title, folder: i.folder })),
    ),
  );

  constructor() {
    // Focus the inline folder name field when it appears (the `autofocus`
    // attribute is ignored for fields added later, notably on iPhone).
    effect(() => {
      if (!this.folderEdit()) return;
      setTimeout(() =>
        document.querySelector<HTMLInputElement>('.folder-name')?.select(),
      );
    });
    inject(DestroyRef).onDestroy(() => {
      this._flush();
      if (this._enteredFullscreen) void this._windowFullscreen.exit();
      document.body.classList.remove(BODY_FULL_CLASS);
    });
    // Hides the side menu and header (styles.scss) while the Caderno is full.
    effect(() => {
      document.body.classList.toggle(BODY_FULL_CLASS, this.isFull());
    });
    // Esc (handled by the browser) leaves the window fullscreen: follow it.
    effect(() => {
      // Read the signals first: an early `false` on a plain field would leave
      // this effect with no dependencies, so it would never run again.
      const windowFull = this._windowFullscreen.isFullscreen();
      const full = this.isFull();
      if (this._usesWindowFullscreen && !windowFull && full) {
        this._usesWindowFullscreen = false;
        this._enteredFullscreen = false;
        this.isFull.set(false);
      }
    });
  }

  async toggleFull(): Promise<void> {
    if (this.isFull()) {
      this.isFull.set(false);
      this._usesWindowFullscreen = false;
      // Leave a fullscreen the user had already turned on (F11) alone.
      if (this._enteredFullscreen) {
        this._enteredFullscreen = false;
        await this._windowFullscreen.exit();
      }
      return;
    }
    // The whole window goes fullscreen (not only this element), so menus,
    // tooltips and dialogs, which render in the CDK overlay on <body>, stay
    // visible. The page then covers the app chrome via `.page.is-full`.
    const wasFullscreen = this._windowFullscreen.isFullscreen();
    await this._windowFullscreen.enter();
    // iPhone Safari has no Fullscreen API for ordinary elements: fall back to
    // the CSS-only full mode (the page covers the app chrome, the button exits).
    this._usesWindowFullscreen = this._windowFullscreen.isFullscreen();
    this._enteredFullscreen = this._usesWindowFullscreen && !wasFullscreen;
    this.isFull.set(true);
  }

  /** Ctrl+O (Cmd+O on Mac) opens the quick switcher while the Caderno is open. */
  @HostListener('document:keydown', ['$event'])
  onDocumentKeydown(ev: KeyboardEvent): void {
    if (ev.key === 'F11') {
      ev.preventDefault();
      void this.toggleFull();
      return;
    }
    if (
      (ev.ctrlKey || ev.metaKey) &&
      !ev.altKey &&
      !ev.shiftKey &&
      ev.key.toLowerCase() === 'o'
    ) {
      ev.preventDefault();
      this.openSwitcher();
    }
  }

  /** Phone: back from the open note to the list of notes. */
  backToList(): void {
    this._flush();
    this.isGraph.set(false);
    this.selectedId.set(null);
    this.draft.set('');
  }

  openSwitcher(): void {
    this.switcherCandidates.set(null);
    this.isSwitcherOpen.set(true);
  }

  closeSwitcher(): void {
    this.isSwitcherOpen.set(false);
  }

  onSwitcherPick(id: string): void {
    this.isSwitcherOpen.set(false);
    this.select(id);
  }

  toggleGraph(): void {
    this._flush();
    if (!this.isGraph()) this.graphFolder.set('');
    this.isGraph.update((v) => !v);
  }

  openFolderGraph(path: string): void {
    this._flush();
    this.graphFolder.set(path);
    this.isGraph.set(true);
  }

  openFromGraph(id: string): void {
    this.isGraph.set(false);
    this.select(id);
  }

  select(id: string): void {
    this._flush();
    this.isGraph.set(false);
    const item = this.itemById().get(id);
    this._creationFolder.set(item?.folder ?? '');
    this.selectedId.set(id);
    this.draft.set(item?.note.content || '');
    // Caderno: notes open ready to write, like the note dialog.
    this.isEditing.set(true);
  }

  newNote(title = ''): void {
    this._flush();
    this.isGraph.set(false);
    const id = nanoid();
    const content = setNoteFolder(title ? `# ${title}\n\n` : '', this._creationFolder());
    this._noteService.add({ id, content, projectId: null, isPinnedToToday: false }, true);
    this.selectedId.set(id);
    this.draft.set(content);
    this.isEditing.set(true);
  }

  newBoard(): void {
    this._flush();
    this.isGraph.set(false);
    const id = nanoid();
    const content = newBoardContent(
      this._translate.instant(T.NOTES_VAULT.BOARD_UNTITLED),
    );
    this._noteService.add({ id, content, projectId: null, isPinnedToToday: false }, true);
    this.selectedId.set(id);
    this.draft.set(content);
  }

  onBoardChange(content: string): void {
    this._scheduleSave(content);
  }

  toggleFolder(path: string): void {
    const expanded = new Set(this.expanded());
    if (expanded.add(path).size > this.expanded().size) {
      this._creationFolder.set(path);
    } else {
      expanded.delete(path);
      const creationFolder = this._creationFolder();
      if (creationFolder === path || creationFolder.startsWith(`${path}/`)) {
        this._creationFolder.set(path.split('/').slice(0, -1).join('/'));
      }
    }
    this.expanded.set(expanded);
    try {
      localStorage.setItem(EXPANDED_KEY, JSON.stringify([...expanded]));
    } catch {
      // Keep the folder state for this session when storage is unavailable.
    }
  }

  startNewFolder(): void {
    this.folderEdit.set({ mode: 'new', path: '' });
  }

  startRenameFolder(path: string): void {
    this.folderEdit.set({ mode: 'rename', path });
  }

  cancelFolderEdit(): void {
    this.folderEdit.set(null);
  }

  /** Creates the folder (with its first note, so it syncs) or renames it. */
  commitFolderEdit(value: string): void {
    const edit = this.folderEdit();
    if (!edit) return;
    this.folderEdit.set(null);
    if (edit.mode === 'new') {
      const path = value.split('/').map(cleanFolderName).filter(Boolean).join('/');
      if (!path) return;
      this._creationFolder.set(path);
      this._expandAll(path);
      this.newNote();
      return;
    }
    const name = cleanFolderName(value);
    if (!name) return;
    const parent = edit.path.split('/').slice(0, -1).join('/');
    const target = parent ? `${parent}/${name}` : name;
    if (target === edit.path) return;
    this._moveFolder(edit.path, target);
    this._expandAll(target);
  }

  /** Deleting a folder never deletes notes: they move up to the parent folder. */
  deleteFolder(path: string): void {
    const parent = path.split('/').slice(0, -1).join('/');
    this._moveFolder(path, parent);
    const expanded = new Set(this.expanded());
    for (const p of expanded)
      if (p === path || p.startsWith(`${path}/`)) expanded.delete(p);
    this._saveExpanded(expanded);
  }

  private _moveFolder(from: string, to: string): void {
    this._flush();
    for (const item of this.items()) {
      if (!isInFolder(item.folder, from)) continue;
      const content = setNoteFolder(
        item.note.content,
        moveFolderPath(item.folder, from, to),
      );
      this._noteService.update(item.note.id, { content, modified: Date.now() });
      if (item.note.id === this.selectedId()) this.draft.set(content);
    }
    if (isInFolder(this.graphFolder(), from)) {
      this.graphFolder.set(moveFolderPath(this.graphFolder(), from, to));
    }
    if (isInFolder(this._creationFolder(), from)) {
      this._creationFolder.set(moveFolderPath(this._creationFolder(), from, to));
    }
  }

  private _expandAll(path: string): void {
    const expanded = new Set(this.expanded());
    const parts = path.split('/');
    for (let i = 1; i <= parts.length; i++) expanded.add(parts.slice(0, i).join('/'));
    this._saveExpanded(expanded);
  }

  private _saveExpanded(expanded: Set<string>): void {
    this.expanded.set(expanded);
    try {
      localStorage.setItem(EXPANDED_KEY, JSON.stringify([...expanded]));
    } catch {
      // Keep the folder state for this session when storage is unavailable.
    }
  }

  setFolder(folder: string): void {
    if (getNoteFolder(setNoteFolder('', folder)) === this.draftFolder()) return;
    this._scheduleSave(setNoteFolder(this.draft(), folder));
    this._creationFolder.set(this.draftFolder());
  }

  onBodyChange(body: string): void {
    if (body === this.body()) return;
    this._scheduleSave(withNoteBody(this.draft(), body));
  }

  private _scheduleSave(value: string): void {
    this.draft.set(value);
    if (this._saveTimer) clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this._flush(), SAVE_DELAY_MS);
  }

  onStyleChange(style: NoteStyle): void {
    this.style.set(style);
    writeNoteStyle(style);
  }

  toggleEdit(): void {
    this._flush();
    this.isEditing.update((v) => !v);
  }

  toggleTag(tag: string): void {
    this.activeTag.update((t) => (t === tag ? null : tag));
  }

  remove(): void {
    const sel = this.selected();
    if (!sel) return;
    this._matDialog
      .open(DialogConfirmComponent, {
        restoreFocus: true,
        data: { message: T.NOTES_VAULT.CONFIRM_DELETE, okTxt: T.G.DELETE },
      })
      .afterClosed()
      .subscribe((ok: boolean) => {
        if (!ok) return;
        if (this._saveTimer) clearTimeout(this._saveTimer);
        this._saveTimer = null;
        this._noteService.remove(sel.note);
        this.selectedId.set(null);
        this.draft.set('');
      });
  }

  openByTitle(title: string): void {
    const r = resolveNoteRef(this._refIndex(), title);
    if (r.kind === 'found') {
      this.select(r.id);
    } else if (r.kind === 'ambiguous') {
      // Several notes share this name: let the user choose, never pick one.
      this.switcherCandidates.set(r.ids);
      this.isSwitcherOpen.set(true);
    } else {
      this.newNote(title.trim());
    }
  }

  onPreviewClick(ev: MouseEvent): void {
    const a = (ev.target as HTMLElement | null)?.closest('a');
    const href = a?.getAttribute('href');
    if (!href) return;
    const title = titleFromLinkHref(href);
    if (title === null) return;
    ev.preventDefault();
    ev.stopPropagation();
    this.openByTitle(title);
  }

  private _flush(): void {
    if (!this._saveTimer) return;
    clearTimeout(this._saveTimer);
    this._saveTimer = null;
    const sel = this.selected();
    if (!sel) return;
    const content = this.draft();
    if (content !== sel.note.content) {
      this._noteService.update(sel.note.id, { content, modified: Date.now() });
    }
  }
}
