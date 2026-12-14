import { z } from 'zod';

/**
 * Pure logic of the Muse integration: what the app pushes (the digest), how
 * events and the "today" list are derived from it, and how write commands
 * (create/update task) are validated and normalized before they are queued
 * for the app to apply and acknowledge. The server never writes tasks
 * directly; a command only counts as done once the app acks it `applied`.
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

/** Token scopes. Read and write tokens are separate and revoked separately. */
export type MuseScope = 'tasks:read' | 'tasks:write';
export const MUSE_SCOPES: readonly MuseScope[] = ['tasks:read', 'tasks:write'];
export const isMuseScope = (value: unknown): value is MuseScope =>
  value === 'tasks:read' || value === 'tasks:write';

export type MusePriority = 'high' | 'medium' | 'low';
export type MuseCommandType = 'create_task' | 'update_task';
export type MuseCommandStatus = 'pending' | 'applied' | 'rejected' | 'expired';
export type MuseRejectReason = 'conflict' | 'not_found' | 'invalid' | 'revoked';

/** A queued command the app never acked expires instead of applying late. */
export const MUSE_COMMAND_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MUSE_IDEMPOTENCY_KEY_MAX_CHARS = 128;
export const MUSE_TASK_ID_MAX_CHARS = 64;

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
  // Epoch ms of the last local edit; lets a PATCH carry `base_modified` so
  // the app can reject with `conflict` instead of overwriting a newer edit.
  modified: z.number().int().positive().nullish(),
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
  modified: number | null;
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
  modified: task.modified ?? null,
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

// --- Write commands: validation and normalization ---------------------------
//
// The Muse side speaks snake_case with ISO 8601 instants (`due_at`,
// `remind_at`), an all-day `due_day`, or neither. What is stored and handed
// to the app is the normalized payload below, in the app's own field names
// and epoch ms. `dueDay` and `dueWithTime` are mutually exclusive in the
// task model, so setting one in an update clears the other in the payload.

export interface MuseCreateTaskPayload {
  title: string;
  dueDay?: string;
  dueWithTime?: number;
  remindAt?: number;
  priority?: MusePriority;
}

export interface MuseUpdateTaskPayload {
  title?: string;
  dueDay?: string | null;
  dueWithTime?: number | null;
  remindAt?: number | null;
  priority?: MusePriority | null;
  completed?: boolean;
  baseModified?: number;
}

export type MuseCommandPayload = MuseCreateTaskPayload | MuseUpdateTaskPayload;

export type MuseParseResult<T> = { ok: true; payload: T } | { ok: false; error: string };

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const unknownField = (
  body: Record<string, unknown>,
  allowed: readonly string[],
): string | null => {
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) return key;
  }
  return null;
};

const parseTitle = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const title = value.trim();
  return title.length >= 1 && title.length <= MUSE_TITLE_MAX_CHARS ? title : null;
};

const isRealDay = (year: number, month: number, day: number): boolean => {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
};

/** `YYYY-MM-DD` naming a real calendar day, or null. */
export const parseDueDay = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  return isRealDay(Number(match[1]), Number(match[2]), Number(match[3])) ? value : null;
};

const ISO_INSTANT_RE =
  /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?([Zz]|[+-]\d{2}:\d{2})$/;

/**
 * ISO 8601 instant with a mandatory time zone (`Z` or `±hh:mm`), as epoch ms.
 * Components are checked by hand: `Date.parse` silently rolls some invalid
 * dates (Feb 30) into the next month instead of rejecting them.
 */
export const parseIsoInstant = (value: unknown): number | null => {
  if (typeof value !== 'string') return null;
  const match = ISO_INSTANT_RE.exec(value);
  if (!match) return null;
  const [year, month, day, hour, minute] = match.slice(1, 6).map(Number);
  const second = match[6] === undefined ? 0 : Number(match[6]);
  const millis = match[7] === undefined ? 0 : Number((match[7] + '000').slice(0, 3));
  if (!isRealDay(year, month, day) || hour > 23 || minute > 59 || second > 59) {
    return null;
  }
  let offsetMs = 0;
  const zone = match[8];
  if (zone !== 'Z' && zone !== 'z') {
    const offsetHour = Number(zone.slice(1, 3));
    const offsetMinute = Number(zone.slice(4, 6));
    if (offsetHour > 23 || offsetMinute > 59) return null;
    offsetMs =
      (zone.startsWith('-') ? -1 : 1) * (offsetHour * 60 + offsetMinute) * 60_000;
  }
  const ms = Date.UTC(year, month - 1, day, hour, minute, second, millis) - offsetMs;
  return Number.isSafeInteger(ms) ? ms : null;
};

