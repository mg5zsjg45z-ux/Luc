import { ChangeDetectionStrategy, Component, inject, output } from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { MatTooltip } from '@angular/material/tooltip';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../t.const';
import { VoiceDictationService } from './voice-dictation.service';

/** Microphone button: click to start dictating, click again to stop and insert the text. */
@Component({
  selector: 'voice-mic-button',
  imports: [MatIconButton, MatIcon, MatTooltip, MatProgressSpinner, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (voice.isAvailable) {
      @let label =
        voice.isRecording()
          ? (T.F.VOICE.MIC_STOP | translate)
          : voice.state() === 'transcribing'
            ? (T.F.VOICE.TRANSCRIBING | translate)
            : voice.state() === 'downloading'
              ? (T.F.VOICE.DOWNLOAD_PROGRESS | translate: { pct: voice.downloadPct() })
              : (T.F.VOICE.MIC_START | translate);
      <button
        mat-icon-button
        type="button"
        class="voice-mic-btn"
        [class.recording]="voice.isRecording()"
        [disabled]="voice.state() === 'transcribing' || voice.state() === 'downloading'"
        [attr.aria-pressed]="voice.isRecording()"
        [attr.aria-label]="label"
        [matTooltip]="label"
        matTooltipPosition="above"
        (click)="onClick()"
      >
        @if (voice.state() === 'transcribing' || voice.state() === 'downloading') {
          <mat-spinner
            diameter="20"
            mode="indeterminate"
          ></mat-spinner>
        } @else {
          <mat-icon>{{ voice.isRecording() ? 'stop' : 'mic' }}</mat-icon>
        }
      </button>
    }
  `,
  styles: `
    .voice-mic-btn.recording {
      color: var(--c-warn, #e53935);
      animation: voice-pulse 1.2s ease-in-out infinite;
    }
    @keyframes voice-pulse {
      50% {
        opacity: 0.45;
      }
    }
  `,
})
export class VoiceMicButtonComponent {
  readonly voice = inject(VoiceDictationService);
  readonly T: typeof T = T;

  /** Text transcribed from the recording. */
  readonly transcribed = output<string>();

  async onClick(): Promise<void> {
    const text = await this.voice.toggle();
    if (text) this.transcribed.emit(text);
  }
}
