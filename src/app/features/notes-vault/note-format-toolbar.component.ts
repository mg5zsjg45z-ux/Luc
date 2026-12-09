import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../t.const';
import {
  applyBold,
  applyBulletList,
  applyCodeBlock,
  applyHeading,
  applyInlineCode,
  applyItalic,
  applyNumberedList,
  applyQuote,
  applyStrikethrough,
  applyTaskList,
  insertImage,
  insertLink,
  insertTable,
  TextTransformResult,
} from '../../ui/inline-markdown/markdown-toolbar.util';
import { VoiceMicButtonComponent } from '../../ui/voice-dictation/voice-mic-button.component';
import { insertDictatedText } from '../../ui/voice-dictation/insert-dictated-text.util';
import { DialogMarkdownShortcutsComponent } from '../../ui/dialog-fullscreen-markdown/dialog-markdown-shortcuts.component';
import {
  MARKDOWN_SHORTCUTS,
  shortcutLabels,
  ShortcutNames,
} from '../../ui/dialog-fullscreen-markdown/markdown-shortcuts.const';

type Transform = (text: string, start: number, end: number) => TextTransformResult;

/** What the toolbar needs from the editor (LiveMarkdownEditorComponent). */
export interface FormatTarget {
  applyTransform(transform: Transform): void;
}

const TB = T.F.NOTE.D_FULLSCREEN.TOOLBAR;

const SHORTCUT_TRANSFORMS: Record<ShortcutNames, Transform> = {
  bold: applyBold,
  italic: applyItalic,
  link: insertLink,
  strikethrough: applyStrikethrough,
  bullet: applyBulletList,
  numbered: applyNumberedList,
  quote: applyQuote,
  code: applyInlineCode,
};

interface FormatButton {
  label: string;
  tooltip: string;
  shortcut?: ShortcutNames;
  icon?: string;
  text?: string;
  transform: Transform;
  dividerBefore?: boolean;
}

const heading =
  (level: 1 | 2 | 3): Transform =>
  (text, start, end) =>
    applyHeading(text, start, end, level);

/** Same buttons, in the same order, as the fullscreen note dialog. */
const BUTTONS: FormatButton[] = [
  { label: 'Heading 1', tooltip: TB.HEADING_1, text: 'H1', transform: heading(1) },
  { label: 'Heading 2', tooltip: TB.HEADING_2, text: 'H2', transform: heading(2) },
  { label: 'Heading 3', tooltip: TB.HEADING_3, text: 'H3', transform: heading(3) },
  {
    label: 'Bold',
    tooltip: TB.BOLD,
    shortcut: 'bold',
    icon: 'format_bold',
    transform: applyBold,
    dividerBefore: true,
  },
  {
    label: 'Italic',
    tooltip: TB.ITALIC,
    shortcut: 'italic',
    icon: 'format_italic',
    transform: applyItalic,
  },
  {
    label: 'Strikethrough',
    tooltip: TB.STRIKETHROUGH,
    shortcut: 'strikethrough',
    icon: 'strikethrough_s',
    transform: applyStrikethrough,
  },
  {
    label: 'Bulleted list',
    tooltip: TB.BULLET_LIST,
    shortcut: 'bullet',
    icon: 'format_list_bulleted',
    transform: applyBulletList,
    dividerBefore: true,
  },
  {
    label: 'Numbered list',
    tooltip: TB.NUMBERED_LIST,
    shortcut: 'numbered',
    icon: 'format_list_numbered',
    transform: applyNumberedList,
  },
  {
    label: 'Task list',
    tooltip: TB.TASK_LIST,
    icon: 'checklist',
    transform: applyTaskList,
  },
  {
    label: 'Quote',
    tooltip: TB.QUOTE,
    shortcut: 'quote',
    icon: 'format_quote',
    transform: applyQuote,
    dividerBefore: true,
  },
  {
    label: 'Inline code',
    tooltip: TB.INLINE_CODE,
    shortcut: 'code',
    icon: 'code',
    transform: applyInlineCode,
  },
  {
    label: 'Code block',
    tooltip: TB.CODE_BLOCK,
    icon: 'integration_instructions',
    transform: applyCodeBlock,
  },
  {
    label: 'Insert link',
    tooltip: TB.INSERT_LINK,
    shortcut: 'link',
    icon: 'link',
    transform: insertLink,
    dividerBefore: true,
  },
  {
    label: 'Insert image',
    tooltip: TB.INSERT_IMAGE,
    icon: 'image',
    transform: insertImage,
  },
  {
    label: 'Insert table',
    tooltip: TB.INSERT_TABLE,
    icon: 'table_chart',
    transform: insertTable,
  },
];

/** CodeMirror key name for a dialog shortcut, e.g. Ctrl+Shift+8 → Mod-Shift-8. */
const toKeyName = (s: (typeof MARKDOWN_SHORTCUTS)[number]): string => {
  const base = 'key' in s ? s.key : s.code.replace('Digit', '');
  return `Mod-${s.shiftKey ? 'Shift-' : ''}${base}`;
};

/** The dialog's formatting shortcuts (Ctrl+B, Ctrl+I…) as an editor keymap. */
export const buildFormatKeymap = (
  getTarget: () => FormatTarget | undefined | null,
): { key: string; run: () => boolean }[] =>
  MARKDOWN_SHORTCUTS.map((s) => ({
    key: toKeyName(s),
    run: (): boolean => {
      const target = getTarget();
      if (!target) return false;
      target.applyTransform(SHORTCUT_TRANSFORMS[s.name]);
      return true;
    },
  }));

/** Caderno: the fullscreen note dialog's formatting toolbar, for the page editor. */
@Component({
  selector: 'note-format-toolbar',
  templateUrl: './note-format-toolbar.component.html',
  styleUrls: ['./note-format-toolbar.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconButton, MatIcon, MatTooltip, TranslatePipe, VoiceMicButtonComponent],
})
export class NoteFormatToolbarComponent {
  readonly T = T;
  readonly buttons = BUTTONS;
  readonly shortcutLabels = shortcutLabels;
  readonly editor = input<FormatTarget | undefined | null>(undefined);

  private readonly _matDialog = inject(MatDialog);

  insertDictation(dictated: string): void {
    this.editor()?.applyTransform((text, start, end) =>
      insertDictatedText(text, start, end, dictated),
    );
  }

  apply(button: FormatButton): void {
    this.editor()?.applyTransform(button.transform);
  }

  openShortcutsHelp(): void {
    this._matDialog.open(DialogMarkdownShortcutsComponent, {
      maxWidth: '100vw',
      width: '402px',
    });
  }
}
