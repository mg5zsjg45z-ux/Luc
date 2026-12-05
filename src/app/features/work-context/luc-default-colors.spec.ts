import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { TODAY_TAG } from '../tag/tag.const';
import { INBOX_PROJECT } from '../project/project.const';
import { TagService } from '../tag/tag.service';
import { ProjectService } from '../project/project.service';
import { Tag } from '../tag/tag.model';
import { Project } from '../project/project.model';
import { LucDefaultColorsService, withDefaultColors } from './luc-default-colors';

describe('withDefaultColors', () => {
  const def = TODAY_TAG.theme;

  it('resets the main color too when asked', () => {
    const t = withDefaultColors(
      { ...def, primary: '#000000', accent: '#000000', warn: '#ff0011' },
      def,
      true,
    );
    expect([t.primary, t.accent, t.warn]).toEqual([def.primary, def.accent, def.warn]);
  });

  it('keeps the main color and the background image otherwise', () => {
    const t = withDefaultColors(
      { ...def, primary: '#42a5f5', accent: '#000000', backgroundImageDark: 'bg.jpg' },
      def,
      false,
    );
    expect(t.primary).toBe('#42a5f5');
    expect(t.accent).toBe(def.accent);
    expect(t.backgroundImageDark).toBe('bg.jpg');
  });
});

describe('LucDefaultColorsService', () => {
  it('puts Today and the Inbox back on their own colors', async () => {
    const today = {
      ...TODAY_TAG,
      color: '#78909c',
      theme: { ...TODAY_TAG.theme, primary: '#000000', accent: '#000000' },
    } as Tag;
    const inbox = {
      ...INBOX_PROJECT,
      theme: { ...INBOX_PROJECT.theme, primary: '#ffffff', accent: '#6b6b6b' },
    } as Project;
    const tagService = jasmine.createSpyObj<TagService>('TagService', [
      'getTagById$',
      'updateTag',
    ]);
    tagService.getTagById$.and.returnValue(of(today));
    const projectService = jasmine.createSpyObj<ProjectService>('ProjectService', [
      'getByIdOnce$',
      'update',
    ]);
    projectService.getByIdOnce$.and.returnValue(of(inbox));
    TestBed.configureTestingModule({
      providers: [
        { provide: TagService, useValue: tagService },
        { provide: ProjectService, useValue: projectService },
      ],
    });

    await TestBed.inject(LucDefaultColorsService).restore();

    expect(tagService.updateTag).toHaveBeenCalledWith('TODAY', {
      color: null,
      theme: jasmine.objectContaining({
        primary: TODAY_TAG.theme.primary,
        accent: TODAY_TAG.theme.accent,
      }),
    });
    expect(projectService.update).toHaveBeenCalledWith(
      'INBOX_PROJECT',
      {
        theme: jasmine.objectContaining({
          primary: INBOX_PROJECT.theme.primary,
          accent: INBOX_PROJECT.theme.accent,
        }),
      },
      true,
    );
  });
});
