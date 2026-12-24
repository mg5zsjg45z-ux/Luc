import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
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

const BLOCKED_EVENTS = [
  'keydown',
  'keypress',
  'keyup',
  'mousedown',
  'click',
  'paste',
] as const;

@Component({
  selector: 'app-lock-overlay',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, MatButton, MatIcon, TranslatePipe],
  template: `
    @if (appLock.isLocked()) {
      <!-- A native modal dialog makes everything behind it inert, open dialogs
           and menus included, so Tab, Enter and typing cannot reach the app. -->
      <dialog
        #dialog
        class="app-lock-overlay"
        closedby="none"
        [attr.aria-label]="T.F.APP_LOCK.TITLE | translate"
        (cancel)="$event.preventDefault()"
        (close)="show()"
        (keydown)="$event.stopPropagation()"
      >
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
      </dialog>
    }
  `,
  styles: `
    .app-lock-overlay {
      position: fixed;
      inset: 0;
      box-sizing: border-box;
      width: 100vw;
      height: 100vh;
      max-width: none;
      max-height: none;
      margin: 0;
      padding: 0;
      border: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      color: inherit;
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
  private _destroyRef = inject(DestroyRef);
  private readonly _dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  readonly pinInput = viewChild<ElementRef<HTMLInputElement>>('pinInput');
  readonly isWrong = signal(false);
  pin = '';

  constructor() {
    effect(() => {
      if (this._dialog()) this.show();
    });
  }

  show(): void {
    const el = this._dialog()?.nativeElement;
    if (el?.isConnected && !el.open) el.showModal();
    this.pinInput()?.nativeElement.focus();
  }

  /** While locked, shortcuts listening on the page never see a key or click. */
  private readonly _block = (ev: Event): void => {
    if (!this.appLock.isLocked()) return;
    const el = this._dialog()?.nativeElement;
    if (el && ev.target instanceof Node && el.contains(ev.target)) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    this.pinInput()?.nativeElement.focus();
  };

  ngOnInit(): void {
    this.appLock.init();
    // After init(), so the event that ends a long pause is already blocked.
    BLOCKED_EVENTS.forEach((ev) => window.addEventListener(ev, this._block, true));
    this._destroyRef.onDestroy(() =>
      BLOCKED_EVENTS.forEach((ev) => window.removeEventListener(ev, this._block, true)),
    );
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
