import { z } from 'zod';

/**
 * Pure logic of the read-only Muse integration: what the app pushes (the
 * digest) and how events and the "today" list are derived from it.
 */

export const MUSE_TIME_ZONE = 'America/Fortaleza';
export const MUSE_MAX_DIGEST_TASKS = 2000;
export const MUSE_TITLE_MAX_CHARS = 300;
/** A client that was offline longer than this does not get a flood of old alerts. */
export const MUSE_MAX_LOOKBACK_MS = 24 * 60 * 60 * 1000;
/**
 * Events are recomputed over a slightly older window each poll, so a task the
 * app pushed a minute after its reminder time is not lost. Muse de-duplicates
 * by the stable event id.
 */
export const MUSE_OVERLAP_MS = 10 * 60 * 1000;
/** Local hour at which an all-day task counts as "due today". */
export const MUSE_ALL_DAY_ALERT_HOUR = 8;
export const MUSE_MAX_EVENTS = 200;

export const MuseDigestTaskSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().max(2000),
  dueDay: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullish(),
  dueWithTime: z.number().int().positive().nullish(),
  remindAt: z.number().int().positive().nullish(),
  priority: z.enum(['high', 'medium', 'low']).nullish(),
});

export const MuseDigestSchema = z.object({
  tasks: z.array(MuseDigestTaskSchema).max(MUSE_MAX_DIGEST_TASKS),
});

export type MuseDigestTask = z.infer<typeof MuseDigestTaskSchema>;
export type MuseDigest = z.infer<typeof MuseDigestSchema>;

export interface MuseTaskJson {
  id: string;
  title: string;
  due_at: string | null;
  due_day: string | null;
  all_day: boolean;
  remind_at: string | null;
  priority: 'high' | 'medium' | 'low' | null;
}

export interface MuseEvent {
  id: string;
  type: 'task_reminder' | 'task_due_today';
  occurred_at: string;
  task: MuseTaskJson;
  message: string;
}

const partsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: MUSE_TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const localParts = (
  ms: number,
): { year: number; month: number; day: number; hour: number; minute: number } => {
  const get: Record<string, number> = {};
  for (const part of partsFormatter.formatToParts(new Date(ms))) {
    if (part.type !== 'literal') get[part.type] = Number(part.value);
  }
  return {
    year: get.year,
    month: get.month,
    day: get.day,
    hour: get.hour,
    minute: get.minute,
  };
};

const pad = (n: number): string => String(n).padStart(2, '0');

/** `YYYY-MM-DD` of the instant in America/Fortaleza. */
export const localDay = (ms: number): string => {
  const p = localParts(ms);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
};

