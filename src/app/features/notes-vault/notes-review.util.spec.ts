import { hasReviewMarker, reviewDays, withReviewMarker } from './notes-review.util';

describe('notes-review.util', () => {
  it('counts review days over month and year ends', () => {
    expect(reviewDays(new Date(2026, 11, 12))).toEqual([
      '2026-12-13',
      '2026-12-15',
      '2026-12-19',
      '2026-12-26',
      '2027-01-11',
    ]);
  });

  it('marks a note once', () => {
    const marked = withReviewMarker('# Aula\ntexto\n', '2026-12-12');
    expect(hasReviewMarker('# Aula')).toBe(false);
    expect(hasReviewMarker(marked)).toBe(true);
    expect(marked.startsWith('# Aula\ntexto\n\n<!-- revisoes:2026-12-12 -->')).toBe(true);
  });
});
