import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  Injector,
  input,
  output,
  signal,
} from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { MatTooltip } from '@angular/material/tooltip';
import { TranslatePipe } from '@ngx-translate/core';
import type { StateEffect } from '@codemirror/state';
import { MarkdownService } from 'ngx-markdown';
import { SnackService } from '../../core/snack/snack.service';
import { ClipboardImageService } from '../../core/clipboard-image/clipboard-image.service';
import { T } from '../../t.const';
import { download } from '../../util/download';
import { plainTypingEffect } from './note-color.extension';
import type { FormatTarget } from './note-format-toolbar.component';
import { Log } from '../../core/log';
import {
  buildPrintHtml,
  prepareNotePrintBody,
  markdownToPlainText,
  NOTE_ALIGNS,
  NOTE_FONT_SIZES,
  NOTE_FONTS,
  NOTE_LINE_HEIGHTS,
  noteFileName,
  NoteAlign,
  NoteStyle,
  applyTextColor,
  stepFontSize,
} from './note-style.util';

/** What the bar needs from the editor besides FormatTarget. */
export interface EditorHistory {
  undo(): void;
  redo(): void;
  dispatchEffects(...effects: StateEffect<unknown>[]): void;
}

const LAST_COLOR_KEY = 'caderno.ultimaCor';
const COLOR_PALETTE = [
  '#000000',
  '#7f7f7f',
  '#c00000',
  '#ff0000',
  '#ff9900',
  '#ffd700',
  '#00b050',
  '#00b0f0',
  '#0070c0',
  '#7030a0',
];
const readLastColor = (): string => {
  try {
    const c = localStorage.getItem(LAST_COLOR_KEY) ?? '';
    return /^#[0-9a-fA-F]{6}$/.test(c) ? c : '#ff0000';
  } catch {
    return '#ff0000';
  }
};

const ALIGN_ICONS: Record<NoteAlign, string> = {
  left: 'format_align_left',
  center: 'format_align_center',
  right: 'format_align_right',
};
const ALIGN_LABELS: Record<NoteAlign, string> = {
  left: T.NOTES_VAULT.STYLE.ALIGN_LEFT,
  center: T.NOTES_VAULT.STYLE.ALIGN_CENTER,
  right: T.NOTES_VAULT.STYLE.ALIGN_RIGHT,
};

/** Caderno: font, size, spacing, alignment, colour, print and save/share. */
@Component({
  selector: 'note-style-bar',
  templateUrl: './note-style-bar.component.html',
  styleUrl: './note-style-bar.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatIconButton,
    MatIcon,
    MatMenu,
    MatMenuItem,
    MatMenuTrigger,
    MatTooltip,
    TranslatePipe,
  ],
})
export class NoteStyleBarComponent {
  readonly T = T;
  readonly fonts = NOTE_FONTS;
  readonly sizes = NOTE_FONT_SIZES;
  readonly lineHeights = NOTE_LINE_HEIGHTS;
  readonly aligns = NOTE_ALIGNS;
  readonly alignIcons = ALIGN_ICONS;
  readonly alignLabels = ALIGN_LABELS;
  readonly canShare = typeof navigator !== 'undefined' && !!navigator.share;

  readonly style = input.required<NoteStyle>();
  /** The note's title and markdown body (what gets printed / saved). */
  readonly title = input<string>('');
  readonly content = input<string>('');
  readonly styleChange = output<NoteStyle>();
  /** The editor, while editing: colours, undo and redo act on it. */
  readonly editor = input<(FormatTarget & EditorHistory) | null | undefined>(null);

  /** Colour of the text at the caret, '' for the theme's colour. */
  readonly caretColor = input<string>('');
  readonly palette = COLOR_PALETTE;
  readonly lastColor = signal(readLastColor());
  /** The bar under the "A": the caret's colour, else the last one used. */
  readonly shownColor = computed(() => this.caretColor() || this.lastColor());

  private readonly _md = inject(MarkdownService);
  private readonly _injector = inject(Injector);
  private readonly _printing = signal(false);
  private readonly _snack = inject(SnackService);

  patch(partial: Partial<NoteStyle>): void {
    this.styleChange.emit({ ...this.style(), ...partial });
  }

  onSelect(key: 'fontFamily' | 'lineHeight' | 'fontSize', ev: Event): void {
    const v = (ev.target as HTMLSelectElement).value;
    this.patch(key === 'fontFamily' ? { fontFamily: v } : { [key]: Number(v) });
  }

  /**
   * Word-like colour: the selection gets it; with no selection it applies to
   * what is typed next. '' = automatic (the theme's colour).
   */
  applyColor(color: string): void {
    if (color) {
      this.lastColor.set(color);
      try {
        localStorage.setItem(LAST_COLOR_KEY, color);
      } catch {
        // Keep it for this session when storage is unavailable.
      }
    }
    const ed = this.editor();
    ed?.applyTransform((t, a, b) => applyTextColor(t, a, b, color));
    // "Automático" at the end of a colored run: the next typing stays plain.
    if (!color) ed?.dispatchEffects(plainTypingEffect.of(true));
  }

  step(dir: 1 | -1): void {
    this.patch({ fontSize: stepFontSize(this.style().fontSize, dir) });
  }

  async print(): Promise<void> {
    if (this._printing()) return;
    this._printing.set(true);
    const title = this.title();
    const style = this.style();
    const content = this.content();
    let html: string;
    try {
      let source = content;
      // Resolve only for export; never write temporary blob URLs into the note.
      if (source.includes('indexeddb://clipboard-images/') ||
          source.includes('/clipboard-images/')) {
        const images = this._injector.get(ClipboardImageService);
        source = await images.resolveMarkdownImages(source);
      }
      html = prepareNotePrintBody(await this._md.parse(source), document);
    } catch (error) {
      Log.err(error);
      this._snack.open({ type: 'ERROR', msg: 'Não foi possível preparar o PDF.' });
      this._printing.set(false);
      return;
    }
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    iframe.srcdoc = buildPrintHtml(title, html, style);
    iframe.onload = (): void => {
      const win = iframe.contentWindow;
      this._printing.set(false);
      if (!win) {
        iframe.remove();
        return;
      }
      try {
        win.focus();
        win.print();
      } finally {
        setTimeout(() => iframe.remove(), 60_000);
      }
    };
    document.body.appendChild(iframe);
  }

  async save(kind: 'md' | 'txt'): Promise<void> {
    const text = kind === 'md' ? this.content() : markdownToPlainText(this.content());
    let result: Awaited<ReturnType<typeof download>>;
    try {
      result = await download(noteFileName(this.title(), kind), text, {
        askWhere: true,
      });
    } catch (error) {
      // e.g. the file is open in another program or the folder is read-only.
      Log.err(error);
      this._snack.open({ type: 'ERROR', msg: T.NOTES_VAULT.STYLE.SAVE_FAILED });
      return;
    }
    if (result.path) {
      const path = result.path;
      this._snack.open({
        msg: T.NOTES_VAULT.STYLE.SAVED,
        translateParams: { path },
        actionStr: T.NOTES_VAULT.STYLE.OPEN_FOLDER,
        actionFn: () => window.ea?.openPath(path.replace(/[\\/][^\\/]*$/, '')),
        config: { duration: 8000 },
      });
    }
  }

  async share(): Promise<void> {
    try {
      await navigator.share({
        title: this.title(),
        text: markdownToPlainText(this.content()),
      });
    } catch (e) {
      // The user closing the share sheet is not an error.
      if ((e as { name?: string })?.name !== 'AbortError') Log.err(e);
    }
  }
}
