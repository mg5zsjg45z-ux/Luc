/** Device-local series definition. Only one unfinished occurrence is materialized. */
export type RecurrenceUnit = 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year';
export type RecurrenceEnd = { kind: 'never' } | { kind: 'date'; at: number } | { kind: 'count'; count: number };
export interface ReminderRecurrence {
  readonly unit: RecurrenceUnit;
  readonly interval: number;
  readonly basis: 'schedule' | 'confirmation';
  /** ISO weekdays: Monday=1, Sunday=7. Empty means unrestricted. */
  readonly weekdays: readonly number[];
  /** Minutes since local midnight; end is exclusive. */
  readonly window?: { start: number; end: number };
  readonly silence?: { start: number; end: number; behavior: 'skip' | 'delay' };
  readonly end: RecurrenceEnd;
}
export interface ReminderSeries {
  readonly id: string;
  readonly title: string;
  readonly timeZone: string;
  readonly anchorAt: number;
  readonly rule: ReminderRecurrence;
  readonly activeId: string | null;
  readonly count: number;
}
export interface OccurrenceTime {
  scheduledAt: number;
  alertAt: number;
}
const MIN = 60000;
const DAY = 86400000;
const MAX_STEPS = 1000;
const units: readonly RecurrenceUnit[] = ['minute', 'hour', 'day', 'week', 'month', 'year'];
const formatters = new Map<string, Intl.DateTimeFormat>();
const wall = (at: number, zone: string): number => {
  let formatter = formatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone, calendar: 'gregory', numberingSystem: 'latn', hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit',
      minute: '2-digit', second: '2-digit',
    });
    formatters.set(zone, formatter);
  }
  const parts = Object.fromEntries(formatter.formatToParts(at).map((p) => [p.type, Number(p.value)]));
  const date = new Date(0);
  date.setUTCFullYear(parts.year, parts.month - 1, parts.day);
  date.setUTCHours(parts.hour, parts.minute, parts.second, ((at % 1000) + 1000) % 1000);
  return date.getTime();
};
/** Compatible DST resolution: earlier instant in a fold, move forward through a gap. */
const instant = (local: number, zone: string): number => {
  const offsets = new Set([-2, -1, 0, 1, 2].map((d) => wall(local + d * DAY, zone) - (local + d * DAY)));
  const candidates = [...offsets].map((offset) => local - offset);
  const exact = candidates.filter((at) => wall(at, zone) === local);
  if (exact.length) return Math.min(...exact);
  const later = candidates.filter((at) => wall(at, zone) > local).sort((a, b) => wall(a, zone) - wall(b, zone));
  if (!later.length) throw new RangeError('Cannot resolve local time');
  return later[0];
};
const midnight = (at: number): number => Math.floor(at / DAY) * DAY;
const weekday = (local: number): number => new Date(local).getUTCDay() || 7;
const minute = (local: number): number => Math.floor((local - midnight(local)) / MIN);
const validMinute = (n: number): boolean => Number.isInteger(n) && n >= 0 && n < 1440;
export const validateRecurrence = (rule: ReminderRecurrence): void => {
  if (!units.includes(rule.unit) || !Number.isSafeInteger(rule.interval) || rule.interval < 1 || rule.interval > 10000 ||
      !['schedule', 'confirmation'].includes(rule.basis) ||
      rule.weekdays.some((n) => !Number.isInteger(n) || n < 1 || n > 7) ||
      new Set(rule.weekdays).size !== rule.weekdays.length ||
      (rule.window && (!validMinute(rule.window.start) || !Number.isInteger(rule.window.end) || rule.window.end > 1440 || rule.window.end <= rule.window.start)) ||
      (rule.silence && (!validMinute(rule.silence.start) || !validMinute(rule.silence.end) || rule.silence.start === rule.silence.end || !['skip', 'delay'].includes(rule.silence.behavior))) ||
      !['never', 'date', 'count'].includes(rule.end.kind) ||
      (rule.end.kind === 'count' && (!Number.isSafeInteger(rule.end.count) || rule.end.count < 1)) ||
      (rule.end.kind === 'date' && (!Number.isSafeInteger(rule.end.at) || !Number.isFinite(new Date(rule.end.at).getTime())))) {
    throw new RangeError('Invalid recurrence');
  }
};
const calendarMonth = (anchor: number, months: number): number => {
  const original = new Date(anchor);
  const date = new Date(anchor);
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months + 1, 0);
  const last = date.getUTCDate();
  date.setUTCDate(Math.min(original.getUTCDate(), last));
  return date.getTime();
};
/** First raw slot >= lower, retaining original calendar day across short months. */
const rawSlot = (rule: ReminderRecurrence, anchor: number, zone: string, lower: number): number => {
  if (rule.unit === 'minute' || rule.unit === 'hour') {
    const step = rule.interval * MIN * (rule.unit === 'hour' ? 60 : 1);
    return anchor + Math.max(0, Math.ceil((lower - anchor) / step)) * step;
  }
  const a = wall(anchor, zone);
  const l = wall(Math.max(anchor, lower), zone);
  if (rule.unit === 'week' && rule.weekdays.length) {
    const weekStart = midnight(a) - (weekday(a) - 1) * DAY;
    const step = rule.interval * 7 * DAY;
    let block = Math.max(0, Math.floor((midnight(l) - weekStart) / step));
    for (let i = 0; i < 3; i++, block++) {
      for (const day of [...rule.weekdays].sort((x, y) => x - y)) {
        const candidate = weekStart + block * step + (day - 1) * DAY + a - midnight(a);
        const at = instant(candidate, zone);
        if (at >= anchor && at >= lower) return at;
      }
    }
    throw new RangeError('Cannot find weekly occurrence');
  }
  const monthStep = rule.interval * (rule.unit === 'year' ? 12 : 1);
  const dayStep = rule.interval * (rule.unit === 'week' ? 7 : 1) * DAY;
  const monthly = rule.unit === 'month' || rule.unit === 'year';
  const ad = new Date(a);
  const ld = new Date(l);
  const monthDiff = (ld.getUTCFullYear() - ad.getUTCFullYear()) * 12 + ld.getUTCMonth() - ad.getUTCMonth();
  let n = Math.max(0, Math.floor(monthly ? monthDiff / monthStep : (l - a) / dayStep) - 1);
  for (let i = 0; i < 5; i++, n++) {
    const at = n === 0 ? anchor : instant(monthly ? calendarMonth(a, n * monthStep) : a + n * dayStep, zone);
    if (at >= lower) return at;
  }
  throw new RangeError('Cannot find calendar occurrence');
};
const allowed = (local: number, rule: ReminderRecurrence): boolean =>
  (!rule.weekdays.length || rule.weekdays.includes(weekday(local))) &&
  (!rule.window || (minute(local) >= rule.window.start && minute(local) < rule.window.end));
