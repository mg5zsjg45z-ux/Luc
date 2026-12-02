import {
  ChangeDetectionStrategy,
  Component,
  effect,
  ElementRef,
  inject,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../t.const';
import { AppLockService } from './app-lock.service';
import { LucClosePromptService } from './luc-close-prompt.service';
import { WebAutoWipeService } from './web-auto-wipe.service';

@Component({
  selector: 'app-lock-overlay',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, MatButton, MatIcon, TranslatePipe],
  template: `
    @if (appLock.isLocked()) {
      <div class="app-lock-overlay">
        <form
          class="box"
          (ngSubmit)="submit()"
        >
          <mat-icon class="icon">lock</mat-icon>
          <h2>{{ T.F.APP_LOCK.TITLE | translate }}</h2>
          <input
            #pinInput
            type="password"
            name="pin"
            autocomplete="off"
            [attr.aria-label]="T.F.APP_LOCK.L_PIN | translate"
            [placeholder]="T.F.APP_LOCK.L_PIN | translate"
            [(ngModel)]="pin"
          />
          @if (isWrong()) {
            <div class="error">{{ T.F.APP_LOCK.WRONG_PIN | translate }}</div>
          }
          <button
            mat-flat-button
            color="primary"
            type="submit"
          >
            {{ T.F.APP_LOCK.UNLOCK | translate }}
          </button>
        </form>
      </div>
    }
  `,
  styles: `
    .app-lock-overlay {
      position: fixed;
      inset: 0;
      z-index: 100000;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--bg);
    }
    .box {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
      width: 280px;
    }
    .icon {
      font-size: 48px;
      width: 48px;
      height: 48px;
    }
    input {
      width: 100%;
      padding: 10px;
      font-size: 18px;
      text-align: center;
    }
    .error {
      color: var(--c-warn);
    }
  `,
})
export class AppLockOverlayComponent implements OnInit {
  readonly appLock = inject(AppLockService);
  private _lucClosePrompt = inject(LucClosePromptService);
  private _webAutoWipe = inject(WebAutoWipeService);
  readonly T = T;
  readonly pinInput = viewChild<ElementRef<HTMLInputElement>>('pinInput');
  readonly isWrong = signal(false);
  pin = '';

  constructor() {
    effect(() => {
      this.pinInput()?.nativeElement.focus();
    });
  }

  ngOnInit(): void {
    this.appLock.init();
    this._webAutoWipe.init();
    // Luc: quit prompt lives here too, since this is always in the app root.
    this._lucClosePrompt.init();
  }

  async submit(): Promise<void> {
    const isOk = await this.appLock.unlock(this.pin);
    this.isWrong.set(!isOk);
    this.pin = '';
  }
}
