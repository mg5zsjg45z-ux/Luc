import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  HostListener,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Store } from '@ngrx/store';
import { MarkdownComponent } from 'ngx-markdown';
import { nanoid } from 'nanoid';
import { LiveMarkdownEditorComponent } from '../../ui/inline-markdown/live-markdown/live-markdown-editor.component';
import { T } from '../../t.const';
import { MatDialog } from '@angular/material/dialog';
import { DialogConfirmComponent } from '../../ui/dialog-confirm/dialog-confirm.component';
import { WindowFullscreenService } from '../../ui/fullscreen/window-fullscreen.service';
import { NoteService } from '../note/note.service';
import { DateService } from '../../core/date/date.service';
import { SnackService } from '../../core/snack/snack.service';
import { ClipboardImageService } from '../../core/clipboard-image/clipboard-image.service';
import { clipboardHasText } from '../../util/clipboard-has-text';
import { Note } from '../note/note.model';
import { selectAllProjects } from '../project/store/project.selectors';
import { NotesGraphComponent } from './notes-graph.component';
import { BoardNoteRef, NotesBoardComponent } from './notes-board.component';
import { isBoardNote, newBoardContent } from './notes-board.util';
import { colorAt } from './note-style.util';
import { noteColorExtension } from './note-color.extension';
import { bundleNotes, newContents, parseBundle } from './notes-bundle.util';
import { download } from '../../util/download';
import { findConvertibleItems, markConverted } from './notes-tasks.util';
import { rewriteMovedNoteRefs } from './notes-move.util';
import { TaskService } from '../tasks/task.service';
import { hasReviewMarker, reviewDays, withReviewMarker } from './notes-review.util';
import { buildFolderColors } from './notes-graph.util';
import { Flashcard, parseFlashcards, shuffleCards } from './notes-flashcards.util';
import { NotesLocalStateService } from './notes-local-state.service';
import {
  addToTrash,
  getTrash,
  getVersions,
  NoteVersion,
  recordVersion,
  removeFromTrash,
  TrashedNote,
} from './note-history.util';
import { parseCallout } from './notes-callout.util';
import { NoteSearchIndex } from './notes-search.util';
import { NoteStyleBarComponent } from './note-style-bar.component';
import {
  asCopyContent,
  clearDraft,
  judgeDraft,
  readDrafts,
  saveDraft,
} from './note-draft.util';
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
  DAILY_FOLDER,
  DAILY_TEMPLATE_TITLE,
  dailyNoteContent,
  noteFromTemplate,
  STARTER_TEMPLATES,
  TEMPLATE_FOLDER,
  cleanFolderName,
  FolderNode,
  getNoteBody,
  getNoteFolder,
  getNoteLinkTitles,
  getNoteTags,
  getNoteTitle,
  isInFolder,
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
    DatePipe,
    LiveMarkdownEditorComponent,
    MatIconModule,
    MatButtonModule,
    MatTooltipModule,
    TranslatePipe,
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
  private _snack = inject(SnackService);
  private readonly _images = inject(ClipboardImageService);
  private _destroyed = false;
  readonly imageSaving = signal(false);
  readonly resolveImageSrc = async (src: string): Promise<string> =>
    (await this._images.resolveClipboardImageUrl(src)) ?? src;
  private _host = inject(ElementRef);
  private _dateService = inject(DateService);
  private _taskService = inject(TaskService);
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
  private readonly _local = inject(NotesLocalStateService);
  readonly favorites = this._local.favorites;
  readonly tabIds = this._local.tabIds;
  /** Open notes that still exist, in the order they were opened. */
  readonly tabItems = computed(() =>
    this.tabIds()
      .map((id) => this.itemById().get(id))
      .filter((i): i is VaultItem => !!i),
  );
  readonly isSwitcherOpen = signal(false);
  /** The switcher is choosing a note to show beside the open one. */
  readonly isSplitPick = signal(false);
  /** Note shown (read only) beside the open one: tela dividida. */
  readonly splitId = signal<string | null>(null);
  readonly splitItem = computed(() => {
    const id = this.splitId();
    return id && id !== this.selectedId() ? (this.itemById().get(id) ?? null) : null;
  });
  readonly splitRendered = computed(() =>
    renderWikiLinks(getNoteBody(this.splitItem()?.note.content ?? '')),
  );

  pickSplit(): void {
    if (this.splitItem()) {
      this.splitId.set(null);
      return;
    }
    this.switcherCandidates.set(null);
    this.isSplitPick.set(true);
    this.isSwitcherOpen.set(true);
  }
  /** The switcher is choosing a template for a new note. */
  readonly isTemplatePick = signal(false);
  /** Set when a link matches several notes: the switcher then lists only these. */
  readonly switcherCandidates = signal<string[] | null>(null);
  /** Tela cheia: the Caderno covers the whole window and the note list is hidden. */
  readonly isFull = signal(false);

  readonly saveLabel = computed(
    () =>
      ({
        pending: T.NOTES_VAULT.SAVE_PENDING,
        saved: T.NOTES_VAULT.SAVE_SAVED,
        error: T.NOTES_VAULT.SAVE_ERROR,
        conflict: T.NOTES_VAULT.SAVE_CONFLICT,
      })[this.saveState()],
  );

  private _saveTimer: ReturnType<typeof setTimeout> | null = null;

  /** pending: typing not saved yet · saved · error: the device refused the local draft · conflict: another device changed the note. */
  readonly saveState = signal<'saved' | 'pending' | 'error' | 'conflict'>('saved');
  /** The other device's text while `saveState` is 'conflict'. */
  readonly conflictRemote = signal<string | null>(null);
  /** Note text the current draft started from; tells own typing from outside changes. */
  private _base = '';
  /** Saved texts waiting until the store shows them, then their local draft goes. */
  private readonly _unconfirmed = new Map<string, string>();
  private _recovered = false;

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
  /** Favourite notes that still exist, most recently changed first. */
  readonly favoriteItems = computed(() =>
    this.items().filter((i) => this.favorites().has(i.note.id)),
  );
  readonly isFavorite = computed(() => this.favorites().has(this.selectedId() ?? ''));

  toggleFavorite(id: string | null = this.selectedId()): void {
    if (id) this._local.toggleFavorite(id);
  }

  readonly folderTree = computed<FolderNode>(() =>
    buildFolderTree(
      this.items().map(({ note, title, folder }) => ({ id: note.id, title, folder })),
    ),
  );
  /** Top-level folders with their graph colour: the graph legend (click filters the graph). */
  readonly graphLegend = computed(() => {
    const colors = buildFolderColors(this.folderPaths());
    const tops = this.folderTree().children.map((c) => c.path);
    return tops.map((path) => ({ path, color: colors.get(path) ?? '' }));
  });

  toggleGraphFolder(path: string): void {
    this.graphFolder.set(this.graphFolder() === path ? '' : path);
  }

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
        isFavorite: this.favorites().has(note.id),
      }));
  });
  readonly draftFolder = computed(() => getNoteFolder(this.draft()));
  readonly body = computed(() => getNoteBody(this.draft()));

  allTags = computed(() => {
    const s = new Set<string>();
    this.items().forEach((i) => i.tags.forEach((t) => s.add(t)));
    return [...s].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  });

  private readonly _searchIndex = new NoteSearchIndex();
  /** Folded text is cached per note; typing only folds the query. */
  private readonly _indexed = computed(() => {
    this._searchIndex.update(
      this.items().map((i) => ({
        id: i.note.id,
        content: i.note.content,
        title: i.title,
      })),
    );
    return this._searchIndex;
  });

  filtered = computed(() => {
    const q = this.query().trim();
    const tag = this.activeTag();
    const tagged = this.items().filter((i) => !tag || i.tags.includes(tag));
    if (!q) return tagged;
    // Best matches first (title before body).
    const rank = new Map(
      this._indexed()
        .search(q)
        .map((id, n) => [id, n]),
    );
    return tagged
      .filter((i) => rank.has(i.note.id))
      .sort((a, b) => (rank.get(a.note.id) || 0) - (rank.get(b.note.id) || 0));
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
  private readonly _mainImages = signal<{ source: string; resolved: string } | null>(
    null,
  );
  private readonly _splitImages = signal<{ source: string; resolved: string } | null>(
    null,
  );
  readonly previewWithImages = computed(() => {
    const source = this.rendered();
    const result = this._mainImages();
    return result?.source === source ? result.resolved : source;
  });
  readonly splitWithImages = computed(() => {
    const source = this.splitRendered();
    const result = this._splitImages();
    return result?.source === source ? result.resolved : source;
  });

  /** The saved note always retains the permanent reference, never a blob URL. */
  async insertLocalImage(file: Blob): Promise<void> {
    const editor = this._editor();
    const id = this.selectedId();
    if (!editor || !id || this.imageSaving()) return;
    if (!/^image\/(png|jpeg|gif|webp|avif|bmp)$/i.test(file.type)) {
      this._snack.open({ type: 'ERROR', msg: 'Formato de imagem não suportado.' });
      return;
    }
    if (file.size === 0 || file.size > 2 * 1024 * 1024) {
      this._snack.open({ type: 'ERROR', msg: 'A imagem deve ter até 2 MB.' });
      return;
    }
    const original = editor.value;
    const from = editor.selectionStart;
    const to = editor.selectionEnd;
    this.imageSaving.set(true);
    try {
      const imageId = 'clip-' + nanoid();
      const saved = await this._images.saveImage(file, imageId);
      if (this._destroyed) return;
      if (!saved) {
        this._snack.open({ type: 'ERROR', msg: 'Não foi possível guardar a imagem.' });
        return;
      }
      // Do not replace a different selection or insert into a different note.
      if (
        this.selectedId() !== id ||
        this._editor() !== editor ||
        this.conflictRemote() !== null ||
        editor.value !== original ||
        editor.selectionStart !== from ||
        editor.selectionEnd !== to
      ) {
        this._snack.open({
          type: 'WARNING',
          msg: 'A nota mudou. Selecione a imagem novamente.',
        });
        return;
      }
      // Store the same opaque ID on Windows and web, not a Windows filesystem path.
      const markdown = '![Imagem local](' + this._images.getImageUrl(imageId) + ')';
      editor.applyTransform((text, _start, end) => ({
        text: text.slice(0, end) + markdown + text.slice(end),
        selectionStart: end + markdown.length,
        selectionEnd: end + markdown.length,
      }));
      this._snack.open({ type: 'SUCCESS', msg: 'Imagem guardada neste dispositivo.' });
    } catch {
      if (!this._destroyed)
        this._snack.open({ type: 'ERROR', msg: 'Não foi possível guardar a imagem.' });
    } finally {
      if (!this._destroyed) this.imageSaving.set(false);
    }
  }

  onImageFileSelected(input: HTMLInputElement): void {
    const file = input.files?.item(0);
    input.value = '';
    if (file) void this.insertLocalImage(file);
  }

  onImagePaste(ev: ClipboardEvent): void {
    const data = ev.clipboardData;
    if (!data || clipboardHasText(data)) return;
    const file =
      Array.from(data.files).find((f) => f.type.startsWith('image/')) ??
      Array.from(data.items)
        .find((i) => i.type.startsWith('image/'))
        ?.getAsFile();
    if (!file) return;
    ev.preventDefault();
    void this.insertLocalImage(file);
  }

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
    effect((onCleanup) => {
      const source = this.rendered();
      let active = true;
      onCleanup(() => {
        active = false;
      });
      if (this._images.hasResolvableImages(source)) {
        void this._images
          .resolveMarkdownImages(source)
          .then((resolved) => {
            if (active) this._mainImages.set({ source, resolved });
          })
          .catch(() => {});
      }
    });
    effect((onCleanup) => {
      const source = this.splitRendered();
      let active = true;
      onCleanup(() => {
        active = false;
      });
      if (this._images.hasResolvableImages(source)) {
        void this._images
          .resolveMarkdownImages(source)
          .then((resolved) => {
            if (active) this._splitImages.set({ source, resolved });
          })
          .catch(() => {});
      }
    });
    // Focus the inline folder name field when it appears (the `autofocus`
    // attribute is ignored for fields added later, notably on iPhone).
    effect(() => {
      if (!this.folderEdit()) return;
      setTimeout(() =>
        document.querySelector<HTMLInputElement>('.folder-name')?.select(),
      );
    });
    // Every note that gets opened gets a tab.
    effect(() => {
      const id = this.selectedId();
      if (id) {
        untracked(() => {
          this._local.addTab(id);
          this.isTrash.set(false);
        });
      }
    });
    // A local draft is deleted only once the saved note shows the same text.
    effect(() => {
      const notes = this._notes();
      untracked(() => this._confirmSaved(notes));
    });
    // Drafts left by a crash or a closed tab: recover once the notes are loaded.
    effect(() => {
      const notes = this._notes();
      if (!notes.length || this._recovered) return;
      this._recovered = true;
      untracked(() => this._recoverDrafts(notes));
    });
    // Another device changed or deleted the open note.
    effect(() => {
      const id = this.selectedId();
      const sel = this.selected();
      untracked(() => this._onExternalChange(id, sel?.note.content ?? null));
    });
    inject(DestroyRef).onDestroy(() => {
      this._destroyed = true;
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

  /** Ctrl+O or Ctrl+P (Cmd on Mac) opens the quick switcher while the Caderno is open. */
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
      (ev.key.toLowerCase() === 'o' || ev.key.toLowerCase() === 'p')
    ) {
      ev.preventDefault();
      this.openSwitcher();
    }
  }

  // --- Version history and trash (this device only) ---------------------------
  readonly isHistoryOpen = signal(false);
  readonly versions = signal<NoteVersion[]>([]);
  readonly isTrash = signal(false);
  readonly trash = signal<TrashedNote[]>([]);

  toggleHistory(): void {
    this._flush();
    const id = this.selectedId();
    if (!id) return;
    this.versions.set(getVersions(id));
    this.isHistoryOpen.update((v) => !v);
  }

  /** Puts an older text back. The text being replaced becomes a version itself. */
  restoreVersion(version: NoteVersion): void {
    const id = this.selectedId();
    if (!id) return;
    recordVersion(id, this.draft(), Date.now(), true);
    this._scheduleSave(version.content);
    this._flush();
    this.versions.set(getVersions(id));
    this.isHistoryOpen.set(false);
  }

  openTrash(): void {
    this._flush();
    this.isGraph.set(false);
    this.trash.set(getTrash());
    this.isTrash.set(true);
  }

  closeTrash(): void {
    this.isTrash.set(false);
  }

  /** Brings a deleted note back as a new note. */
  restoreFromTrash(item: TrashedNote): void {
    this._noteService.add(
      { id: nanoid(), content: item.content, projectId: null, isPinnedToToday: false },
      true,
    );
    removeFromTrash(item.id);
    this.trash.set(getTrash());
  }

  /** Preview: a quote starting with `[!dica]` (nota, aviso, perigo, exemplo) becomes a coloured box. */
  onPreviewReady(): void {
    const root = this._host.nativeElement as HTMLElement;
    root.querySelectorAll<HTMLElement>('.markdown-parsed blockquote').forEach((q) => {
      if (q.dataset['callout']) return;
      const first = q.querySelector('p');
      const callout = first ? parseCallout(first.textContent ?? '') : null;
      if (!first || !callout) return;
      q.dataset['callout'] = callout.type;
      first.textContent = callout.rest;
    });
  }

  /** Closes a tab; closing the open one moves to its neighbour (the note itself stays). */
  closeTab(id: string): void {
    const at = this.tabIds().indexOf(id);
    if (at === -1) return;
    const next = this._local.removeTab(id);
    if (id !== this.selectedId()) return;
    const neighbour = next.filter((t) => this.itemById().has(t))[
      Math.min(at, next.length - 1)
    ];
    if (neighbour) this.select(neighbour);
    else this.backToList();
  }

  /** Phone: back from the open note to the list of notes. */
  backToList(): void {
    this._flush();
    this.isGraph.set(false);
    this.selectedId.set(null);
    this.draft.set('');
  }

  /** Lists the notes in the Modelos folder; with none yet, study templates are created first. */
  openTemplates(): void {
    this._flush();
    let ids = this.items()
      .filter((i) => isInFolder(i.folder, TEMPLATE_FOLDER))
      .map((i) => i.note.id);
    if (!ids.length) {
      ids = STARTER_TEMPLATES.map((t) => {
        const id = nanoid();
        const content = setNoteFolder(t, TEMPLATE_FOLDER);
        this._noteService.add(
          { id, content, projectId: null, isPinnedToToday: false },
          true,
        );
        return id;
      });
    }
    this.switcherCandidates.set(ids);
    this.isTemplatePick.set(true);
    this.isSwitcherOpen.set(true);
  }

  newFromTemplate(templateId: string): void {
    const tpl = this._notes().find((n) => n.id === templateId);
    if (!tpl) return;
    this._flush();
    this.isGraph.set(false);
    const id = nanoid();
    const content = setNoteFolder(
      noteFromTemplate(tpl.content, this._dateService.todayStr()),
      this._creationFolder(),
    );
    this._noteService.add({ id, content, projectId: null, isPinnedToToday: false }, true);
    this.selectedId.set(id);
    this._startDraft(content);
    this.isEditing.set(true);
  }

  openSwitcher(): void {
    this.switcherCandidates.set(null);
    this.isSwitcherOpen.set(true);
  }

  closeSwitcher(): void {
    this.isSplitPick.set(false);
    this.isTemplatePick.set(false);
    this.isSwitcherOpen.set(false);
  }

  onSwitcherPick(id: string): void {
    this.isSwitcherOpen.set(false);
    if (this.isSplitPick()) {
      this.isSplitPick.set(false);
      this.splitId.set(id);
      return;
    }
    if (this.isTemplatePick()) {
      this.isTemplatePick.set(false);
      this.newFromTemplate(id);
      return;
    }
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
    this._startDraft(item?.note.content || '');
    this._creationFolder.set(item?.folder ?? '');
    this.selectedId.set(id);
    this._resumeConflict(id, item?.note.content);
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
    this._startDraft(content);
    this.isEditing.set(true);
  }

  /** Opens today's note in the Diário folder, creating it (from "Modelo diário" if present). */
  openToday(): void {
    this._flush();
    const date = this._dateService.todayStr();
    const r = resolveNoteRef(this._refIndex(), `${DAILY_FOLDER}/${date}`);
    if (r.kind === 'found') {
      this.select(r.id);
      return;
    }
    const tpl = this.items().find((i) => i.title === DAILY_TEMPLATE_TITLE);
    const content = dailyNoteContent(date, tpl ? getNoteBody(tpl.note.content) : null);
    this.isGraph.set(false);
    const id = nanoid();
    this._noteService.add({ id, content, projectId: null, isPinnedToToday: false }, true);
    this._creationFolder.set(DAILY_FOLDER);
    this.selectedId.set(id);
    this._startDraft(content);
    this.isEditing.set(true);
  }

  /** Saves every note (folders included) as one Markdown file. */
  async exportAll(): Promise<void> {
    this._flush();
    const text = bundleNotes(this._notes().map((n) => n.content));
    await download(`caderno-${this._dateService.todayStr()}.md`, text, {
      askWhere: true,
    });
  }

  /** Adds notes from .md/.txt files (or an export of the whole Caderno); never overwrites. */
  async importFiles(files: FileList | null): Promise<void> {
    if (!files?.length) return;
    this._flush();
    const incoming: string[] = [];
    for (const file of Array.from(files)) {
      incoming.push(...parseBundle(await file.text()));
    }
    const fresh = newContents(
      incoming,
      this._notes().map((n) => n.content),
    );
    for (const content of fresh) {
      this._noteService.add(
        { id: nanoid(), content, projectId: null, isPinnedToToday: false },
        true,
      );
    }
    this._snack.open({
      type: 'SUCCESS',
      msg: T.NOTES_VAULT.IMPORTED,
      translateParams: { count: fresh.length },
    });
  }

  readonly canScheduleReviews = computed(
    () => !!this.selected()?.title && !hasReviewMarker(this.body()),
  );

  /** One task per review day (1, 3, 7, 14 and 30 days from today) for the open note. */
  scheduleReviews(): void {
    const title = this.selected()?.title;
    if (!title || !this.canScheduleReviews()) return;
    const today = this._dateService.getLogicalTodayDate();
    for (const dueDay of reviewDays(today)) {
      this._taskService.add(`Revisar: ${title}`, false, { dueDay }, true, true);
    }
    this.onBodyChange(withReviewMarker(this.body(), this._dateService.todayStr()));
    this._snack.open({ type: 'SUCCESS', msg: T.NOTES_VAULT.REVIEWS_SCHEDULED });
  }

  // --- Flashcards: `pergunta :: resposta` lines of the open note --------------
  readonly cards = computed(() => parseFlashcards(this.body()));
  /** Cards of the running study round (shuffled), or null when not studying. */
  readonly studyDeck = signal<Flashcard[] | null>(null);
  readonly studyIndex = signal(0);
  readonly studyRevealed = signal(false);
  readonly studyMissed = signal<Flashcard[]>([]);
  readonly studyCard = computed(() => this.studyDeck()?.[this.studyIndex()] ?? null);

  startStudy(deck: Flashcard[] = this.cards()): void {
    if (!deck.length) return;
    this.studyDeck.set(shuffleCards(deck));
    this.studyIndex.set(0);
    this.studyRevealed.set(false);
    this.studyMissed.set([]);
  }

  /** Marks the shown card right or wrong and moves on. */
  answerCard(isRight: boolean): void {
    const card = this.studyCard();
    if (!card) return;
    if (!isRight) this.studyMissed.update((m) => [...m, card]);
    this.studyRevealed.set(false);
    this.studyIndex.update((i) => i + 1);
  }

  /** Repeats only the cards that were missed. */
  studyMissedCards(): void {
    this.startStudy(this.studyMissed());
  }

  endStudy(): void {
    this.studyDeck.set(null);
  }

  /** Open `- [ ]` lines of the open note that are not tasks yet. */
  readonly convertibleItems = computed(() => findConvertibleItems(this.body()));

  /** Makes a task for each open checklist line, then marks the line so it is never made twice. */
  convertChecklist(): void {
    const items = this.convertibleItems();
    if (!items.length) return;
    const ids = items.map((item) =>
      this._taskService.add(item.text, false, {}, true, true),
    );
    this.onBodyChange(markConverted(this.body(), items, ids));
    this._snack.open({
      type: 'SUCCESS',
      msg: T.NOTES_VAULT.TASKS_CREATED,
      translateParams: { count: items.length },
    });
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
    this._startDraft(content);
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
    const items = this.items();
    const index = this._refIndex();
    const moved = new Map(
      items
        .filter((i) => isInFolder(i.folder, from))
        .map((i) => [i.note.id, moveFolderPath(i.folder, from, to)]),
    );
    for (const item of items) {
      const folder = moved.get(item.note.id);
      const saved = item.note.content;
      const content = rewriteMovedNoteRefs(
        folder === undefined ? saved : setNoteFolder(saved, folder),
        index,
        moved,
      );
      if (content === saved) continue;
      this._noteService.update(item.note.id, { content, modified: Date.now() });
      // With an unresolved conflict the draft is the only copy of the typed text.
      if (item.note.id === this.selectedId() && this.conflictRemote() === null) {
        this.draft.set(content);
        this._base = content;
      }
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
    const id = this.selectedId();
    if (id) {
      // Written at once, so nothing typed is lost if the app closes before the save.
      const stored = saveDraft(id, { content: value, base: this._base, at: Date.now() });
      this.saveState.set(
        this.conflictRemote() !== null ? 'conflict' : stored ? 'pending' : 'error',
      );
    }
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
        // What is on screen, including text typed since the last save.
        const content =
          this.selectedId() === sel.note.id ? this.draft() : sel.note.content;
        if (content !== sel.note.content) recordVersion(sel.note.id, sel.note.content);
        addToTrash({ id: sel.note.id, content });
        clearDraft(sel.note.id);
        this.conflictRemote.set(null);
        this.saveState.set('saved');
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

  @HostListener('window:pagehide')
  @HostListener('window:beforeunload')
  onLeavingPage(): void {
    this._flush();
  }

  @HostListener('document:visibilitychange')
  onVisibilityChange(): void {
    if (document.visibilityState === 'hidden') this._flush();
  }

  private _flush(): void {
    if (!this._saveTimer) return;
    clearTimeout(this._saveTimer);
    this._saveTimer = null;
    const sel = this.selected();
    if (!sel) return;
    const content = this.draft();
    const saved = sel.note.content;
    if (content === saved) {
      this._base = content;
      if (this.conflictRemote() === null) this.saveState.set('saved');
      return;
    }
    if (saved !== this._base) {
      // The note changed elsewhere since this draft began: never overwrite it
      // silently. The draft stays on this device until the user decides.
      this.conflictRemote.set(saved);
      this.saveState.set('conflict');
      return;
    }
    this._unconfirmed.set(sel.note.id, content);
    this._base = content;
    // The text being replaced stays reachable in the version history.
    recordVersion(sel.note.id, saved);
    this._noteService.update(sel.note.id, { content, modified: Date.now() });
    this.saveState.set('saved');
  }

  private _startDraft(content: string): void {
    this.studyDeck.set(null);
    // The open version list belongs to the note that was open before.
    this.isHistoryOpen.set(false);
    this.versions.set([]);
    this.draft.set(content);
    this._base = content;
    this.conflictRemote.set(null);
    this.saveState.set('saved');
  }

  /** Back to a note left with an unresolved conflict: ask again, with the typed text. */
  private _resumeConflict(id: string, saved: string | undefined): void {
    const stored = readDrafts()[id];
    if (!stored || saved === undefined || judgeDraft(stored, saved) !== 'conflict')
      return;
    this.draft.set(stored.content);
    this._base = stored.base;
    this.conflictRemote.set(saved);
    this.saveState.set('conflict');
  }

  private _confirmSaved(notes: Note[]): void {
    if (!this._unconfirmed.size) return;
    const byId = new Map(notes.map((n) => [n.id, n.content]));
    for (const [id, content] of this._unconfirmed) {
      if (byId.get(id) !== content) continue;
      this._unconfirmed.delete(id);
      // A newer draft of the same note (typed meanwhile) must stay.
      if (readDrafts()[id]?.content === content) clearDraft(id);
    }
  }

  /** Puts back what a crash or a closed tab left; nothing is dropped. */
  private _recoverDrafts(notes: Note[]): void {
    const drafts = readDrafts();
    const byId = new Map(notes.map((n) => [n.id, n.content]));
    let count = 0;
    for (const [id, draft] of Object.entries(drafts)) {
      const saved = byId.get(id);
      if (saved !== undefined && judgeDraft(draft, saved) === 'obsolete') {
        clearDraft(id);
        continue;
      }
      if (saved !== undefined && judgeDraft(draft, saved) === 'restore') {
        this._unconfirmed.set(id, draft.content);
        this._noteService.update(id, { content: draft.content, modified: Date.now() });
      } else {
        // Note deleted or changed elsewhere: keep the typed text as a new note.
        this._addCopy(draft.content);
        clearDraft(id);
      }
      count++;
    }
    if (count) this._tell(T.NOTES_VAULT.DRAFT_RECOVERED);
  }

  private _addCopy(content: string): void {
    this._noteService.add(
      {
        id: nanoid(),
        content: asCopyContent(
          content,
          this._translate.instant(T.NOTES_VAULT.COPY_SUFFIX),
        ),
        projectId: null,
        isPinnedToToday: false,
      },
      true,
    );
  }

  private _tell(msg: string): void {
    this._snack.open({ type: 'SUCCESS', msg });
  }

  private _onExternalChange(id: string | null, remote: string | null): void {
    if (!id) return;
    const draft = this.draft();
    const dirty = draft !== this._base;
    if (remote === null) {
      // Deleted on another device while being edited: keep the typed text.
      if (dirty && draft.trim()) {
        if (this._saveTimer) clearTimeout(this._saveTimer);
        this._saveTimer = null;
        this._addCopy(draft);
        clearDraft(id);
        this.selectedId.set(null);
        this.draft.set('');
        this.saveState.set('saved');
        this._tell(T.NOTES_VAULT.DELETED_ELSEWHERE);
      }
      return;
    }
    if (remote === draft) {
      this._base = remote;
      this.conflictRemote.set(null);
      if (!this._saveTimer) this.saveState.set('saved');
      return;
    }
    if (remote === this._base) return;
    if (!dirty) {
      // Nothing typed here: just show the other device's text.
      this._base = remote;
      this.draft.set(remote);
      return;
    }
    this.conflictRemote.set(remote);
    this.saveState.set('conflict');
  }

  /** Conflict: keep this device's text; the other text is kept as a copy. */
  keepMine(): void {
    const remote = this.conflictRemote();
    const id = this.selectedId();
    if (remote === null || !id) return;
    this._addCopy(remote);
    this._base = remote;
    this.conflictRemote.set(null);
    this._unconfirmed.set(id, this.draft());
    this._noteService.update(id, { content: this.draft(), modified: Date.now() });
    this._base = this.draft();
    this.saveState.set('saved');
  }

  /** Conflict: take the other device's text; this device's text is kept as a copy. */
  useTheirs(): void {
    const remote = this.conflictRemote();
    const id = this.selectedId();
    if (remote === null || !id) return;
    this._addCopy(this.draft());
    if (this._saveTimer) clearTimeout(this._saveTimer);
    this._saveTimer = null;
    clearDraft(id);
    this._startDraft(remote);
  }
}
