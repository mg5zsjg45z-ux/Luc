import typia from 'typia';
import { createStandaloneReminder, StandaloneReminder } from './standalone-reminder';
import { ReminderSeries, validateRecurrence } from './standalone-recurrence';

/** Versioned extension of explicit file exports; not part of the sync wire. */
export interface StandaloneReminderBackup {
  readonly version: 1;
  readonly items: StandaloneReminder[];
  readonly series: ReminderSeries[];
}

const validInstant = (n: number): boolean =>
  Number.isSafeInteger(n) && Number.isFinite(new Date(n).getTime());
const active = (item: StandaloneReminder): boolean =>
  item.status === 'scheduled' || item.status === 'paused';

/** Validate the entire extension before touching either database. */
export const parseStandaloneReminderBackup = (input: unknown): StandaloneReminderBackup => {
  if (!typia.is<StandaloneReminderBackup>(input)) {
    throw new Error('Invalid reminder backup');
  }
  const series = new Map<string, ReminderSeries>();
  const items = new Map<string, StandaloneReminder>();
  for (const definition of input.series) {
    createStandaloneReminder(definition.id, {
      title: definition.title,
      scheduledAt: definition.anchorAt,
      timeZone: definition.timeZone,
    });
    validateRecurrence(definition.rule);
    if (series.has(definition.id) || !Number.isSafeInteger(definition.count) || definition.count < 0) {
      throw new Error('Invalid reminder series');
    }
    series.set(definition.id, definition);
  }
  for (const item of input.items) {
    createStandaloneReminder(item.id, item);
    if (items.has(item.id) || !validInstant(item.alertAt) ||
        !Number.isSafeInteger(item.revision) || item.revision < 0 ||
        (item.resolvedAt !== undefined && (!validInstant(item.resolvedAt) || active(item)))) {
      throw new Error('Invalid reminder occurrence');
    }
    if (item.seriesId !== undefined) {
      const definition = series.get(item.seriesId);
      const occurrence = item.occurrenceNumber;
      if (!definition || occurrence === undefined ||
          !Number.isSafeInteger(occurrence) || occurrence < 1 ||
          item.id !== definition.id + ':' + occurrence ||
          (active(item)
            ? definition.activeId !== item.id || occurrence !== definition.count + 1
            : occurrence > definition.count)) {
        throw new Error('Invalid reminder series reference');
      }
    } else if (item.occurrenceNumber !== undefined) {
      throw new Error('Invalid standalone occurrence');
    }
    items.set(item.id, item);
  }
  for (const definition of series.values()) {
    if (definition.activeId !== null) {
      const item = items.get(definition.activeId);
      if (!item || item.seriesId !== definition.id || !active(item)) {
        throw new Error('Missing active occurrence');
      }
    }
  }
  return input;
};