const parsePriority = (value: unknown): MusePriority | null | undefined =>
  value === 'high' || value === 'medium' || value === 'low'
    ? value
    : value === null
      ? null
      : undefined;

export const isValidIdempotencyKey = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length >= 1 &&
  value.length <= MUSE_IDEMPOTENCY_KEY_MAX_CHARS &&
  value.trim().length >= 1;

export const isValidMuseTaskId = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length >= 1 &&
  value.length <= MUSE_TASK_ID_MAX_CHARS;

const CREATE_FIELDS = ['title', 'due_at', 'due_day', 'remind_at', 'priority'] as const;

/**
 * `POST /api/muse/tasks` body → normalized payload. Null optional fields
 * mean "absent" here and are dropped from the payload.
 */
export const parseCreateTaskBody = (
  body: unknown,
): MuseParseResult<MuseCreateTaskPayload> => {
  if (!isPlainObject(body)) return { ok: false, error: 'body must be an object' };
  const unknown = unknownField(body, CREATE_FIELDS);
  if (unknown) return { ok: false, error: `unknown field: ${unknown}` };
  const title = parseTitle(body.title);
  if (title === null) {
    return { ok: false, error: `title must be 1-${MUSE_TITLE_MAX_CHARS} characters` };
  }
  const dueAt =
    body.due_at === undefined || body.due_at === null
      ? null
      : parseIsoInstant(body.due_at);
  if (body.due_at !== undefined && body.due_at !== null && dueAt === null) {
    return { ok: false, error: 'due_at must be ISO 8601 with a time zone' };
  }
  const dueDay =
    body.due_day === undefined || body.due_day === null
      ? null
      : parseDueDay(body.due_day);
  if (body.due_day !== undefined && body.due_day !== null && dueDay === null) {
    return { ok: false, error: 'due_day must be a real YYYY-MM-DD date' };
  }
  if (dueAt !== null && dueDay !== null) {
    return { ok: false, error: 'due_at and due_day are mutually exclusive' };
  }
  const remindAt =
    body.remind_at === undefined || body.remind_at === null
      ? null
      : parseIsoInstant(body.remind_at);
  if (body.remind_at !== undefined && body.remind_at !== null && remindAt === null) {
    return { ok: false, error: 'remind_at must be ISO 8601 with a time zone' };
  }
  if (remindAt !== null && dueAt !== null && remindAt > dueAt) {
    return { ok: false, error: 'remind_at must not be after due_at' };
  }
  const priority = body.priority === undefined ? null : parsePriority(body.priority);
  if (priority === undefined) {
    return { ok: false, error: 'priority must be high, medium, low or null' };
  }
  const payload: MuseCreateTaskPayload = { title };
  if (dueDay !== null) payload.dueDay = dueDay;
  if (dueAt !== null) payload.dueWithTime = dueAt;
  if (remindAt !== null) payload.remindAt = remindAt;
  if (priority !== null) payload.priority = priority;
  return { ok: true, payload };
};

const UPDATE_FIELDS = [
  'title',
  'due_at',
  'due_day',
  'remind_at',
  'priority',
  'completed',
  'base_modified',
] as const;

const EDITABLE_FIELDS = [
  'title',
  'due_at',
  'due_day',
  'remind_at',
  'priority',
  'completed',
] as const;

/**
 * `PATCH /api/muse/tasks/:id` body → normalized payload. Only sent fields
 * change; null clears. Setting `due_at` also clears `dueDay` in the payload
 * (and vice versa) so the app never sees both. `base_modified` alone is not
 * an edit.
 */
