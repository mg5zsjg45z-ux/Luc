import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';
import { SnackService } from '../../core/snack/snack.service';
import { T } from '../../t.const';
import { LucDefaultColorsService } from './luc-default-colors';

/** Luc: Settings → General, under the theme: "Restaurar cores padrão". */
@Component({
  selector: 'luc-default-colors-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButton, MatIcon, TranslatePipe],
  template: `
    <div class="row">
      <span class="setting-label">{{ T.GCF.MISC.COLORS | translate }}</span>
      <div>
        <button
          mat-stroked-button
          type="button"
          (click)="restore()"
        >
          <mat-icon>format_color_reset</mat-icon>
          {{ T.F.PROJECT.FORM_THEME.RESTORE_DEFAULT_COLORS | translate }}
        </button>
        <div class="hint">{{ T.GCF.MISC.COLORS_HINT | translate }}</div>
      </div>
    </div>
  `,
  styles: [
    `
      .row {
        display: grid;
        grid-template-columns: minmax(120px, 1fr) minmax(0, 3fr);
        align-items: center;
        gap: var(--s2);
        padding: 0 var(--s2) var(--s2);
      }

      .setting-label {
        font-size: var(--font-size-md);
      }

      .hint {
        margin-top: var(--s-half);
        font-size: var(--font-size-sm);
        color: var(--text-color-muted);
      }
    `,
  ],
})
export class LucDefaultColorsButtonComponent {
  readonly T = T;
  private readonly _colors = inject(LucDefaultColorsService);
  private readonly _snackService = inject(SnackService);

  async restore(): Promise<void> {
    await this._colors.restore();
    this._snackService.open({ type: 'SUCCESS', msg: T.GCF.MISC.COLORS_RESTORED });
  }
}