const nextAllowed = (at: number, zone: string, rule: ReminderRecurrence): number => {
  const local = wall(at, zone);
  if (allowed(local, rule)) return at;
  for (let d = 0; d <= 7; d++) {
    const candidate = midnight(local) + d * DAY + (rule.window?.start ?? 0) * MIN;
    if (candidate > local && allowed(candidate, rule)) {
      const resolved = instant(candidate, zone);
      if (resolved > at) return resolved;
    }
  }
  throw new RangeError('No allowed time');
};
const silenceEnd = (at: number, zone: string, rule: ReminderRecurrence): number | null => {
  if (!rule.silence) return null;
  const local = wall(at, zone);
  const m = minute(local);
  const { start, end } = rule.silence;
  const inside = start < end ? m >= start && m < end : m >= start || m < end;
  if (!inside) return null;
  return instant(midnight(local) + (start > end && m >= start ? DAY : 0) + end * MIN, zone);
};
/** No catch-up flood: call with lower=now+1 after handling the one pending occurrence. */
export const nextOccurrence = (
  series: Pick<ReminderSeries, 'rule' | 'anchorAt' | 'timeZone' | 'count'>,
  lower: number,
): OccurrenceTime | null => {
  const { rule, anchorAt, timeZone, count } = series;
  validateRecurrence(rule);
  if (rule.end.kind === 'count' && count >= rule.end.count) return null;
  let cursor = Math.max(lower, anchorAt);
  for (let i = 0; i < MAX_STEPS; i++) {
    if (rule.end.kind === 'date' && cursor > rule.end.at) return null;
    const scheduledAt = rawSlot(rule, anchorAt, timeZone, cursor);
    if (!Number.isSafeInteger(scheduledAt) || !Number.isFinite(new Date(scheduledAt).getTime())) throw new RangeError('Occurrence outside date range');
    if (rule.end.kind === 'date' && scheduledAt > rule.end.at) return null;
    let delivery = scheduledAt;
    if (!allowed(wall(scheduledAt, timeZone), rule)) {
      const permitted = nextAllowed(scheduledAt, timeZone, rule);
      // Frequent fixed-time schedules skip unavailable slots. A confirmation-based
      // calendar schedule may have been acknowledged outside its allowed window;
      // keep the real confirmation anchor and defer that occurrence instead.
      if (rule.basis === 'confirmation' && rule.unit !== 'minute' && rule.unit !== 'hour') {
        delivery = permitted;
      } else {
        cursor = Math.max(scheduledAt + 1, permitted);
        continue;
      }
    }
    if (rule.end.kind === 'date' && delivery > rule.end.at) return null;
    const quietUntil = silenceEnd(delivery, timeZone, rule);
    if (quietUntil === null) return { scheduledAt, alertAt: delivery };
    if (rule.silence?.behavior === 'skip' && delivery === scheduledAt) {
      cursor = Math.max(scheduledAt + 1, quietUntil);
      continue;
    }
    let alertAt = quietUntil;
    for (let d = 0; d < 14; d++) {
      alertAt = nextAllowed(alertAt, timeZone, rule);
      const end = silenceEnd(alertAt, timeZone, rule);
      if (end === null) {
        if (rule.end.kind === 'date' && alertAt > rule.end.at) return null;
        return { scheduledAt, alertAt };
      }
      alertAt = Math.max(alertAt + 1, end);
    }
    throw new RangeError('Silence covers allowed window');
  }
  throw new RangeError('No compatible recurrence slot');
};

/** A pending alert (including a snooze) may be shown in-app, but not delivered during quiet time. */
export const isRecurrenceDeliveryAllowed = (series: ReminderSeries, now: number): boolean =>
  allowed(wall(now, series.timeZone), series.rule) && silenceEnd(now, series.timeZone, series.rule) === null;

/** A dismissal advances the series without pretending that it was confirmed. */
export const advanceReminderSeries = (
  series: ReminderSeries,
  status: 'confirmed' | 'dismissed',
  resolvedAt: number,
): ReminderSeries => ({
  ...series,
  count: series.count + 1,
  activeId: null,
  anchorAt: status === 'confirmed' && series.rule.basis === 'confirmation'
    ? resolvedAt
    : series.anchorAt,
});
