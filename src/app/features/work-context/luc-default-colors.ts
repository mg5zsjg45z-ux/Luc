import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { WorkContextThemeCfg } from './work-context.model';
import { TagService } from '../tag/tag.service';
import { ProjectService } from '../project/project.service';
import { TODAY_TAG } from '../tag/tag.const';
import { INBOX_PROJECT } from '../project/project.const';

const COLOR_KEYS = [
  'accent',
  'warn',
  'isAutoContrast',
  'huePrimary',
  'hueAccent',
  'hueWarn',
] as const;

/**
 * Luc: `theme` with its colors back on `def`. The main color is reset only
 * when `isResetPrimary` (Today, the Inbox): other contexts keep their own.
 * Background images and other settings stay as they are.
 */
export const withDefaultColors = (
  theme: WorkContextThemeCfg,
  def: WorkContextThemeCfg,
  isResetPrimary: boolean,
): WorkContextThemeCfg => {
  const next: Record<string, unknown> = { ...theme };
  const keys = isResetPrimary ? [...COLOR_KEYS, 'primary' as const] : COLOR_KEYS;
  for (const key of keys) {
    if (def[key] !== undefined) {
      next[key] = def[key];
    }
  }
  return next as unknown as WorkContextThemeCfg;
};

/** Luc: Settings → "Restaurar cores padrão" puts Today and the Inbox back. */
@Injectable({ providedIn: 'root' })
export class LucDefaultColorsService {
  private _tagService = inject(TagService);
  private _projectService = inject(ProjectService);

  async restore(): Promise<void> {
    const today = await firstValueFrom(this._tagService.getTagById$(TODAY_TAG.id));
    if (today) {
      this._tagService.updateTag(TODAY_TAG.id, {
        // The tag's own color would otherwise keep tinting it.
        color: null,
        theme: withDefaultColors(today.theme ?? TODAY_TAG.theme, TODAY_TAG.theme, true),
      });
    }
    const inbox = await firstValueFrom(
      this._projectService.getByIdOnce$(INBOX_PROJECT.id),
    );
    if (inbox) {
      this._projectService.update(
        INBOX_PROJECT.id,
        {
          theme: withDefaultColors(
            inbox.theme ?? INBOX_PROJECT.theme,
            INBOX_PROJECT.theme,
            true,
          ),
        },
        true,
      );
    }
  }
}
