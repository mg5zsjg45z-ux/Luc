import { Injectable } from '@angular/core';
import { DBSchema, IDBPDatabase, openDB } from 'idb';
import {
  parseStandaloneReminderBackup,
  StandaloneReminderBackup,
} from './standalone-reminder-backup';
import {
  createStandaloneReminder,
  isStandaloneReminderDue,
  StandaloneReminder,
} from './standalone-reminder';
import {
  advanceReminderSeries,
  nextOccurrence,
  ReminderRecurrence,
  ReminderSeries,
} from './standalone-recurrence';

type SeriesDetails = Pick<StandaloneReminder, 'title' | 'scheduledAt' | 'timeZone'>;

const ruleKey = (r: ReminderRecurrence): string =>
  JSON.stringify([
    r.unit,
    r.interval,
    r.basis,
    [...r.weekdays].sort((a, b) => a - b),
    r.window && [r.window.start, r.window.end],
    r.silence && [r.silence.start, r.silence.end, r.silence.behavior],
    r.end.kind,
    r.end.kind === 'date' ? r.end.at : r.end.kind === 'count' ? r.end.count : null,
  ]);
const isSameRule = (a: ReminderRecurrence, b: ReminderRecurrence): boolean =>
  ruleKey(a) === ruleKey(b);

interface Entry {
  item: StandaloneReminder;
  claimed: boolean;
}

interface ReminderDb extends DBSchema {
  reminders: { key: string; value: Entry };
  series: { key: string; value: ReminderSeries };
}

@Injectable({ providedIn: 'root' })
export class StandaloneReminderStore {
  // Device-local storage. Keep these entries out of the legacy reminders[] migration.
  protected readonly dbName: string = 'LUC_STANDALONE_REMINDERS';
  private _connection?: Promise<IDBPDatabase<ReminderDb>>;

  async list(): Promise<StandaloneReminder[]> {
    const entries = await (await this._db()).getAll('reminders');
    return entries.map(({ item }) => item);
  }

  /** A consistent read of both stores; notification claims are device-local. */
  async exportBackup(): Promise<StandaloneReminderBackup> {
    const tx = (await this._db()).transaction(['reminders', 'series'], 'readonly');
    const [entries, series] = await Promise.all([
      tx.objectStore('reminders').getAll(),
      tx.objectStore('series').getAll(),
      tx.done,
    ]);
    return { version: 1, items: entries.map(({ item }) => item), series };
  }

