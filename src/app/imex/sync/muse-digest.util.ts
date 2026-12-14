import { Task } from '../../features/tasks/task.model';

export interface MuseDigestTask {
  id: string;
  title: string;
  dueDay?: string;
  dueWithTime?: number;
  remindAt?: number;
  priority?: 'high' | 'medium' | 'low';
  /** Last-modified epoch ms, so a write command can detect a conflict. */
  modified?: number;
}

export const MUSE_TITLE_MAX_CHARS = 300;
export const MUSE_MAX_TASKS = 2000;

const toPriority = (p: Task['priority']): MuseDigestTask['priority'] => {
  if (p === 3 || p === 'high') return 'high';
  if (p === 2 || p === 'medium') return 'medium';
  if (p === 1 || p === 'low') return 'low';
  return undefined;
};

/**
 * The only task data the Muse integration sends: open tasks that have a due
 * day, a due time or a reminder, with title and priority. Notes, time spent,
 * projects and finances never leave through this path.
 */
export const buildMuseDigest = (tasks: Task[]): MuseDigestTask[] => {
  const out: MuseDigestTask[] = [];
  for (const task of tasks) {
    if (task.isDone) continue;
    const dueWithTime = task.dueWithTime || undefined;
    const dueDay = !dueWithTime && task.dueDay ? task.dueDay : undefined;
    const remindAt = task.remindAt || undefined;
    if (!dueWithTime && !dueDay && !remindAt) continue;
    const item: MuseDigestTask = {
      id: task.id,
      title: (task.title || '').slice(0, MUSE_TITLE_MAX_CHARS),
    };
    if (dueWithTime) item.dueWithTime = dueWithTime;
    if (dueDay) item.dueDay = dueDay;
    if (remindAt) item.remindAt = remindAt;
    const priority = toPriority(task.priority);
    if (priority) item.priority = priority;
    if (task.modified && task.modified > 0) item.modified = task.modified;
    out.push(item);
    if (out.length >= MUSE_MAX_TASKS) break;
  }
  return out;
};
