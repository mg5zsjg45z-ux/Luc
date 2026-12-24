/** One occurrence. The original instant stays intact when an alert is snoozed. */
export interface StandaloneReminder {
  readonly id: string;
  readonly title: string;
  readonly scheduledAt: number;
  readonly timeZone: string;
  readonly alertAt: number;
  readonly status: 'scheduled' | 'paused' | 'confirmed' | 'dismissed';
  readonly revision: number;
  readonly seriesId?: string;
  readonly occurrenceNumber?: number;
  /** Instant the series planned, kept when only this occurrence is moved. */
  readonly slotAt?: number;
  readonly resolvedAt?: number;
}

type Details = Pick<StandaloneReminder, 'title' | 'scheduledAt' | 'timeZone'>;
type Action =
  | { type: 'edit'; details: Details }
  | { type: 'snooze'; until: number }
  | { type: 'pause' | 'resume' | 'confirm' | 'dismiss' };

const checkInstant = (value: number): void => {
  if (!Number.isSafeInteger(value) || !Number.isFinite(new Date(value).getTime())) {
    throw new RangeError('Invalid reminder instant');
  }
};

export const createStandaloneReminder = (
  id: string,
  details: Details,
): StandaloneReminder => {
  const { title, scheduledAt, timeZone } = details;
  if (!id.trim() || !title.trim() || !timeZone?.trim()) {
    throw new Error('Missing reminder details');
  }
  checkInstant(scheduledAt);
  // Validate the zone locally, including on devices without a connection.
  new Intl.DateTimeFormat('en', { timeZone }).resolvedOptions();
  return {
    id,
    title: title.trim(),
    scheduledAt,
    timeZone,
    alertAt: scheduledAt,
    status: 'scheduled',
    revision: 0,
  };
};

export const isStandaloneReminderDue = (item: StandaloneReminder, now: number): boolean =>
  item.status === 'scheduled' && item.alertAt <= now;

/** Local guard against actions from a superseded notification, not a sync clock. */
export const changeStandaloneReminder = (
  item: StandaloneReminder,
  expectedRevision: number,
  action: Action,
  now: number,
): StandaloneReminder => {
  if (
    item.revision !== expectedRevision ||
    item.status === 'confirmed' ||
    item.status === 'dismissed'
  ) {
    return item;
  }
  const revision = item.revision + 1;
  if (action.type === 'edit') {
    const updated = createStandaloneReminder(item.id, action.details);
    return {
      ...item,
      ...updated,
      alertAt:
        updated.scheduledAt === item.scheduledAt ? item.alertAt : updated.scheduledAt,
      status: item.status,
      ...(item.seriesId ? { slotAt: item.slotAt ?? item.scheduledAt } : {}),
      revision,
    };
  }
  if (item.status === 'paused') {
    return action.type === 'resume' ? { ...item, status: 'scheduled', revision } : item;
  }
  switch (action.type) {
    case 'resume':
      return item;
    case 'pause':
      return { ...item, status: 'paused', revision };
    case 'confirm':
      return { ...item, status: 'confirmed', resolvedAt: now, revision };
    case 'dismiss':
      return { ...item, status: 'dismissed', resolvedAt: now, revision };
    case 'snooze':
      checkInstant(action.until);
      if (!isStandaloneReminderDue(item, now) || action.until <= now) {
        throw new RangeError('Invalid snooze time');
      }
      return { ...item, alertAt: action.until, revision };
  }
};
