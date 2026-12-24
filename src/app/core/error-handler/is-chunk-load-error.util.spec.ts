import { isChunkLoadError } from './is-chunk-load-error.util';

describe('isChunkLoadError()', () => {
  [
    'NG0750',
    'NG0750: Loading dependencies for `@defer` block failed',
    'Failed to fetch dynamically imported module: https://x.dev/chunk-A.js',
    'error loading dynamically imported module: https://x.dev/chunk-A.js',
    'Importing a module script failed.',
    "'text/html' is not a valid JavaScript MIME type.",
  ].forEach((msg) => {
    it(`should detect "${msg}"`, () => {
      expect(isChunkLoadError(new Error(msg))).toBe(true);
    });
  });

  ['NG07501', 'NG0100', 'Failed to fetch', 'undefined is not an object'].forEach(
    (msg) => {
      it(`should ignore "${msg}"`, () => {
        expect(isChunkLoadError(new Error(msg))).toBe(false);
      });
    },
  );

  it('should cope with empty values', () => {
    expect(isChunkLoadError(undefined)).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });
});
