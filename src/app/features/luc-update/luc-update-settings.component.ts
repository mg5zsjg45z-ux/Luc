import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';
import { IS_ELECTRON } from '../../app.constants';
import { T } from '../../t.const';
import { LucWebUpdateService } from './luc-web-update.service';

type UpdateUiState =
  | 'idle'
  | 'checking'
  | 'uptodate'
  | 'available'
  | 'installing'
  | 'ready'
  | 'unsupported'
  | 'error';

/** Luc: settings tab to look for a newer Luc and install it without a manual download. */
@Component({
  selector: 'luc-update-settings',
  templateUrl: './luc-update-settings.component.html',
  styleUrls: ['./luc-update-settings.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButton, MatIcon, TranslatePipe],
})
export class LucUpdateSettingsComponent {
  readonly T = T;
  readonly isElectron = IS_ELECTRON;
  readonly state = signal<UpdateUiState>('idle');
  private _webUpdate = inject(LucWebUpdateService);

  async check(): Promise<void> {
    if (!window.ea) {
      await this._checkWeb();
      return;
    }
    if (!window.ea?.lucUpdateCheck) {
      this.state.set('unsupported');
      return;
    }
    this.state.set('checking');
    try {
      const res = await window.ea.lucUpdateCheck();
      this.state.set(res.state);
    } catch {
      this.state.set('error');
    }
  }

  private async _checkWeb(): Promise<void> {
    if (!this._webUpdate.isSupported) {
      this.state.set('unsupported');
      return;
    }
    this.state.set('checking');
    try {
      this.state.set((await this._webUpdate.check()) ? 'available' : 'uptodate');
    } catch {
      this.state.set('error');
    }
  }

  async install(): Promise<void> {
    this.state.set('installing');
    if (!window.ea) {
      try {
        await this._webUpdate.applyAndReload();
      } catch {
        this.state.set('error');
      }
      return;
    }
    try {
      // On success Luc closes by itself; only a failure comes back here.
      if (!(await window.ea.lucUpdateInstall())) {
        this.state.set('error');
      } else {
        // Still here = the person cancelled the close: keep "ready" and allow another try.
        this.state.set('ready');
      }
    } catch {
      this.state.set('error');
    }
  }
}
