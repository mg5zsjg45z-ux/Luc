import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../t.const';
import { AppLockService } from './app-lock.service';
import { SnackService } from '../../core/snack/snack.service';

const MIN_PIN_LENGTH = 4;

@Component({
  selector: 'app-lock-settings',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, MatButton, TranslatePipe],
  template: `
    <h3>{{ T.F.APP_LOCK.SETTINGS_TITLE | translate }}</h3>
    <p>{{ T.F.APP_LOCK.SETTINGS_HINT | translate }}</p>
    <form
      class="row"
      (ngSubmit)="save()"
    >
      @if (appLock.isEnabled()) {
        <input
          type="password"
          name="currentPin"
          autocomplete="off"
          [placeholder]="T.F.APP_LOCK.L_CURRENT_PIN | translate"
          [(ngModel)]="currentPin"
        />
      }
      <input
        type="password"
        name="newPin"
        autocomplete="new-password"
        [placeholder]="T.F.APP_LOCK.L_NEW_PIN | translate"
        [(ngModel)]="newPin"
      />
      <label>
        {{ T.F.APP_LOCK.L_IDLE_MINUTES | translate }}
        <input
          type="number"
          name="idle"
          min="0"
          [(ngModel)]="idleMinutes"
        />
      </label>
      <button
        mat-flat-button
        color="primary"
        type="submit"
      >
        {{ T.F.APP_LOCK.SAVE | translate }}
      </button>
      @if (appLock.isEnabled()) {
        <button
          mat-button
          type="button"
          (click)="remove()"
        >
          {{ T.F.APP_LOCK.REMOVE | translate }}
        </button>
        <button
          mat-button
          type="button"
          (click)="appLock.lock()"
        >
          {{ T.F.APP_LOCK.LOCK_NOW | translate }}
        </button>
      }
    </form>
  `,
  styles: `
    :host {
      display: block;
      padding-bottom: 16px;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    input[type='number'] {
      width: 64px;
      margin-left: 4px;
    }
  `,
})
export class AppLockSettingsComponent {
  readonly appLock = inject(AppLockService);
  private _snackService = inject(SnackService);
  readonly T = T;
  currentPin = '';
  newPin = '';
  idleMinutes = this.appLock.idleMinutes();
  readonly isBusy = signal(false);

  async save(): Promise<void> {
    const idle = Math.max(0, Math.round(Number(this.idleMinutes) || 0));
    if (this.appLock.isEnabled() && !(await this.appLock.verify(this.currentPin))) {
      this._snack('ERROR', T.F.APP_LOCK.WRONG_PIN);
      return;
    }
    if (this.newPin) {
      if (this.newPin.length < MIN_PIN_LENGTH) {
        this._snack('ERROR', T.F.APP_LOCK.PIN_TOO_SHORT);
        return;
      }
      await this.appLock.setPin(this.newPin, idle);
    } else if (this.appLock.isEnabled()) {
      this.appLock.setIdleMinutes(idle);
    } else {
      this._snack('ERROR', T.F.APP_LOCK.PIN_TOO_SHORT);
      return;
    }
    this.currentPin = '';
    this.newPin = '';
    this._snack('SUCCESS', T.F.APP_LOCK.SAVED);
  }

  async remove(): Promise<void> {
    const isOk = await this.appLock.removePin(this.currentPin);
    this.currentPin = '';
    this._snack(
      isOk ? 'SUCCESS' : 'ERROR',
      isOk ? T.F.APP_LOCK.REMOVED : T.F.APP_LOCK.WRONG_PIN,
    );
  }

  private _snack(type: 'SUCCESS' | 'ERROR', msg: string): void {
    this._snackService.open({ type, msg });
  }
}
