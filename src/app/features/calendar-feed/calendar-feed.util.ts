import { Task } from '../tasks/task.model';

/** Luc: monta o texto .ics (calendario) com as tarefas que tem dia/hora. */
const DEFAULT_MINUTES = 30;

const pad = (n: number): string => String(n).padStart(2, '0');

const toUtcStamp = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
};

const dayStrToIcs = (day: string): string => day.replace(/-/g, '');

const nextDayIcs = (day: string): string => {
  const [y, m, d] = day.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return `${next.getUTCFullYear()}${pad(next.getUTCMonth() + 1)}${pad(next.getUTCDate())}`;
};

export const escapeIcsText = (s: string): string =>
  s
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\;')
    .replace(/,/g, '\\,');

const fold = (line: string): string => {
  const chars = Array.from(line);
  if (chars.length <= 70) {
    return line;
  }
  const out: string[] = [];
  for (let i = 0; i < chars.length; i += 70) {
    out.push(chars.slice(i, i + 70).join(''));
  }
  return out.join('\r\n ');
};

export const buildCalendarIcs = (tasks: Task[], nowMs: number = Date.now()): string => {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Luc//PT',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:Luc',
    'REFRESH-INTERVAL;VALUE=DURATION:PT15M',
    'X-PUBLISHED-TTL:PT15M',
  ];
  const stamp = toUtcStamp(nowMs);
  for (const t of tasks) {
    if (t.isDone || !t.title) {
      continue;
    }
    const hasTime = typeof t.dueWithTime === 'number' && t.dueWithTime > 0;
    if (!hasTime && !t.dueDay) {
      continue;
    }
    lines.push('BEGIN:VEVENT', `UID:${t.id}@luc`, `DTSTAMP:${stamp}`);
    if (hasTime) {
      const start = t.dueWithTime as number;
      const minutes = t.timeEstimate > 0 ? Math.round(t.timeEstimate / 60000) : 0;
      const end = start + Math.max(minutes, DEFAULT_MINUTES) * 60000;
      lines.push(`DTSTART:${toUtcStamp(start)}`, `DTEND:${toUtcStamp(end)}`);
    } else {
      const day = t.dueDay as string;
      lines.push(
        `DTSTART;VALUE=DATE:${dayStrToIcs(day)}`,
        `DTEND;VALUE=DATE:${nextDayIcs(day)}`,
      );
    }
    lines.push(`SUMMARY:${escapeIcsText(t.title)}`);
    if (t.notes) {
      lines.push(`DESCRIPTION:${escapeIcsText(t.notes.slice(0, 500))}`);
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
};
