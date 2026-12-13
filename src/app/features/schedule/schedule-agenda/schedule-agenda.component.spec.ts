import { agendaItemsForDay } from './schedule-agenda.component';
import { ScheduleDay, SVE } from '../schedule.model';
import { SVEType } from '../schedule.const';
import { DEFAULT_TASK } from '../../tasks/task.model';

describe('agendaItemsForDay', () => {
  const makeDay = (entries: SVE[]): ScheduleDay => ({
    dayDate: '2026-12-12',
    isToday: true,
    entries,
    beyondBudgetTasks: [],
  });

  it('sorts timed events and keeps untimed work after them without duplicates', () => {
    const untimed = { ...DEFAULT_TASK, projectId: null, id: 'task', title: 'Study' };
    const early = {
      ...DEFAULT_TASK,
      projectId: null,
      id: 'early',
      title: 'Early',
      dueWithTime: 100,
    };
    const late = {
      ...DEFAULT_TASK,
      projectId: null,
      id: 'late',
      title: 'Late',
      dueWithTime: 200,
    };
    const day = makeDay([
      { id: late.id, type: SVEType.ScheduledTask, start: 200, duration: 1, data: late },
      { id: untimed.id, type: SVEType.Task, start: 50, duration: 1, data: untimed },
      { id: early.id, type: SVEType.ScheduledTask, start: 100, duration: 1, data: early },
    ]);
    day.tray = { tasks: [untimed], repeatCfgs: [], plannedMs: 0 };
    expect(agendaItemsForDay(day).map(({ title, start }) => ({ title, start }))).toEqual([
      { title: 'Early', start: 100 },
      { title: 'Late', start: 200 },
      { title: 'Study', start: null },
    ]);
  });

  it('includes tray and overflow tasks when no time slot is available', () => {
    const task = { ...DEFAULT_TASK, projectId: null, id: 'task', title: 'Study' };
    const day = makeDay([]);
    day.tray = { tasks: [task], repeatCfgs: [], plannedMs: 0 };
    day.beyondBudgetTasks = [task];
    expect(agendaItemsForDay(day)).toEqual([
      { key: 'item:task', title: 'Study', start: null },
    ]);
  });

  it('returns no rows for an empty day', () => {
    expect(agendaItemsForDay(makeDay([]))).toEqual([]);
  });
});
