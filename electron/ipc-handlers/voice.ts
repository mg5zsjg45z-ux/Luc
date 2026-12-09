import { ipcMain } from 'electron';
import { IPC } from '../shared-with-frontend/ipc-events.const';
import { assertMainFrameSender } from '../ipc-sender-guard';
import {
  downloadVoiceAssets,
  getVoiceStatus,
  transcribeWav,
} from '../voice/voice-whisper';
import { VoiceTranscribeRequest } from '../shared-with-frontend/voice.model';

export const initVoiceIpc = (): void => {
  ipcMain.handle(IPC.VOICE_STATUS, (ev, modelId: unknown) => {
    assertMainFrameSender(ev);
    return getVoiceStatus(modelId);
  });

  ipcMain.handle(IPC.VOICE_DOWNLOAD, async (ev, modelId: unknown) => {
    assertMainFrameSender(ev);
    await downloadVoiceAssets(modelId, (progress) => {
      if (!ev.sender.isDestroyed()) {
        ev.sender.send(IPC.VOICE_DOWNLOAD_PROGRESS, progress);
      }
    });
  });

  ipcMain.handle(IPC.VOICE_TRANSCRIBE, (ev, req: VoiceTranscribeRequest) => {
    assertMainFrameSender(ev);
    return transcribeWav(req);
  });
};
