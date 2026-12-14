import { Task } from '../../features/tasks/task.model';
import { buildMuseDigest } from './muse-digest.util';

const task = (p: Partial<Task>): Task =>
  ({ id: 'a', title: 'T', isDone: false, ...p }) as Task;

describe('buildMuseDigest', () => {
  it('keeps only open tasks with a due day, due time or reminder', () => {
    const out = buildMuseDigest([
      task({ id: '1', dueDay: '2026-12-12' }),
      task({ id: '2', dueWithTime: 1000, dueDay: '2026-12-12' }),
      task({ id: '3', remindAt: 2000, priority: 3 }),
      task({ id: '4' }),
      task({ id: '5', dueDay: '2026-12-12', isDone: true }),
    ]);
    expect(out.map((t) => t.id)).toEqual(['1', '2', '3']);
    expect(out[1]).toEqual({ id: '2', title: 'T', dueWithTime: 1000 });
    expect(out[2].priority).toBe('high');
  });

  it('never carries notes or other fields', () => {
    const [item] = buildMuseDigest([
      task({ dueDay: '2026-12-12', notes: 'secret', projectId: 'p', timeSpent: 5 }),
    ]);
    expect(Object.keys(item).sort()).toEqual(['dueDay', 'id', 'title']);
  });

  it('includes modified only when present and positive', () => {
    const out = buildMuseDigest([
      task({ id: '1', dueDay: '2026-12-12', modified: 1234 }),
      task({ id: '2', dueDay: '2026-12-12' }),
      task({ id: '3', dueDay: '2026-12-12', modified: 0 }),
    ]);
    expect(out[0].modified).toBe(1234);
    expect('modified' in out[1]).toBeFalse();
    expect('modified' in out[2]).toBeFalse();
  });

  it('cuts long titles', () => {
    const [item] = buildMuseDigest([
      task({ dueDay: '2026-12-12', title: 'x'.repeat(1000) }),
    ]);
    expect(item.title.length).toBe(300);
  });
});
