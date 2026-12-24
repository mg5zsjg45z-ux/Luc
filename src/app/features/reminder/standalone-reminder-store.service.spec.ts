/* eslint-disable no-mixed-operators -- o Prettier remove os parênteses das contas de tempo */
import { deleteDB, openDB } from 'idb';
import { ReminderRecurrence } from './standalone-recurrence';
import {
  changeStandaloneReminder as change,
  createStandaloneReminder as create,
} from './standalone-reminder';
import { StandaloneReminderStore } from './standalone-reminder-store.service';

describe('StandaloneReminderStore', () => {
  const now = Date.parse('2026-12-15T12:00:00Z');
  const details = { title: 'Water', scheduledAt: now, timeZone: 'UTC' };
  const item = create('one', details);
  const paused = change(item, 0, { type: 'pause' }, now);
  let store: StandaloneReminderStore;
  let other: StandaloneReminderStore;
  let currentTime: number;
  let testDbName: string;

  class TestStore extends StandaloneReminderStore {
    protected override readonly dbName = testDbName;
  }

  beforeEach(() => {
    testDbName = 'TEST_STANDALONE_REMINDERS_' + crypto.randomUUID();
    currentTime = now;
    spyOn(Date, 'now').and.callFake(() => currentTime);
    store = new TestStore();
    other = new TestStore();
  });

  afterEach(async () => {
    // The versionchange listener closes all connections, including the reopened one.
    await deleteDB(testDbName);
  });

  it('persists changes and removes only the requested item across connections', async () => {
    const second = create('two', details);
    await store.save(item, null);
    await store.save(second, null);
    await other.save(paused, 0);
    expect(await store.list()).toContain(paused);
    await store.remove(paused);
    expect(await other.list()).toEqual([second]);
  });

  it('rejects duplicate creates, invalid revisions and stale edits or deletes', async () => {
    await store.save(item, null);
    await expectAsync(other.save(item, null)).toBeRejected();
    await expectAsync(other.save(item, 0)).toBeRejected();
    await store.save(paused, 0);
    const dismissed = change(item, 0, { type: 'dismiss' }, now);
    await expectAsync(other.save(dismissed, 0)).toBeRejected();
    await expectAsync(other.remove(item)).toBeRejected();
    expect(await other.list()).toEqual([paused]);
    await store.remove(paused);
    await expectAsync(other.save(paused, 0)).toBeRejected();
    expect(await store.list()).toEqual([]);
  });

  it('allows exactly one concurrent claim and remembers it after reopening', async () => {
    await store.save(item, null);
    const results = await Promise.all([store.claim(item), other.claim(item)]);
    expect(results.filter(Boolean).length).toBe(1);
    const reopened = new TestStore();
    expect(await reopened.claim(item)).toBeFalse();
    expect(await reopened.list()).toEqual([item]);
  });

  it('releases a failed delivery without releasing a newer claim', async () => {
    await store.save(item, null);
    expect(await store.claim(item)).toBeTrue();
    await store.release(item);
    expect(await other.claim(item)).toBeTrue();
    const edited = change(item, 0, { type: 'edit', details }, now);
    await other.save(edited, 0);
    expect(await other.claim(edited)).toBeTrue();
    await store.release(item);
    expect(await store.claim(edited)).toBeFalse();
    await other.remove(edited);
    await other.release(edited);
    expect(await store.list()).toEqual([]);
  });

  it('checks the stored state, revision and time before claiming', async () => {
    await store.save(item, null);
    await store.save(paused, 0);
    expect(await other.claim({ ...item, revision: 1 })).toBeFalse();
    const resumed = change(paused, 1, { type: 'resume' }, now);
    await store.save(resumed, 1);
    expect(await other.claim(item)).toBeFalse();
    expect(await other.claim(resumed)).toBeTrue();
    const snoozed = change(resumed, 2, { type: 'snooze', until: now + 1000 }, now);
    await store.save(snoozed, 2);
    expect(await other.claim(snoozed)).toBeFalse();
    currentTime = snoozed.alertAt;
    expect(await other.claim(snoozed)).toBeTrue();
    expect(await store.claim(snoozed)).toBeFalse();
    await store.remove(snoozed);
    expect(await other.claim(snoozed)).toBeFalse();
  });
  const rule: ReminderRecurrence = {
    unit: 'day',
    interval: 90,
    basis: 'confirmation',
    weekdays: [],
    end: { kind: 'never' },
  };

  it('migrates the v1 store without losing a reminder or claim', async () => {
    const old = await openDB(testDbName, 1, {
      upgrade: (db) => {
        db.createObjectStore('reminders');
      },
    });
    await old.put('reminders', { item, claimed: true }, item.id);
    old.close();
    expect(await store.list()).toEqual([item]);
    expect(await store.claim(item)).toBeFalse();
    expect(await store.createSeries('series', details, rule)).toBeDefined();
    expect((await store.list()).length).toBe(2);
  });

  it('atomically records late confirmation and creates only one next occurrence', async () => {
    const first = await store.createSeries('series', details, rule);
    currentTime = now + 3 * 86400000;
    const confirmed = change(first, first.revision, { type: 'confirm' }, currentTime);
    const results = await Promise.allSettled([
      store.save(confirmed, 0),
      other.save(confirmed, 0),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled').length).toBe(1);
    const all = await other.list();
    expect(all.length).toBe(2);
    expect(all.find((i) => i.status === 'confirmed')?.resolvedAt).toBe(currentTime);
    expect(all.find((i) => i.status === 'scheduled')?.scheduledAt).toBe(
      currentTime + 90 * 86400000,
    );
  });

  it('keeps the schedule anchor on dismissal and ends after the occurrence count', async () => {
    const first = await store.createSeries('series', details, {
      ...rule,
      end: { kind: 'count', count: 2 },
    });
    currentTime = now + 3 * 86400000;
    await store.save(change(first, 0, { type: 'dismiss' }, currentTime), 0);
    const next = (await store.list()).find((i) => i.status === 'scheduled')!;
    expect(next.scheduledAt).toBe(now + 90 * 86400000);
    currentTime = next.scheduledAt;
    await store.save(change(next, 0, { type: 'confirm' }, currentTime), 0);
    expect((await store.list()).filter((i) => i.status === 'scheduled').length).toBe(0);
    expect((await store.getSeries('series'))?.activeId).toBeNull();
  });

  it('keeps the series independent of snooze and occurrence edits', async () => {
    const first = await store.createSeries('series', details, {
      ...rule,
      basis: 'schedule',
    });
    const snoozed = change(first, 0, { type: 'snooze', until: now + 60000 }, now);
    await store.save(snoozed, 0);
    const edited = change(
      snoozed,
      1,
      { type: 'edit', details: { ...details, title: 'Only this occurrence' } },
      now,
    );
    await store.save(edited, 1);
    expect((await store.getSeries('series'))?.title).toBe(details.title);
    expect(edited.alertAt).toBe(now + 60000);
    currentTime = now + 60000;
    await store.save(change(edited, 2, { type: 'confirm' }, currentTime), 2);
    expect((await store.list()).find((i) => i.status === 'scheduled')?.title).toBe(
      details.title,
    );
  });

  it('edits and removes a series without deleting previous history', async () => {
    const first = await store.createSeries('series', details, rule);
    await store.save(change(first, 0, { type: 'confirm' }, now), 0);
    const next = (await store.list()).find((i) => i.status === 'scheduled')!;
    const updated = await store.editSeries(
      next,
      { ...details, scheduledAt: now + 86400000 },
      { ...rule, interval: 1 },
    );
    expect(updated.revision).toBe(1);
    await expectAsync(other.remove(next)).toBeRejected();
    await store.remove(updated);
    expect((await store.list()).length).toBe(1);
    expect((await store.getSeries('series'))?.activeId).toBeNull();
  });

  it('round-trips series, active occurrence and history into a fresh database', async () => {
    const first = await store.createSeries('series', details, rule);
    await store.save(change(first, 0, { type: 'confirm' }, now), 0);
    await store.save(item, null);
    const backup = await store.exportBackup();
    const previous = testDbName;
    testDbName += '_RESTORE';
    const restored = new TestStore();
    try {
      expect(await restored.restoreBackup(JSON.parse(JSON.stringify(backup)))).toEqual({
        skipped: 0,
      });
      expect(await restored.exportBackup()).toEqual(backup);
    } finally {
      await deleteDB(testDbName);
      testDbName = previous;
    }
  });

  it('does not roll back local series or overwrite an existing reminder', async () => {
    const first = await store.createSeries('series', details, rule);
    await store.save(item, null);
    const backup = await store.exportBackup();
    await store.save(change(first, 0, { type: 'confirm' }, now), 0);
    await store.save(paused, 0);
    const expected = await store.exportBackup();
    expect(await other.restoreBackup(backup)).toEqual({ skipped: 2 });
    expect(await store.exportBackup()).toEqual(expected);
  });

  it('rejects malformed or incomplete series without importing any records', async () => {
    await store.save(item, null);
    const first = await store.createSeries('series', details, rule);
    const backup = await store.exportBackup();
    await expectAsync(
      other.restoreBackup({
        ...backup,
        items: backup.items.filter((entry) => entry.id !== first.id),
      }),
    ).toBeRejected();
    await expectAsync(
      other.restoreBackup({
        ...backup,
        items: [...backup.items, item],
      }),
    ).toBeRejected();
    expect(await store.exportBackup()).toEqual(backup);
  });

  it('moving one occurrence earlier does not make the same slot ring twice', async () => {
    const daily = {
      ...rule,
      unit: 'day' as const,
      interval: 1,
      basis: 'schedule' as const,
      weekdays: [],
      window: undefined,
      silence: undefined,
      end: { kind: 'never' as const },
    };
    const day = 86400000;
    const twoDays = 172800000;
    const first = await store.createSeries(
      'series',
      { ...details, scheduledAt: now + day },
      daily,
    );
    const moved = change(
      first,
      0,
      { type: 'edit', details: { ...details, scheduledAt: now + 3600000 } },
      now,
    );
    await store.save(moved, 0);
    currentTime = now + 3600000;
    await store.save(change(moved, 1, { type: 'confirm' }, currentTime), 1);
    const next = (await store.list()).find((i) => i.status === 'scheduled');
    expect(next?.scheduledAt).toBe(now + twoDays);
  });

  it('renaming a month-end series in a short month keeps day 31', async () => {
    const monthly = {
      ...rule,
      unit: 'month' as const,
      interval: 1,
      basis: 'schedule' as const,
      weekdays: [],
      window: undefined,
      silence: undefined,
      end: { kind: 'never' as const },
    };
    const jan31 = Date.parse('2027-01-31T12:00:00Z');
    const first = await store.createSeries(
      'series',
      { ...details, scheduledAt: jan31 },
      monthly,
    );
    currentTime = jan31;
    await store.save(change(first, 0, { type: 'confirm' }, currentTime), 0);
    const feb = (await store.list()).find((i) => i.status === 'scheduled')!;
    expect(feb.scheduledAt).toBe(Date.parse('2027-02-28T12:00:00Z'));
    const renamed = await store.editSeries(
      feb,
      { title: 'Rent', scheduledAt: feb.scheduledAt, timeZone: 'UTC' },
      monthly,
    );
    expect(renamed.title).toBe('Rent');
    expect((await store.getSeries('series'))?.anchorAt).toBe(jan31);
    currentTime = feb.scheduledAt;
    await store.save(
      change(renamed, renamed.revision, { type: 'confirm' }, currentTime),
      renamed.revision,
    );
    const mar = (await store.list()).find((i) => i.status === 'scheduled');
    expect(mar?.scheduledAt).toBe(Date.parse('2027-03-31T12:00:00Z'));
  });
});
