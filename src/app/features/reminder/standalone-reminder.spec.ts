import {
  changeStandaloneReminder as change,
  createStandaloneReminder as create,
  isStandaloneReminderDue as due,
} from './standalone-reminder';

describe('Standalone reminders', () => {
  const now = Date.parse('2026-12-15T23:55:00-03:00');
  const later = now + 600000;
  const details = { title: '  Água  ', scheduledAt: now, timeZone: 'America/Fortaleza' };
  const item = create('one', details);

  it('requires no task and becomes due at the exact instant', () => {
    expect(item.title).toBe('Água');
    expect('relatedId' in item).toBeFalse();
    expect(due(item, now - 1)).toBeFalse();
    expect(due(item, now)).toBeTrue();
  });

  it('rejects missing identity, empty titles, invalid dates and unknown zones', () => {
    expect(() => create('', details)).toThrow();
    expect(() => create('a', { ...details, title: ' ' })).toThrow();
    expect(() => create('a', { ...details, scheduledAt: NaN })).toThrow();
    expect(() => create('a', { ...details, timeZone: 'Invalid/Zone' })).toThrow();
  });

  it('snoozes across midnight without moving the original instant', () => {
    const snoozed = change(item, 0, { type: 'snooze', until: later }, now);
    expect(snoozed.scheduledAt).toBe(now);
    expect(due(snoozed, now)).toBeFalse();
    expect(due(snoozed, later)).toBeTrue();
    expect(
      change(snoozed, 1, { type: 'edit', details: { ...details, title: 'Novo' } }, now)
        .alertAt,
    ).toBe(later);
  });

  it('rejects snoozes before delivery or into the past', () => {
    expect(() => change(item, 0, { type: 'snooze', until: later }, now - 1)).toThrow();
    expect(() => change(item, 0, { type: 'snooze', until: now }, now)).toThrow();
  });

  it('keeps edits paused and ignores actions from stale notifications', () => {
    const paused = change(item, 0, { type: 'pause' }, now);
    const edited = change(
      paused,
      1,
      { type: 'edit', details: { ...details, scheduledAt: later } },
      now,
    );
    expect(due(edited, later)).toBeFalse();
    const resumed = change(edited, 2, { type: 'resume' }, now);
    expect(due(resumed, now)).toBeFalse();
    expect(due(resumed, later)).toBeTrue();
    expect(change(resumed, 0, { type: 'confirm' }, later)).toBe(resumed);
  });

  for (const type of ['confirm', 'dismiss'] as const) {
    it('stops alerts after ' + type + ' without changing a simultaneous reminder', () => {
      const other = create('two', details);
      const finished = change(item, 0, { type }, now);
      expect(finished.status).toBe(type === 'confirm' ? 'confirmed' : 'dismissed');
      expect(change(finished, 1, { type: 'pause' }, later)).toBe(finished);
      expect(due(finished, later)).toBeFalse();
      expect(due(other, now)).toBeTrue();
    });
  }
});
