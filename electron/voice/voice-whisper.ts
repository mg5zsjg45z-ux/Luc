import { app } from 'electron';
import { execFile } from 'child_process';
import { createHash, randomUUID } from 'crypto';
import { createReadStream, createWriteStream, promises as fs } from 'fs';
import { cpus, tmpdir } from 'os';
import { join } from 'path';
import { pipeline } from 'stream/promises';
import { Readable } from 'stream';
import {
  VoiceDownloadProgress,
  VoiceModelId,
  VoiceStatus,
  VoiceTranscribeRequest,
  VoiceTranscribeResult,
} from '../shared-with-frontend/voice.model';
import {
  DEFAULT_VOICE_MODEL,
  VOICE_ENGINE,
  VOICE_MAX_PROMPT_CHARS,
  VOICE_MAX_WAV_BYTES,
  VOICE_MODELS,
  VOICE_TRANSCRIBE_TIMEOUT_MS,
} from './voice-assets.const';

const voiceDir = (): string => join(app.getPath('userData'), 'voice');
const engineDir = (): string => join(voiceDir(), 'engine');
const modelsDir = (): string => join(voiceDir(), 'models');
const engineExe = (): string => join(engineDir(), 'whisper-cli.exe');

const resolveModelId = (id: unknown): VoiceModelId =>
  id === 'fast' || id === 'precise' ? id : DEFAULT_VOICE_MODEL;

const exists = async (p: string): Promise<boolean> =>
  fs.access(p).then(
    () => true,
    () => false,
  );

const engineInstalled = async (): Promise<boolean> => {
  for (const f of VOICE_ENGINE.files) {
    if (!(await exists(join(engineDir(), f)))) return false;
  }
  return true;
};

export const getVoiceStatus = async (modelId?: unknown): Promise<VoiceStatus> => {
  const id = resolveModelId(modelId);
  const supported = process.platform === 'win32';
  const engineReady = supported && (await engineInstalled());
  const modelReady =
    supported && (await exists(join(modelsDir(), VOICE_MODELS[id].file)));
  const missingBytes =
    (engineReady ? 0 : VOICE_ENGINE.sizeBytes) +
    (modelReady ? 0 : VOICE_MODELS[id].sizeBytes);
  return {
    supported,
    engineReady,
    modelReady,
    modelId: id,
    missingMb: Math.ceil(missingBytes / 1024 / 1024),
  };
};

const sha256Of = async (file: string): Promise<string> => {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
};

const downloadVerified = async (
  url: string,
  sha256: string,
  destPart: string,
  onBytes: (received: number) => void,
): Promise<void> => {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok || !res.body) {
    throw new Error(`Download falhou (HTTP ${res.status})`);
  }
  let received = 0;
  const source = Readable.fromWeb(res.body as never);
  source.on('data', (chunk: Buffer) => {
    received += chunk.length;
    onBytes(received);
  });
  await pipeline(source, createWriteStream(destPart));
  if ((await sha256Of(destPart)) !== sha256) {
    await fs.rm(destPart, { force: true });
    throw new Error('O arquivo baixado não confere com o esperado (SHA-256).');
  }
};

const runFile = (file: string, args: string[], timeout: number): Promise<string> =>
  new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' },
      (err, stdout) => (err ? reject(err) : resolve(stdout)),
    );
  });

