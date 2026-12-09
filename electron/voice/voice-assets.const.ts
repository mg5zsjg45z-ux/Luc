import { VoiceModelId } from '../shared-with-frontend/voice.model';

/**
 * Pinned downloads for offline dictation. Nothing is bundled in the installer:
 * the engine (~4 MB) and the speech model are fetched once, on the user's
 * request, and checked against these SHA-256 hashes before use.
 */
export const VOICE_ENGINE = {
  url: 'https://github.com/ggml-org/whisper.cpp/releases/download/v1.8.4/whisper-bin-x64.zip',
  sha256: '74f973345cb52ef5ba3ec9e7e7af8e48cc8c71722d1528603b80588a11f82e3e',
  sizeBytes: 4078768,
  // Files copied out of the zip's Release/ folder.
  files: ['whisper-cli.exe', 'whisper.dll', 'ggml.dll', 'ggml-base.dll', 'ggml-cpu.dll'],
} as const;

export const VOICE_MODELS: Readonly<
  Record<VoiceModelId, { file: string; url: string; sha256: string; sizeBytes: number }>
> = {
  fast: {
    file: 'ggml-base-q5_1.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin',
    sha256: '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898',
    sizeBytes: 59707625,
  },
  precise: {
    file: 'ggml-small-q5_1.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin',
    sha256: 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb',
    sizeBytes: 190085487,
  },
};

export const DEFAULT_VOICE_MODEL: VoiceModelId = 'precise';
export const VOICE_MAX_WAV_BYTES = 20 * 1024 * 1024;
export const VOICE_MAX_PROMPT_CHARS = 600;
export const VOICE_TRANSCRIBE_TIMEOUT_MS = 180_000;
