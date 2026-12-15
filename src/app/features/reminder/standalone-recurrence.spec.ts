import { advanceReminderSeries, nextOccurrence, ReminderRecurrence, ReminderSeries, isRecurrenceDeliveryAllowed } from './standalone-recurrence';

const at = (s: string): number => Date.parse(s);
const defaults: ReminderRecurrence = { unit: 'day', interval: 1, basis: 'schedule', weekdays: [], end: { kind: 'never' } };
const series = (anchor: string, rule: Partial<ReminderRecurrence> = {}, timeZone = 'UTC', count = 0): ReminderSeries => ({
  id: 'series', title: 'Water', activeId: null, anchorAt: at(anchor), timeZone, count, rule: { ...defaults, ...rule },
});
const next = (s: ReminderSeries, lower: string): number | undefined => nextOccurrence(s, at(lower))?.scheduledAt;

describe('Standalone recurrence', () => {
  it('jumps over years offline for a minute interval', () => {
    const s = series('2020-01-01T07:00:00Z', { unit: 'minute', interval: 15 });
    expect(next(s, '2026-12-15T07:01:00Z')).toBe(at('2026-12-15T07:15:00Z'));
  });
  it('handles custom hours and an active daytime window', () => {
    const s = series('2026-12-14T07:00:00-03:00', { unit: 'hour', interval: 2, window: { start: 420, end: 1260 } }, 'America/Fortaleza');
    expect(next(s, '2026-12-14T20:00:00-03:00')).toBe(at('2026-12-15T07:00:00-03:00'));
  });
  it('supports multiple weekdays in alternate weeks', () => {
    const s = series('2026-12-14T07:00:00Z', { unit: 'week', interval: 2, weekdays: [1, 3, 5] });
    expect(next(s, '2026-12-14T07:00:00.001Z')).toBe(at('2026-12-16T07:00:00Z'));
    expect(next(s, '2026-12-18T07:00:00.001Z')).toBe(at('2026-12-28T07:00:00Z'));
  });
  it('clamps short months without permanently changing the original day', () => {
    const s = series('2024-01-31T09:00:00Z', { unit: 'month' });
    expect(next(s, '2024-02-01T00:00:00Z')).toBe(at('2024-02-29T09:00:00Z'));
    expect(next(s, '2024-03-01T00:00:00Z')).toBe(at('2024-03-31T09:00:00Z'));
  });
  it('preserves the leap-day anchor for yearly recurrence', () => {
    const s = series('2024-02-29T09:00:00Z', { unit: 'year' });
    expect(next(s, '2025-01-01T00:00:00Z')).toBe(at('2025-02-28T09:00:00Z'));
    expect(next(s, '2028-01-01T00:00:00Z')).toBe(at('2028-02-29T09:00:00Z'));
  });
  it('keeps local wall time across DST and shifts nonexistent times forward', () => {
    const s = series('2026-03-07T02:30:00-05:00', {}, 'America/New_York');
    expect(next(s, '2026-03-08T00:00:00Z')).toBe(at('2026-03-08T03:30:00-04:00'));
    expect(next(s, '2026-03-09T00:00:00Z')).toBe(at('2026-03-09T02:30:00-04:00'));
  });
  it('chooses the earlier offset in a repeated local hour', () => {
    const s = series('2026-10-31T01:30:00-04:00', {}, 'America/New_York');
    expect(next(s, '2026-11-01T00:00:00Z')).toBe(at('2026-11-01T01:30:00-04:00'));
  });
  it('delays a quiet occurrence without moving its scheduled instant', () => {
    const s = series('2026-12-14T23:00:00Z', { silence: { start: 1320, end: 420, behavior: 'delay' } });
    expect(nextOccurrence(s, s.anchorAt)).toEqual({ scheduledAt: s.anchorAt, alertAt: at('2026-12-15T07:00:00Z') });
    expect(isRecurrenceDeliveryAllowed(s, at('2026-12-15T06:59:00Z'))).toBeFalse();
    expect(isRecurrenceDeliveryAllowed(s, at('2026-12-15T07:00:00Z'))).toBeTrue();
  });
  it('skips quiet slots and preserves the underlying interval', () => {
    const s = series('2026-12-14T21:00:00Z', { unit: 'hour', interval: 2, silence: { start: 1320, end: 420, behavior: 'skip' } });
    expect(next(s, '2026-12-14T22:00:00Z')).toBe(at('2026-12-15T07:00:00Z'));
  });
  it('stops at the count limit or inclusive end date', () => {
    const s = series('2026-12-14T07:00:00Z', { end: { kind: 'count', count: 2 } }, 'UTC', 2);
    expect(nextOccurrence(s, s.anchorAt)).toBeNull();
    const date = series('2026-12-14T07:00:00Z', { end: { kind: 'date', at: at('2026-12-15T07:00:00Z') } });
    expect(next(date, '2026-12-15T07:00:00Z')).toBe(at('2026-12-15T07:00:00Z'));
    expect(nextOccurrence(date, at('2026-12-15T07:00:00.001Z'))).toBeNull();
  });
  it('uses the actual late confirmation as the 90-day anchor', () => {
    const s = series('2026-12-14T07:00:00Z', { interval: 90, basis: 'confirmation' });
    const confirmed = advanceReminderSeries(s, 'confirmed', at('2026-12-17T07:00:00Z'));
    expect(nextOccurrence(confirmed, confirmed.anchorAt + 1)?.scheduledAt).toBe(at('2027-03-17T07:00:00Z'));
    const dismissed = advanceReminderSeries(s, 'dismissed', at('2026-12-17T07:00:00Z'));
    expect(nextOccurrence(dismissed, at('2026-12-17T07:00:00.001Z'))?.scheduledAt).toBe(at('2027-03-14T07:00:00Z'));
  });
  it('keeps a confirmation anchor outside the delivery window without blocking progression', () => {
    const s = series('2026-12-14T07:00:00Z', { basis: 'confirmation', window: { start: 420, end: 1260 } });
    const updated = advanceReminderSeries(s, 'confirmed', at('2026-12-14T22:00:00Z'));
    expect(nextOccurrence(updated, updated.anchorAt + 1)).toEqual({ scheduledAt: at('2026-12-15T22:00:00Z'), alertAt: at('2026-12-16T07:00:00Z') });
  });
  it('rejects invalid intervals and impossible windows', () => {
    const s = series('2026-12-14T07:00:00Z', { interval: 0 });
    expect(() => nextOccurrence(s, s.anchorAt)).toThrow();
    const w = series('2026-12-14T07:00:00Z', { window: { start: 600, end: 500 } });
    expect(() => nextOccurrence(w, w.anchorAt)).toThrow();
  });
});
