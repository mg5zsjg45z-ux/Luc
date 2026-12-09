import { computed, inject, Injectable, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { IPC } from '../../../../electron/shared-with-frontend/ipc-events.const';
import {
  VoiceDownloadProgress,
  VoiceModelId,
  VoiceStatus,
} from '../../../../electron/shared-with-frontend/voice.model';
import { IS_ELECTRON } from '../../app.constants';
import { Log } from '../../core/log';
import { SnackService } from '../../core/snack/snack.service';
import { T } from '../../t.const';
import { DialogConfirmComponent } from '../dialog-confirm/dialog-confirm.component';
import { recordingToWav } from './voice-audio.util';

export type VoiceDictationState = 'idle' | 'downloading' | 'recording' | 'transcribing';

/** Hard stop so a forgotten recording cannot run forever. */
const MAX_RECORDING_MS = 3 * 60 * 1000;
const MODEL_ID: VoiceModelId = 'precise';

/**
 * Offline voice dictation (whisper.cpp in the Electron main process).
 * The microphone is only opened while recording; audio never leaves the PC.
 */
@Injectable({ providedIn: 'root' })
export class VoiceDictationService {
  private readonly _dialog = inject(MatDialog);
  private readonly _snack = inject(SnackService);

  /** Dictation exists only in the desktop app on Windows. */
  readonly isAvailable = IS_ELECTRON && navigator.userAgent.includes('Windows');

  readonly state = signal<VoiceDictationState>('idle');
  readonly downloadPct = signal(0);
  readonly isRecording = computed(() => this.state() === 'recording');
  readonly isBusy = computed(() => this.state() !== 'idle');

  private _recorder: MediaRecorder | null = null;
  private _stream: MediaStream | null = null;
  private _chunks: Blob[] = [];
  private _stopTimer: ReturnType<typeof setTimeout> | undefined;
  private _resolveText: ((t: string) => void) | null = null;
  private _isProgressListening = false;

  /**
   * Starts recording. The returned promise resolves with the transcribed text
   * once recording has been stopped (by a second toggle() call or the time
   * limit), or with '' when nothing should be inserted.
   */
  async toggle(): Promise<string> {
    if (!this.isAvailable) return '';
    if (this.state() === 'recording') {
      // The text is delivered to the call that started the recording.
      await this._autoStop();
      return '';
    }
    if (this.state() !== 'idle') return '';

    const status = await window.ea.voiceStatus(MODEL_ID);
    if (!status.supported) return '';
    if (!status.engineReady || !status.modelReady) {
      if (!(await this._confirmAndDownload(status))) return '';
    }
    return this._startRecording();
  }

  private async _confirmAndDownload(status: VoiceStatus): Promise<boolean> {
    const ok = await firstValueFrom(
      this._dialog
        .open(DialogConfirmComponent, {
          restoreFocus: true,
          data: {
            title: T.F.VOICE.DOWNLOAD_TITLE,
            message: T.F.VOICE.DOWNLOAD_MSG,
            translateParams: { mb: status.missingMb },
            okTxt: T.F.VOICE.DOWNLOAD_BTN,
          },
        })
        .afterClosed(),
    );
    if (!ok) return false;

    this._listenToProgress();
    this.downloadPct.set(0);
    this.state.set('downloading');
    try {
      await window.ea.voiceDownload(MODEL_ID);
      this._snack.open({ type: 'SUCCESS', msg: T.F.VOICE.READY });
      return true;
    } catch (e) {
      Log.err('voice download failed', e);
      this._snack.open({ type: 'ERROR', msg: T.F.VOICE.DOWNLOAD_ERROR });
      return false;
    } finally {
      this.state.set('idle');
    }
  }

  private _listenToProgress(): void {
    if (this._isProgressListening) return;
    this._isProgressListening = true;
    window.ea.on(IPC.VOICE_DOWNLOAD_PROGRESS, (p) => {
      const { part, receivedBytes, totalBytes } = p as VoiceDownloadProgress;
      // Engine is tiny: fold both parts into one 0..100 bar (engine = first 5%).
      const frac = totalBytes > 0 ? Math.min(1, receivedBytes / totalBytes) : 0;
      const base = part === 'engine' ? 0 : 5;
      const span = part === 'engine' ? 5 : 95;
      const scaled = Math.round(frac * span);
      this.downloadPct.set(base + scaled);
    });
  }

  private async _startRecording(): Promise<string> {
    try {
      this._stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
    } catch (e) {
      Log.err('voice: microphone unavailable', e);
      this._snack.open({ type: 'ERROR', msg: T.F.VOICE.MIC_DENIED });
      return '';
    }
    this._chunks = [];
    this._recorder = new MediaRecorder(this._stream);
    this._recorder.ondataavailable = (ev): void => {
      if (ev.data.size > 0) this._chunks.push(ev.data);
    };
    this._recorder.start();
    this.state.set('recording');
    this._stopTimer = setTimeout(() => void this._autoStop(), MAX_RECORDING_MS);
    // Resolves when the user (or the timer) stops the recording.
    return new Promise<string>((resolve) => {
      this._resolveText = resolve;
    });
  }

  /** Stops, transcribes and hands the text to the pending toggle() call. */
  private async _autoStop(): Promise<void> {
    const text = await this._stopAndTranscribe();
    this._resolveText?.(text);
    this._resolveText = null;
  }

  private async _stopAndTranscribe(): Promise<string> {
    const recorder = this._recorder;
    if (!recorder) return '';
    clearTimeout(this._stopTimer);
    const stopped = new Promise<void>((resolve) => {
      recorder.onstop = (): void => resolve();
    });
    recorder.stop();
    await stopped;
    this._stream?.getTracks().forEach((t) => t.stop());
    this._stream = null;
    this._recorder = null;

    this.state.set('transcribing');
    try {
      const wav = await recordingToWav(
        new Blob(this._chunks, { type: recorder.mimeType }),
      );
      if (!wav) {
        this._snack.open({ type: 'WARNING', msg: T.F.VOICE.NOTHING_HEARD });
        return '';
      }
      const res = await window.ea.voiceTranscribe({ wav, modelId: MODEL_ID });
      if (!res.ok) {
        this._snack.open({ type: 'ERROR', msg: T.F.VOICE.TRANSCRIBE_ERROR });
        return '';
      }
      if (!res.text) {
        this._snack.open({ type: 'WARNING', msg: T.F.VOICE.NOTHING_HEARD });
      }
      return res.text;
    } catch (e) {
      Log.err('voice: transcribe failed', e);
      this._snack.open({ type: 'ERROR', msg: T.F.VOICE.TRANSCRIBE_ERROR });
      return '';
    } finally {
      this._chunks = [];
      this.state.set('idle');
    }
  }
}