  /**
   * Recovery is deliberately additive. A collision skips the entire series,
   * not just a single occurrence: an older file must never roll back a newer
   * confirmation or recreate a second active occurrence.
   */
  async restoreBackup(input: unknown): Promise<{ skipped: number }> {
    const backup = parseStandaloneReminderBackup(input);
    const tx = (await this._db()).transaction(['reminders', 'series'], 'readwrite');
    const done = tx.done;
    try {
      const reminders = tx.objectStore('reminders');
      const series = tx.objectStore('series');
      const [localEntries, localSeries] = await Promise.all([
        reminders.getAll(),
        series.getAll(),
      ]);
      const localIds = new Set(localEntries.map(({ item }) => item.id));
      const localSeriesIds = new Set(localSeries.map((definition) => definition.id));
      const groups = new Map<string, StandaloneReminder[]>();
      for (const item of backup.items) {
        if (item.seriesId !== undefined) {
          const group = groups.get(item.seriesId) ?? [];
          group.push(item);
          groups.set(item.seriesId, group);
        }
      }
      let skipped = 0;
      for (const definition of backup.series) {
        const group = groups.get(definition.id) ?? [];
        if (
          localSeriesIds.has(definition.id) ||
          group.some((item) => localIds.has(item.id))
        ) {
          skipped++;
          continue;
        }
        await series.add(definition, definition.id);
        for (const item of group) {
          await reminders.add({ item, claimed: false }, item.id);
        }
      }
      for (const item of backup.items) {
        if (item.seriesId !== undefined) continue;
        if (localIds.has(item.id)) {
          skipped++;
          continue;
        }
        await reminders.add({ item, claimed: false }, item.id);
      }
      await done;
      return { skipped };
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already finished.
      }
      await done.catch(() => undefined);
      throw error;
    }
  }

  async getSeries(id: string): Promise<ReminderSeries | undefined> {
    return (await this._db()).get('series', id);
  }

  async createSeries(
    id: string,
    details: SeriesDetails,
    rule: ReminderRecurrence,
  ): Promise<StandaloneReminder> {
    const definition: ReminderSeries = {
      id,
      title: details.title.trim(),
      timeZone: details.timeZone,
      anchorAt: details.scheduledAt,
      rule,
      count: 0,
      activeId: null,
    };
    const item = this._makeOccurrence(definition, definition.anchorAt);
    if (!item) throw new Error('Series has no occurrence');
    const tx = (await this._db()).transaction(['reminders', 'series'], 'readwrite');
    const done = tx.done;
    try {
      await tx.objectStore('series').add({ ...definition, activeId: item.id }, id);
      await tx.objectStore('reminders').add({ item, claimed: false }, item.id);
      await done;
      return item;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        /* already finished */
      }
      await done.catch(() => undefined);
      throw error;
    }
  }

  /** Editing the whole series explicitly re-anchors its future schedule. */
  async editSeries(
    item: StandaloneReminder,
    details: SeriesDetails,
    rule: ReminderRecurrence,
  ): Promise<StandaloneReminder> {
    const tx = (await this._db()).transaction(['reminders', 'series'], 'readwrite');
    const done = tx.done;
    try {
      const reminders = tx.objectStore('reminders');
      const seriesStore = tx.objectStore('series');
      const current = await reminders.get(item.id);
      const series = item.seriesId ? await seriesStore.get(item.seriesId) : undefined;
      if (
        current?.item.revision !== item.revision ||
        series?.activeId !== item.id ||
        (item.status !== 'scheduled' && item.status !== 'paused')
      ) {
        throw new Error('Unexpected series revision');
      }
      const title = details.title.trim();
      // Renaming alone keeps the schedule: the pending date may be a shortened
      // month (31 → 28/02) and must not become the new day of the series.
      const isSameSchedule =
        details.scheduledAt === item.scheduledAt &&
        details.timeZone === item.timeZone &&
        isSameRule(series.rule, rule);
      const definition = isSameSchedule
        ? { ...series, title }
        : {
            ...series,
            title,
            timeZone: details.timeZone,
            anchorAt: details.scheduledAt,
            rule,
          };
      const occurrence = isSameSchedule
        ? { ...item, title }
        : this._makeOccurrence(definition, definition.anchorAt);
      if (!occurrence) throw new Error('Series has no occurrence');
      const next = {
        ...occurrence,
        id: item.id,
        status: item.status,
        revision: item.revision + 1,
      };
      await seriesStore.put(definition, definition.id);
      await reminders.put({ item: next, claimed: false }, item.id);
      await done;
      return next;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        /* already finished */
      }
      await done.catch(() => undefined);
      throw error;
    }
  }

  async save(item: StandaloneReminder, expectedRevision: number | null): Promise<void> {
    const tx = (await this._db()).transaction(['reminders', 'series'], 'readwrite');
    const done = tx.done;
    try {
      const reminders = tx.objectStore('reminders');
      const seriesStore = tx.objectStore('series');
      const current = await reminders.get(item.id);
      if (
        (current?.item.revision ?? null) !== expectedRevision ||
        item.revision !== (expectedRevision === null ? 0 : expectedRevision + 1) ||
        item.seriesId !== current?.item.seriesId ||
        item.occurrenceNumber !== current?.item.occurrenceNumber
      ) {
        throw new Error('Unexpected reminder revision');
      }
      if (item.seriesId) {
        const series = await seriesStore.get(item.seriesId);
        if (!series || series.activeId !== item.id) throw new Error('Inactive series');
        if (item.status === 'confirmed' || item.status === 'dismissed') {
          if (item.resolvedAt === undefined)
            throw new Error('Missing occurrence resolution');
          const now = item.resolvedAt;
          const updated = advanceReminderSeries(series, item.status, now);
          const next = this._makeOccurrence(
            updated,
            Math.max(now, item.scheduledAt, item.slotAt ?? 0) + 1,
          );
          if (next) await reminders.add({ item: next, claimed: false }, next.id);
          await seriesStore.put({ ...updated, activeId: next?.id ?? null }, series.id);
        }
      }
      await reminders.put({ item, claimed: false }, item.id);
      await done;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        /* already finished */
      }
      await done.catch(() => undefined);
      throw error;
    }
  }

  async remove(item: StandaloneReminder): Promise<void> {
    const tx = (await this._db()).transaction(['reminders', 'series'], 'readwrite');
    const done = tx.done;
    try {
      const reminders = tx.objectStore('reminders');
      const seriesStore = tx.objectStore('series');
      const current = await reminders.get(item.id);
      if (current?.item.revision !== item.revision)
        throw new Error('Unexpected reminder revision');
      if (current.item.seriesId) {
        const series = await seriesStore.get(current.item.seriesId);
        if (series?.activeId === item.id) {
          // Deleting the pending occurrence ends the series, but keeps its history.
          await seriesStore.put({ ...series, activeId: null }, series.id);
        }
      }
      await reminders.delete(item.id);
      await done;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        /* already finished */
      }
      await done.catch(() => undefined);
      throw error;
    }
  }

  private _makeOccurrence(
    series: ReminderSeries,
    lower: number,
  ): StandaloneReminder | null {
    const time = nextOccurrence(series, lower);
    if (!time) return null;
    const occurrenceNumber = series.count + 1;
    return {
      ...createStandaloneReminder(series.id + ':' + occurrenceNumber, {
        title: series.title,
        timeZone: series.timeZone,
        scheduledAt: time.scheduledAt,
      }),
      alertAt: time.alertAt,
      seriesId: series.id,
      occurrenceNumber,
    };
  }

  async claim(item: StandaloneReminder): Promise<boolean> {
    return this._update(item.id, (current) => {
      if (
        !current ||
        current.claimed ||
        current.item.revision !== item.revision ||
        !isStandaloneReminderDue(current.item, Date.now())
      ) {
        return undefined;
      }
      return { ...current, claimed: true };
    });
  }

  async release(item: StandaloneReminder): Promise<void> {
    await this._update(item.id, (current) => {
      if (!current?.claimed || current.item.revision !== item.revision) {
        return undefined;
      }
      return { ...current, claimed: false };
    });
  }

  // IndexedDB serializes these read/write transactions across tabs. A null
  // result deletes the entry, while undefined leaves it unchanged.
  private async _update(
    id: string,
    change: (current: Entry | undefined) => Entry | null | undefined,
  ): Promise<boolean> {
    const tx = (await this._db()).transaction('reminders', 'readwrite');
    const write = tx.store.get(id).then(async (current) => {
      const next = change(current);
      if (next === undefined) return false;
      if (next === null) {
        await tx.store.delete(id);
      } else {
        await tx.store.put(next, id);
      }
      return true;
    });
    const [changed] = await Promise.all([write, tx.done]);
    return changed;
  }

  private _db(): Promise<IDBPDatabase<ReminderDb>> {
    this._connection ??= openDB<ReminderDb>(this.dbName, 2, {
      upgrade: (db, oldVersion) => {
        if (oldVersion < 1) db.createObjectStore('reminders');
        if (oldVersion < 2) db.createObjectStore('series');
      },
      blocking: () => {
        void this._connection?.then((db) => db.close());
        this._connection = undefined;
      },
      terminated: () => {
        this._connection = undefined;
      },
    }).catch((error) => {
      this._connection = undefined;
      throw error;
    });
    return this._connection;
  }
}
