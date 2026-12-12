import { getDbDateStr } from '../../util/get-db-date-str';

/** Days after studying when a note is due for review (spaced repetition). */
export const REVIEW_INTERVALS_DAYS = [1, 3, 7, 14, 30] as const;

const MARKER_RE = /<!--\s*revisoes:(\d{4}-\d{2}-\d{2})\s*-->/;

/** Calendar days (YYYY-MM-DD) of the reviews, counted from `start`. */
export const reviewDays = (
  start: Date,
  intervals: readonly number[] = REVIEW_INTERVALS_DAYS,
): string[] =>
  intervals.map((n) => {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + n);
    return getDbDateStr(d);
  });

export const hasReviewMarker = (content: string): boolean => MARKER_RE.test(content);

/** Adds the marker that says reviews were scheduled, so they are not made twice. */
export const withReviewMarker = (content: string, day: string): string =>
  `${(content || '').replace(/\s*$/, '')}\n\n<!-- revisoes:${day} -->\n`;
