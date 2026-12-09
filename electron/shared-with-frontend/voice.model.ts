/** Luc: offline voice dictation (whisper.cpp). Shared by Electron and Angular. */

export type VoiceModelId = 'fast' | 'precise';

export interface VoiceStatus {
  /** whisper.cpp ships a Windows build only. */
  supported: boolean;
  engineReady: boolean;
  modelReady: boolean;
  modelId: VoiceModelId;
  /** Download size still missing, in MB (0 when everything is installed). */
  missingMb: number;
}

export interface VoiceDownloadProgress {
  /** 'engine' | 'model' */
  part: 'engine' | 'model';
  receivedBytes: number;
  totalBytes: number;
}

export interface VoiceTranscribeRequest {
  /** 16 kHz, mono, 16-bit PCM WAV file. */
  wav: Uint8Array;
  modelId?: VoiceModelId;
  /** Optional vocabulary hint (names, terms) passed as whisper's initial prompt. */
  prompt?: string;
}

export interface VoiceTranscribeResult {
  ok: boolean;
  text: string;
  error?: string;
}
