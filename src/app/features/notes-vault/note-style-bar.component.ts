import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
} from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { MatTooltip } from '@angular/material/tooltip';
import { TranslatePipe } from '@ngx-translate/core';
import { MarkdownService } from 'ngx-markdown';
import { T } from '../../t.const';
import { download } from '../../util/download';
import { Log } from '../../core/log';
import {
  buildPrintHtml,
  markdownToPlainText,
  NOTE_ALIGNS,
  NOTE_FONT_SIZES,
  NOTE_FONTS,
  NOTE_LINE_HEIGHTS,
  noteFileName,
  NoteAlign,
  NoteStyle,
  stepFontSize,
} from './note-style.util';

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

  readonly colorValue = computed(() => this.style().color || '#000000');

  private readonly _md = inject(MarkdownService);

  patch(partial: Partial<NoteStyle>): void {
    this.styleChange.emit({ ...this.style(), ...partial });
  }

  onSelect(key: 'fontFamily' | 'lineHeight' | 'fontSize', ev: Event): void {
    const v = (ev.target as HTMLSelectElement).value;
    this.patch(key === 'fontFamily' ? { fontFamily: v } : { [key]: Number(v) });
  }

  step(dir: 1 | -1): void {
    this.patch({ fontSize: stepFontSize(this.style().fontSize, dir) });
  }

  async print(): Promise<void> {
    const html = await this._md.parse(this.content());
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    iframe.srcdoc = buildPrintHtml(this.title(), html, this.style());
    iframe.onload = (): void => {
      const win = iframe.contentWindow;
      if (!win) return;
      win.focus();
      win.print();
      setTimeout(() => iframe.remove(), 60_000);
    };
    document.body.appendChild(iframe);
  }

  async save(kind: 'md' | 'txt'): Promise<void> {
    const text = kind === 'md' ? this.content() : markdownToPlainText(this.content());
    await download(noteFileName(this.title(), kind), text);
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
