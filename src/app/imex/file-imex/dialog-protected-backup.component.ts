import { ChangeDetectionStrategy, Component, inject, OnDestroy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogActions,
  MatDialogContent,
  MatDialogRef,
  MatDialogTitle,
} from '@angular/material/dialog';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { isBackupPasswordValid } from './protected-backup.util';

@Component({
  selector: 'dialog-protected-backup',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    MatButton,
    MatDialogActions,
    MatDialogContent,
    MatDialogTitle,
    MatFormField,
    MatLabel,
    MatInput,
  ],
  template: `
    <h2 mat-dialog-title>
      {{ mode === 'export' ? 'Backup protegido por senha' : 'Abrir backup protegido' }}
    </h2>
    <mat-dialog-content>
      @if (mode === 'export') {
        <p>
          Use uma senha forte e exclusiva, com pelo menos 12 caracteres. Guarde-a
          separadamente: sem ela, não será possível recuperar o arquivo.
        </p>
        <p>Este arquivo inclui os dados do Luc, inclusive Finanças.</p>
      } @else {
        <p>
          A restauração substitui os dados atuais do Luc. Guarde uma cópia dos
          dados atuais antes de continuar.
        </p>
      }
      <mat-form-field>
        <mat-label>Senha do backup</mat-label>
        <input
          matInput
          type="password"
          [autocomplete]="mode === 'export' ? 'new-password' : 'current-password'"
          maxlength="1024"
          [(ngModel)]="password"
        />
      </mat-form-field>
      @if (mode === 'export') {
        <mat-form-field>
          <mat-label>Confirmar senha</mat-label>
          <input
            matInput
            type="password"
            autocomplete="new-password"
            maxlength="1024"
            [(ngModel)]="confirmation"
          />
        </mat-form-field>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button (click)="cancel()">Cancelar</button>
      <button mat-flat-button [disabled]="!valid" (click)="confirm()">
        {{ mode === 'export' ? 'Exportar' : 'Descriptografar e restaurar' }}
      </button>
    </mat-dialog-actions>
  `,
  styles: [
    `
      mat-form-field {
        display: block;
      }
    `,
  ],
})
export class DialogProtectedBackupComponent implements OnDestroy {
  readonly mode = inject<'export' | 'import'>(MAT_DIALOG_DATA);
  private readonly _ref = inject<MatDialogRef<DialogProtectedBackupComponent, string>>(
    MatDialogRef,
  );
  password = '';
  confirmation = '';

  get valid(): boolean {
    return (
      isBackupPasswordValid(this.password) &&
      (this.mode === 'import' || this.password === this.confirmation)
    );
  }

  confirm(): void {
    if (!this.valid) return;
    this._ref.close(this.password);
    this.ngOnDestroy();
  }

  cancel(): void {
    this._ref.close();
    this.ngOnDestroy();
  }

  ngOnDestroy(): void {
    this.password = '';
    this.confirmation = '';
  }
}
