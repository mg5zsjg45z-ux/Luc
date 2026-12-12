import {
  decideWebCleanup,
  WEB_CACHE_SIZE_LIMIT_BYTES,
  WebCleanupInput,
} from './web-cache-policy';

describe('decideWebCleanup (web cleanup rules)', () => {
  const MIN = 60 * 1000;
  const base: WebCleanupInput = {
    isWeb: true,
    isSyncEnabled: true,
    idleMs: 0,
    idleMinutes: 5,
    isEverythingUploaded: true,
    usageBytes: 1024,
  };
  const d = (o: Partial<WebCleanupInput>): string => decideWebCleanup({ ...base, ...o });

  it('does nothing while the user is active and storage is small', () => {
    expect(d({})).toBe('NONE');
  });

  it('wipes everything after the idle time when all is uploaded', () => {
    expect(d({ idleMs: 6 * MIN })).toBe('WIPE_ALL');
  });

  it('NEVER cleans anything while an upload is pending', () => {
    expect(d({ idleMs: 60 * MIN, isEverythingUploaded: false })).toBe('NONE');
    expect(
      d({
        isEverythingUploaded: false,
        usageBytes: WEB_CACHE_SIZE_LIMIT_BYTES * 10,
      }),
    ).toBe('NONE');
  });

  it('never cleans when sync is off or in the desktop app', () => {
    expect(d({ idleMs: 60 * MIN, isSyncEnabled: false })).toBe('NONE');
    expect(d({ idleMs: 60 * MIN, isWeb: false })).toBe('NONE');
  });

  it('clears only caches when storage is large and the user is active', () => {
    expect(d({ usageBytes: WEB_CACHE_SIZE_LIMIT_BYTES + 1 })).toBe('CLEAR_CACHES_ONLY');
  });

  it('does not clean by size when the browser cannot tell the usage', () => {
    expect(d({ usageBytes: null })).toBe('NONE');
  });
});
