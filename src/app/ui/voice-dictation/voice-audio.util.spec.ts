import { encodeWav16, normalizePeak, trimSilence } from './voice-audio.util';

const tone = (n: number, amp: number): Float32Array =>
  Float32Array.from({ length: n }, (_, i) => amp * Math.sin(i / 10));

describe('voice-audio.util', () => {
  it('returns null for pure silence', () => {
    expect(trimSilence(new Float32Array(16000))).toBeNull();
  });

  it('cuts leading and trailing silence but keeps the speech', () => {
    const silence = new Float32Array(16000);
    const speech = tone(8000, 0.3);
    const totalLen = silence.length * 2;
    const all = new Float32Array(totalLen + speech.length);
    all.set(silence, 0);
    all.set(speech, silence.length);
    const out = trimSilence(all)!;
    expect(out.length).toBeLessThan(all.length / 2);
    expect(out.length).toBeGreaterThanOrEqual(speech.length);
  });

  it('boosts quiet audio to ~0.9 peak without clipping', () => {
    const out = normalizePeak(tone(1000, 0.05));
    const peak = Math.max(...Array.from(out).map(Math.abs));
    expect(peak).toBeGreaterThan(0.85);
    expect(peak).toBeLessThanOrEqual(0.9001);
  });

  it('encodes a valid 16 kHz mono 16-bit WAV header', () => {
    const wav = encodeWav16(tone(160, 0.5));
    const v = new DataView(wav.buffer);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe('WAVE');
    expect(v.getUint32(24, true)).toBe(16000);
    expect(v.getUint16(22, true)).toBe(1);
    expect(v.getUint16(34, true)).toBe(16);
    const dataBytes = 160 * 2;
    expect(wav.length).toBe(44 + dataBytes);
  });
});
