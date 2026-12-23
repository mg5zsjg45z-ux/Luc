import * as actions from './focus-mode.actions';
import { focusModeReducer, initialState } from './focus-mode.reducer';
import { setCurrentTask } from '../../tasks/store/task.actions';
import { TaskSharedActions } from '../../../root-store/meta/task-shared.actions';

describe('focus mode reducer: free focus (session without a task)', () => {
  const run = (...list: Parameters<typeof focusModeReducer>[1][]): typeof initialState =>
    list.reduce(focusModeReducer, { ...initialState, pausedTaskId: 'old-task' });
  const free = actions.startFocusSession({ duration: 60000, taskId: null });
  const done = (id: string): ReturnType<typeof TaskSharedActions.updateTask> =>
    TaskSharedActions.updateTask({ task: { id, changes: { isDone: true } } });

  it('forgets the paused task when started explicitly without a task', () => {
    const state = run(free);
    expect(state.isFreeFocus).toBe(true);
    expect(state.pausedTaskId).toBeNull();
  });

  it('keeps the choice when the next start does not inform a task', () => {
    const state = run(
      free,
      actions.completeFocusSession({ isManual: false }),
      actions.startBreak({ duration: 1000 }),
      actions.completeBreak({}),
      actions.startFocusSession({ duration: 60000 }),
    );
    expect(state.isFreeFocus).toBe(true);
  });

  it('is left by tracking a task, without touching the clock', () => {
    const started = run(free);
    const state = focusModeReducer(started, setCurrentTask({ id: 'a' }));
    expect(state.isFreeFocus).toBe(false);
    expect(state.timer).toBe(started.timer);
  });

  it('is entered when the task of a paused session is completed', () => {
    const state = run(
      actions.startFocusSession({ duration: 60000, taskId: 'a' }),
      actions.pauseFocusSession({ pausedTaskId: 'a' }),
      done('a'),
    );
    expect(state.isFreeFocus).toBe(true);
    expect(state.pausedTaskId).toBeNull();
    expect(state.timer.purpose).toBe('work');
  });

  it('ignores completing some other task', () => {
    const state = run(
      actions.startFocusSession({ duration: 60000, taskId: 'a' }),
      actions.pauseFocusSession({ pausedTaskId: 'a' }),
      done('b'),
    );
    expect(state.isFreeFocus).toBe(false);
    expect(state.pausedTaskId).toBe('a');
  });

  it('is cleared when the session is cancelled', () => {
    expect(run(free, actions.cancelFocusSession()).isFreeFocus).toBe(false);
  });
});
