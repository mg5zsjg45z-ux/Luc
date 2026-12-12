import { Task } from '../tasks/task.model';
import { toStatsTask } from './stats-data.service';
import { scheduleProgress } from './stats-time.util';

describe('toStatsTask (tarefas com horário)', () => {
  const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
  const base = { id: 't', projectId: 'p', isDone: false } as Task;

  it('usa o dia do horário quando a tarefa só tem dueWithTime', () => {
    const ms = Date.UTC(2026, 11, 11, 14, 0);
    const st = toStatsTask({ ...base, dueWithTime: ms } as Task, dayOf);
    expect(st.dueDay).toBe('2026-12-11');
  });

  it('prefere dueDay quando existe', () => {
    const st = toStatsTask(
      { ...base, dueDay: '2026-12-01', dueWithTime: 1 } as Task,
      dayOf,
    );
    expect(st.dueDay).toBe('2026-12-01');
  });

  it('tarefa com horário pendente de ontem conta como atrasada', () => {
    const ms = Date.UTC(2026, 11, 11, 14, 0);
    const st = toStatsTask({ ...base, dueWithTime: ms } as Task, dayOf);
    const p = scheduleProgress([st], '2026-12-12', dayOf);
    expect(p?.overdue).toBe(1);
    expect(p?.plannedEnd).toBe('2026-12-11');
  });
});