export const parseUpdateTaskBody = (
  body: unknown,
): MuseParseResult<MuseUpdateTaskPayload> => {
  if (!isPlainObject(body)) return { ok: false, error: 'body must be an object' };
  const unknown = unknownField(body, UPDATE_FIELDS);
  if (unknown) return { ok: false, error: `unknown field: ${unknown}` };
  if (!EDITABLE_FIELDS.some((field) => field in body)) {
    return { ok: false, error: 'at least one editable field is required' };
  }
  const payload: MuseUpdateTaskPayload = {};
  if ('title' in body) {
    const title = parseTitle(body.title);
    if (title === null) {
      return {
        ok: false,
        error: `title must be 1-${MUSE_TITLE_MAX_CHARS} characters`,
      };
    }
    payload.title = title;
  }
  const dueAt =
    body.due_at === undefined || body.due_at === null
      ? null
      : parseIsoInstant(body.due_at);
  if (body.due_at !== undefined && body.due_at !== null && dueAt === null) {
    return { ok: false, error: 'due_at must be ISO 8601 with a time zone' };
  }
  const dueDay =
    body.due_day === undefined || body.due_day === null
      ? null
      : parseDueDay(body.due_day);
  if (body.due_day !== undefined && body.due_day !== null && dueDay === null) {
    return { ok: false, error: 'due_day must be a real YYYY-MM-DD date' };
  }
  if (dueAt !== null && dueDay !== null) {
    return { ok: false, error: 'due_at and due_day are mutually exclusive' };
  }
  if (dueAt !== null) {
    payload.dueWithTime = dueAt;
    payload.dueDay = null;
  } else if (dueDay !== null) {
    payload.dueDay = dueDay;
    payload.dueWithTime = null;
  } else {
    if (body.due_at === null) payload.dueWithTime = null;
    if (body.due_day === null) payload.dueDay = null;
  }
  if ('remind_at' in body) {
    if (body.remind_at === null) {
      payload.remindAt = null;
    } else {
      const remindAt = parseIsoInstant(body.remind_at);
      if (remindAt === null) {
        return { ok: false, error: 'remind_at must be ISO 8601 with a time zone' };
      }
      if (dueAt !== null && remindAt > dueAt) {
        return { ok: false, error: 'remind_at must not be after due_at' };
      }
      payload.remindAt = remindAt;
    }
  }
  if ('priority' in body) {
    const priority = parsePriority(body.priority);
    if (priority === undefined) {
      return { ok: false, error: 'priority must be high, medium, low or null' };
    }
    payload.priority = priority;
  }
  if ('completed' in body) {
    if (typeof body.completed !== 'boolean') {
      return { ok: false, error: 'completed must be a boolean' };
    }
    payload.completed = body.completed;
  }
  if ('base_modified' in body) {
    if (
      typeof body.base_modified !== 'number' ||
      !Number.isSafeInteger(body.base_modified) ||
      body.base_modified <= 0
    ) {
      return { ok: false, error: 'base_modified must be a positive integer' };
    }
    payload.baseModified = body.base_modified;
  }
  return { ok: true, payload };
};

export type MuseAck =
  | { status: 'applied'; taskId: string }
  | { status: 'rejected'; reason: 'conflict' | 'not_found' | 'invalid' };

/** `POST /api/muse/commands/:id/ack` body from the app. Strict. */
export const parseAckBody = (body: unknown): MuseParseResult<MuseAck> => {
  if (!isPlainObject(body)) return { ok: false, error: 'body must be an object' };
  const unknown = unknownField(body, ['status', 'task_id', 'reason']);
  if (unknown) return { ok: false, error: `unknown field: ${unknown}` };
  if (body.status === 'applied') {
    if ('reason' in body) {
      return { ok: false, error: 'reason is only for rejected commands' };
    }
    if (!isValidMuseTaskId(body.task_id)) {
      return { ok: false, error: 'task_id is required for applied commands' };
    }
    return { ok: true, payload: { status: 'applied', taskId: body.task_id } };
  }
  if (body.status === 'rejected') {
    if ('task_id' in body) {
      return { ok: false, error: 'task_id is only for applied commands' };
    }
    if (
      body.reason !== 'conflict' &&
      body.reason !== 'not_found' &&
      body.reason !== 'invalid'
    ) {
      return { ok: false, error: 'reason must be conflict, not_found or invalid' };
    }
    return { ok: true, payload: { status: 'rejected', reason: body.reason } };
  }
  return { ok: false, error: 'status must be applied or rejected' };
};

const stableStringify = (value: unknown): string => {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`);
  return `{${entries.join(',')}}`;
};

/**
 * Canonical form of a command for idempotency comparison: same key with the
 * same fingerprint is a replay, with a different one a conflict. The type
 * and target are part of it, so a key cannot move between tasks.
 */
export const museCommandFingerprint = (
  type: MuseCommandType,
  targetTaskId: string | null,
  payload: MuseCommandPayload,
): string => stableStringify({ type, targetTaskId, payload });
