import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import {
  MAT_DIALOG_DATA,
  MatDialogActions,
  MatDialogContent,
  MatDialogRef,
  MatDialogTitle,
} from '@angular/material/dialog';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../t.const';

export type LucCloseChoice =
  | 'cancel'
  | 'quit'
  | 'sync-quit'
  | 'wipe-quit'
  | 'wipe-nosync-quit';

export interface LucCloseDialogData {
  isSyncEnabled: boolean;
}

@Component({
  selector: 'dialog-luc-close',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatDialogContent,
    MatDialogActions,
    MatDialogTitle,
    MatButton,
    MatIcon,
    TranslatePipe,
  ],
  template: `
    <h1 mat-dialog-title>{{ T.F.LUC_CLOSE.TITLE | translate }}</h1>
    <mat-dialog-content>
      <p>
        {{
          (data.isSyncEnabled ? T.F.LUC_CLOSE.MSG : T.F.LUC_CLOSE.MSG_NO_SYNC) | translate
        }}
      </p>
    </mat-dialog-content>
    <mat-dialog-actions class="actions">
      <button
        mat-button
        (click)="close('cancel')"
      >
        {{ T.G.CANCEL | translate }}
      </button>
      <button
        mat-button
        (click)="close('quit')"
      >
        {{ T.F.LUC_CLOSE.QUIT | translate }}
      </button>
      <button
        mat-button
        (click)="close('wipe-nosync-quit')"
      >
        <mat-icon>delete_forever</mat-icon>
        {{ T.F.LUC_CLOSE.WIPE_NO_SYNC_QUIT | translate }}
      </button>
      @if (data.isSyncEnabled) {
        <button
          mat-stroked-button
          (click)="close('wipe-quit')"
        >
          <mat-icon>delete_forever</mat-icon>
          {{ T.F.LUC_CLOSE.WIPE_QUIT | translate }}
        </button>
        <button
          mat-flat-button
          color="primary"
          (click)="close('sync-quit')"
        >
          <mat-icon>sync</mat-icon>
          {{ T.F.LUC_CLOSE.SYNC_QUIT | translate }}
        </button>
      }
    </mat-dialog-actions>
  `,
  styles: `
    .actions {
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 4px;
    }
  `,
})
export class DialogLucCloseComponent {
  private readonly _matDialogRef =
    inject<MatDialogRef<DialogLucCloseComponent, LucCloseChoice>>(MatDialogRef);
  readonly data = inject<LucCloseDialogData>(MAT_DIALOG_DATA);
  readonly T: typeof T = T;

  close(choice: LucCloseChoice): void {
    this._matDialogRef.close(choice);
  }
}
