import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { MatDialog } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TextTransformResult } from '../../ui/inline-markdown/markdown-toolbar.util';
import { VoiceDictationService } from '../../ui/voice-dictation/voice-dictation.service';
import {
  NoteFormatToolbarComponent,
  buildFormatKeymap,
} from './note-format-toolbar.component';

type Transform = (text: string, start: number, end: number) => TextTransformResult;

describe('NoteFormatToolbarComponent', () => {
  let fixture: ComponentFixture<NoteFormatToolbarComponent>;
  let applied: Transform[];

  beforeEach(async () => {
    applied = [];
    await TestBed.configureTestingModule({
      imports: [
        NoteFormatToolbarComponent,
        NoopAnimationsModule,
      ],
      providers: [
        provideTranslateService(),
        { provide: MatDialog, useValue: { open: jasmine.createSpy('open') } },
        // Dictation only exists in the Windows desktop app: hide the mic here.
        { provide: VoiceDictationService, useValue: { isAvailable: false } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(NoteFormatToolbarComponent);
    fixture.componentRef.setInput('editor', {
      applyTransform: (fn: Transform) => applied.push(fn),
    });
    fixture.detectChanges();
  });

  const click = (label: string): void => {
    const btn = fixture.nativeElement.querySelector(
      `button[aria-label="${label}"]`,
    ) as HTMLButtonElement;
    btn.click();
  };

  it('has the same buttons as the note dialog', () => {
    const labels = [...fixture.nativeElement.querySelectorAll('button[aria-label]')].map(
      (b: HTMLElement) => b.getAttribute('aria-label'),
    );
    expect(labels).toEqual([
      'Heading 1',
      'Heading 2',
      'Heading 3',
      'Bold',
      'Italic',
      'Strikethrough',
      'Bulleted list',
      'Numbered list',
      'Task list',
      'Quote',
      'Inline code',
      'Code block',
      'Insert link',
      'Insert image',
      'Insert table',
      'F.NOTE.D_FULLSCREEN.TOOLBAR.KEYBOARD_SHORTCUTS',
    ]);
  });

  it('applies bold to the editor selection', () => {
    click('Bold');
    expect(applied.length).toBe(1);
    expect(applied[0]('abc', 0, 3).text).toBe('**abc**');
  });

  it('applies a level 2 heading', () => {
    click('Heading 2');
    expect(applied[0]('PCR', 0, 0).text).toBe('## PCR');
  });

  it('opens the shortcuts help', () => {
    click('F.NOTE.D_FULLSCREEN.TOOLBAR.KEYBOARD_SHORTCUTS');
    expect(TestBed.inject(MatDialog).open).toHaveBeenCalled();
  });
});

describe('buildFormatKeymap', () => {
  it('maps Ctrl+B to bold on the editor', () => {
    const applied: Transform[] = [];
    const keymap = buildFormatKeymap(() => ({
      applyTransform: (fn: Transform) => applied.push(fn),
    }));
    const bold = keymap.find((k) => k.key === 'Mod-b');
    expect(bold).toBeDefined();
    expect(bold!.run()).toBeTrue();
    expect(applied[0]('x', 0, 1).text).toBe('**x**');
  });

  it('has the dialog shortcuts', () => {
    const keys = buildFormatKeymap(() => undefined).map((k) => k.key);
    expect(keys).toEqual([
      'Mod-b',
      'Mod-i',
      'Mod-k',
      'Mod-Shift-s',
      'Mod-Shift-8',
      'Mod-Shift-7',
      'Mod-Shift-9',
      'Mod-e',
    ]);
  });
});