const offsetString = (ms: number): string => {
  const p = localParts(ms);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  const offsetMin = Math.round((asUtc - Math.floor(ms / 60000) * 60000) / 60000);
  const sign = offsetMin < 0 ? '-' : '+';
  const abs = Math.abs(offsetMin);
  return `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
};

/** ISO 8601 with the America/Fortaleza offset, e.g. `2026-12-12T15:30:00-03:00`. */
export const toLocalIso = (ms: number): string => {
  const p = localParts(ms);
  const seconds = new Date(ms).getUTCSeconds();
  return (
    `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}:` +
    `${pad(seconds)}${offsetString(ms)}`
  );
};

const timeLabel = (ms: number): string => {
  const p = localParts(ms);
  return p.minute === 0 ? `${p.hour}h` : `${p.hour}h${pad(p.minute)}`;
};

/**
 * Instant of `hour`:00 local time on `day`. America/Fortaleza has no daylight
 * saving, but the offset is read from the zone anyway.
 */
export const localDayHourToMs = (day: string, hour: number): number => {
  const [y, m, d] = day.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, hour, 0, 0);
  const offset = offsetString(guess);
  const sign = offset.startsWith('-') ? -1 : 1;
  const offMs =
    sign * (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(4, 6))) * 60000;
  return guess - offMs;
};

const taskJson = (task: MuseDigestTask): MuseTaskJson => ({
  id: task.id,
  title: task.title.slice(0, MUSE_TITLE_MAX_CHARS),
  due_at: task.dueWithTime ? toLocalIso(task.dueWithTime) : null,
  due_day: task.dueWithTime ? localDay(task.dueWithTime) : (task.dueDay ?? null),
  all_day: !task.dueWithTime && !!task.dueDay,
  remind_at: task.remindAt ? toLocalIso(task.remindAt) : null,
  priority: task.priority ?? null,
});

const dueDayOf = (task: MuseDigestTask): string | null =>
  task.dueWithTime ? localDay(task.dueWithTime) : (task.dueDay ?? null);

export const CURSOR_PREFIX = 'c1_';
export const makeCursor = (ms: number): string => `${CURSOR_PREFIX}${ms}`;
export const parseCursor = (cursor: unknown): number | null => {
  if (typeof cursor !== 'string' || !cursor.startsWith(CURSOR_PREFIX)) return null;
  const ms = Number(cursor.slice(CURSOR_PREFIX.length));
  return Number.isSafeInteger(ms) && ms > 0 ? ms : null;
};

/**
 * Events whose moment fell in (since - overlap, now]. Without a usable cursor
 * nothing is returned, only a starting cursor: a first connection must not
 * replay old reminders.
 */
export const buildEvents = (
  tasks: MuseDigestTask[],
  since: number | null,
  now: number,
): { events: MuseEvent[]; next_cursor: string } => {
  const next_cursor = makeCursor(now);
  if (since === null || since > now) return { events: [], next_cursor };
  const from = Math.max(since - MUSE_OVERLAP_MS, now - MUSE_MAX_LOOKBACK_MS);
  const inWindow = (ms: number): boolean => ms > from && ms <= now;
  const events: MuseEvent[] = [];

  for (const task of tasks) {
    const json = taskJson(task);
    const title = json.title;
    if (task.remindAt && inWindow(task.remindAt)) {
      const due = task.dueWithTime ? ` (para ${timeLabel(task.dueWithTime)})` : '';
      events.push({
        id: `rem_${task.id}_${task.remindAt}`,
        type: 'task_reminder',
        occurred_at: toLocalIso(task.remindAt),
        task: json,
        message: `Lembrete: ${title}${due}`,
      });
    }
    if (task.dueWithTime && inWindow(task.dueWithTime)) {
      events.push({
        id: `due_${task.id}_${task.dueWithTime}`,
        type: 'task_due_today',
        occurred_at: toLocalIso(task.dueWithTime),
        task: json,
        message: `Agora: ${title} (${timeLabel(task.dueWithTime)})`,
      });
    } else if (!task.dueWithTime && task.dueDay) {
      const alertAt = localDayHourToMs(task.dueDay, MUSE_ALL_DAY_ALERT_HOUR);
      if (inWindow(alertAt)) {
        events.push({
          id: `due_${task.id}_${task.dueDay}`,
          type: 'task_due_today',
          occurred_at: toLocalIso(alertAt),
          task: json,
          message: `Vence hoje: ${title}`,
        });
      }
    }
  }

  events.sort(
    (a, b) => a.occurred_at.localeCompare(b.occurred_at) || a.id.localeCompare(b.id),
  );
  return { events: events.slice(0, MUSE_MAX_EVENTS), next_cursor };
};

/** Open tasks due today, and the ones left over from earlier days. */
export const buildToday = (
  tasks: MuseDigestTask[],
  now: number,
): { date: string; today: MuseTaskJson[]; overdue: MuseTaskJson[] } => {
  const date = localDay(now);
  const byDue = (a: MuseTaskJson, b: MuseTaskJson): number =>
    (a.due_at ?? `${a.due_day}T23:59:59`).localeCompare(
      b.due_at ?? `${b.due_day}T23:59:59`,
    );
  const today: MuseTaskJson[] = [];
  const overdue: MuseTaskJson[] = [];
  for (const task of tasks) {
    const day = dueDayOf(task);
    if (!day) continue;
    if (day === date) today.push(taskJson(task));
    else if (day < date) overdue.push(taskJson(task));
  }
  return { date, today: today.sort(byDue), overdue: overdue.sort(byDue) };
};