const extractEngineZip = async (zip: string, outDir: string): Promise<void> => {
  const tmp = join(voiceDir(), `extract-${randomUUID()}`);
  await fs.mkdir(tmp, { recursive: true });
  try {
    // bsdtar ships with Windows 10 1803+ and reads zip archives.
    const tarExe = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    await runFile(tarExe, ['-xf', zip, '-C', tmp], 120_000);
    await fs.mkdir(outDir, { recursive: true });
    for (const f of VOICE_ENGINE.files) {
      await fs.copyFile(join(tmp, 'Release', f), join(outDir, f));
    }
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
};

let downloadInFlight: Promise<void> | null = null;

/** Installs the engine and the chosen model (whatever is missing). */
export const downloadVoiceAssets = (
  modelId: unknown,
  onProgress: (p: VoiceDownloadProgress) => void,
): Promise<void> => {
  if (process.platform !== 'win32') {
    return Promise.reject(new Error('Ditado por voz só está disponível no Windows.'));
  }
  if (downloadInFlight) return downloadInFlight;
  const id = resolveModelId(modelId);
  downloadInFlight = (async () => {
    await fs.mkdir(modelsDir(), { recursive: true });
    if (!(await engineInstalled())) {
      const zipPart = join(voiceDir(), 'engine.zip.part');
      await downloadVerified(VOICE_ENGINE.url, VOICE_ENGINE.sha256, zipPart, (r) =>
        onProgress({
          part: 'engine',
          receivedBytes: r,
          totalBytes: VOICE_ENGINE.sizeBytes,
        }),
      );
      try {
        await extractEngineZip(zipPart, engineDir());
      } finally {
        await fs.rm(zipPart, { force: true });
      }
    }
    const model = VOICE_MODELS[id];
    const modelPath = join(modelsDir(), model.file);
    if (!(await exists(modelPath))) {
      const part = `${modelPath}.part`;
      await downloadVerified(model.url, model.sha256, part, (r) =>
        onProgress({ part: 'model', receivedBytes: r, totalBytes: model.sizeBytes }),
      );
      await fs.rename(part, modelPath);
    }
  })().finally(() => {
    downloadInFlight = null;
  });
  return downloadInFlight;
};

/** whisper prints "[BLANK_AUDIO]", "(música)" etc. for silence: treat as empty. */
export const cleanWhisperOutput = (raw: string): string => {
  const text = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (/^[[(*♪].*[\])*♪]$/.test(text) && !/\s.*\s.*\s.*\s/.test(text)) return '';
  return text;
};

export const transcribeWav = async (
  req: VoiceTranscribeRequest,
): Promise<VoiceTranscribeResult> => {
  if (process.platform !== 'win32') {
    return {
      ok: false,
      text: '',
      error: 'Ditado por voz só está disponível no Windows.',
    };
  }
  const wav = req && req.wav;
  if (!(wav instanceof Uint8Array) || wav.byteLength < 1000) {
    return { ok: false, text: '', error: 'Áudio vazio.' };
  }
  if (wav.byteLength > VOICE_MAX_WAV_BYTES) {
    return { ok: false, text: '', error: 'Áudio longo demais (máximo ~10 minutos).' };
  }
  const status = await getVoiceStatus(req.modelId);
  if (!status.engineReady || !status.modelReady) {
    return {
      ok: false,
      text: '',
      error: 'O reconhecimento de voz ainda não foi baixado.',
    };
  }
  const prompt =
    typeof req.prompt === 'string'
      ? req.prompt.slice(0, VOICE_MAX_PROMPT_CHARS).trim()
      : '';
  const wavPath = join(tmpdir(), `luc-voice-${randomUUID()}.wav`);
  await fs.writeFile(wavPath, wav);
  try {
    const args = [
      '-m',
      join(modelsDir(), VOICE_MODELS[status.modelId].file),
      '-f',
      wavPath,
      '-l',
      'pt',
      '-nt',
      '-np',
      '-t',
      String(Math.max(2, Math.min(6, cpus().length - 1))),
    ];
    if (prompt) args.push('--prompt', prompt);
    const out = await runFile(engineExe(), args, VOICE_TRANSCRIBE_TIMEOUT_MS);
    return { ok: true, text: cleanWhisperOutput(out) };
  } catch (e) {
    return { ok: false, text: '', error: 'Falha ao transcrever o áudio.' };
  } finally {
    await fs.rm(wavPath, { force: true });
  }
};
