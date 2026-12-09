/** Pure audio helpers for dictation: silence trimming, normalizing, WAV encoding. */

export const VOICE_SAMPLE_RATE = 16000;
const FRAME_MS = 30;
/** Frames quieter than this fraction of the loudest frame count as silence. */
const SILENCE_RATIO = 0.08;
/** Absolute floor so a silent recording is never "boosted" into noise. */
const MIN_SPEECH_RMS = 0.006;
const PAD_MS = 200;

const frameRms = (s: Float32Array, start: number, len: number): number => {
  let sum = 0;
  for (let i = start; i < start + len; i++) sum += s[i] * s[i];
  return Math.sqrt(sum / len);
};

/** Cuts leading/trailing silence. Returns null when no speech is detected. */
export const trimSilence = (
  samples: Float32Array,
  sampleRate: number = VOICE_SAMPLE_RATE,
): Float32Array | null => {
  const frame = Math.max(1, Math.round((sampleRate * FRAME_MS) / 1000));
  const nFrames = Math.floor(samples.length / frame);
  if (nFrames === 0) return null;
  const rms: number[] = [];
  let max = 0;
  for (let f = 0; f < nFrames; f++) {
    const r = frameRms(samples, f * frame, frame);
    rms.push(r);
    if (r > max) max = r;
  }
  if (max < MIN_SPEECH_RMS) return null;
  const threshold = Math.max(MIN_SPEECH_RMS, max * SILENCE_RATIO);
  const first = rms.findIndex((r) => r >= threshold);
  let last = rms.length - 1;
  while (last > first && rms[last] < threshold) last--;
  const pad = Math.round((sampleRate * PAD_MS) / 1000);
  const startIdx = first * frame;
  const endIdx = (last + 1) * frame;
  const from = Math.max(0, startIdx - pad);
  const to = Math.min(samples.length, endIdx + pad);
  return samples.slice(from, to);
};

/** Scales so the loudest sample reaches ~0.9 (gain capped, never attenuates much). */
export const normalizePeak = (samples: Float32Array): Float32Array => {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
  }
  if (peak < 1e-4) return samples;
  const gain = Math.min(20, 0.9 / peak);
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = samples[i] * gain;
  return out;
};

/** 16-bit PCM mono WAV file. */
export const encodeWav16 = (
  samples: Float32Array,
  sampleRate: number = VOICE_SAMPLE_RATE,
): Uint8Array => {
  const dataBytes = samples.length * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const v = new DataView(buf);
  const str = (o: number, t: string): void => {
    for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i));
  };
  str(0, 'RIFF');
  v.setUint32(4, 36 + dataBytes, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    const sampleOffset = i * 2;
    const offset = 44 + sampleOffset;
    v.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(buf);
};

/** Decodes a recorded blob to 16 kHz mono, trimmed + normalized WAV; null if silent. */
export const recordingToWav = async (blob: Blob): Promise<Uint8Array | null> => {
  const ctx = new AudioContext();
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
  } finally {
    void ctx.close();
  }
  const length = Math.max(1, Math.ceil(decoded.duration * VOICE_SAMPLE_RATE));
  const offline = new OfflineAudioContext(1, length, VOICE_SAMPLE_RATE);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination); // channels are down-mixed to mono
  src.start();
  const rendered = await offline.startRendering();
  const trimmed = trimSilence(rendered.getChannelData(0));
  if (!trimmed) return null;
  return encodeWav16(normalizePeak(trimmed));
};
