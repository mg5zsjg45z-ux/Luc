import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule } from '@angular/material/dialog';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';

export interface DialogPlanChoiceData {
  titleKey: string;
  textKey?: string;
  textParams?: Record<string, string>;
  options: { value: string; labelKey: string; primary?: boolean }[];
}

@Component({
  selector: 'dialog-plan-choice',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatDialogModule, TranslatePipe],
  template: `
    <h1 mat-dialog-title>{{ data.titleKey | translate }}</h1>
    @if (data.textKey) {
      <mat-dialog-content>
        <p>{{ data.textKey | translate: data.textParams }}</p>
      </mat-dialog-content>
    }
    <mat-dialog-actions align="end">
      <button
        mat-button
        type="button"
        mat-dialog-close
      >
        {{ 'G.CANCEL' | translate }}
      </button>
      @for (option of data.options; track option.value) {
        @if (option.primary) {
          <button
            mat-flat-button
            color="primary"
            type="button"
            [mat-dialog-close]="option.value"
          >
            {{ option.labelKey | translate }}
          </button>
        } @else {
          <button
            mat-stroked-button
            type="button"
            [mat-dialog-close]="option.value"
          >
            {{ option.labelKey | translate }}
          </button>
        }
      }
    </mat-dialog-actions>
  `,
})
export class DialogPlanChoiceComponent {
  readonly data = inject<DialogPlanChoiceData>(MAT_DIALOG_DATA);
}

/** Pergunta e devolve a opção escolhida; undefined se cancelar. */
export const askPlanChoice = (
  dialog: MatDialog,
  data: DialogPlanChoiceData,
): Promise<string | undefined> =>
  firstValueFrom(
    dialog
      .open<
        DialogPlanChoiceComponent,
        DialogPlanChoiceData,
        string
      >(DialogPlanChoiceComponent, { data, autoFocus: 'first-tabbable' })
      .afterClosed(),
  );
