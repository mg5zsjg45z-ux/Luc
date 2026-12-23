import { type Page } from '@playwright/test';
import { expect, test as base } from '../../fixtures/test.fixture';
import { skipOnboardingForE2E, waitForAppReady } from '../../utils/waits';

/**
 * Free focus: a focus session without a task. A task used earlier must never be
 * resumed by any path (start, resume, after a break, next cycle, reload).
 */

const MINUTE = 60 * 1000;
// Timer readings may lag the fake clock by a tick.
const near = (ms: number): number => ms - 3000;

type State = {
  tasks: {
    currentTaskId: string | null;
    entities: Record<string, { title: string; timeSpent: number; isDone: boolean }>;
  };
  focusMode: {
    currentCycle: number;
    lastCompletedDuration: number;
    timer: { isRunning: boolean; elapsed: number; purpose: string | null };
  };
  metric: { entities: Record<string, { focusSessions?: number[] }> };
};
type HelperWindow = Window & {
  __e2eTestHelpers: {
    store: {
      dispatch: (action: { type: string; [key: string]: unknown }) => void;
      subscribe: (cb: (state: State) => void) => { unsubscribe: () => void };
    };
  };
};

const testOn = (platform: 'ios' | 'web'): typeof base =>
  base.extend({
    page: async ({ isolatedContext }, use) => {
      const page = await isolatedContext.newPage();
      const morning = new Date();
      morning.setHours(10, 0, 0, 0);
      await page.clock.install({ time: morning });
      // No launch animation: Start acts immediately.
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.addInitScript(skipOnboardingForE2E);
      if (platform === 'ios') {
        // Session persistence across reloads only exists on iOS.
        await page.addInitScript(() => {
          (
            window as unknown as { CapacitorCustomPlatform: { name: string } }
          ).CapacitorCustomPlatform = { name: 'ios' };
        });
      }
      try {
        // Luc boots into the Planner; these tests work from the Today list.
        await page.goto('/#/tag/TODAY/tasks');
        await waitForAppReady(page);
        await use(page);
      } finally {
        await page.close();
      }
    },
  });
const test = testOn('web');
const iosTest = testOn('ios');

const read = async (page: Page): Promise<State> => {
  await page.waitForFunction(
    () => !!(window as unknown as HelperWindow).__e2eTestHelpers,
  );
  return page.evaluate(() => {
    let state!: State;
    (window as unknown as HelperWindow).__e2eTestHelpers.store
      .subscribe((value) => (state = value))
      .unsubscribe();
    return {
      tasks: state.tasks,
      focusMode: state.focusMode,
      metric: state.metric,
    };
  });
};
const dispatch = (
  page: Page,
  action: { type: string; [key: string]: unknown },
): Promise<void> =>
  page.evaluate(
    (a) => (window as unknown as HelperWindow).__e2eTestHelpers.store.dispatch(a),
    action,
  );

const OLD = 'Used before';
// Luc defaults to Portuguese; accept either language.
const FREE = /Foco livre|Free focus/;
const taskIdByTitle = async (page: Page, title: string): Promise<string> =>
  Object.entries((await read(page)).tasks.entities).find(([, t]) =>
    t.title.endsWith(title),
  )![0];
const timeSpentOf = async (page: Page, id: string): Promise<number> =>
  (await read(page)).tasks.entities[id].timeSpent;
const currentTaskId = async (page: Page): Promise<string | null> =>
  (await read(page)).tasks.currentTaskId;
const elapsed = async (page: Page): Promise<number> =>
  (await read(page)).focusMode.timer.elapsed;

const main = (page: Page): ReturnType<Page['locator']> => page.locator('focus-mode-main');
const freeLabel = (page: Page): ReturnType<Page['locator']> =>
  main(page).locator('.task-title-placeholder');

/** Track a task for a moment and stop, so it is the "last used" one. */
const useTaskBefore = async (page: Page, title = OLD): Promise<string> => {
  const id = await taskIdByTitle(page, title);
  await dispatch(page, { type: '[Task] SetCurrentTask', id });
  await page.clock.fastForward(5000);
  await dispatch(page, { type: '[Task] UnsetCurrentTask' });
  return id;
};

const openFocus = async (page: Page, mode: string): Promise<void> => {
  await dispatch(page, { type: '[FocusMode] Show Overlay' });
  await main(page).waitFor();
  await dispatch(page, { type: '[FocusMode] Set Mode', mode });
};

const startFree = async (page: Page, mode: string): Promise<void> => {
  await openFocus(page, mode);
  await expect(freeLabel(page)).toContainText(FREE);
  const play = main(page).locator('button.play-button');
  await expect(play).toBeEnabled();
  await play.click();
  await expect.poll(async () => (await read(page)).focusMode.timer.isRunning).toBe(true);
};

const expectFreeAndUntouched = async (
  page: Page,
  oldId: string,
  spent: number,
): Promise<void> => {
  expect(await currentTaskId(page)).toBeNull();
  expect(await timeSpentOf(page, oldId)).toBe(spent);
};

const pause = (page: Page): Promise<void> =>
  main(page).locator('.pause-resume-btn:has-text("pause")').click();
const resume = (page: Page): Promise<void> =>
  main(page).locator('.pause-resume-btn:has-text("play_arrow")').click();

const skipBreak = (page: Page): Promise<void> =>
  page.locator('focus-mode-break button:has-text("skip_next")').click();

const passTime = async (page: Page, ms: number): Promise<void> => {
  const before = await elapsed(page);
  await page.clock.fastForward(ms);
  await expect.poll(() => elapsed(page)).toBeGreaterThanOrEqual(before + ms - 1500);
};

for (const mode of ['Pomodoro', 'Countdown', 'Flowtime']) {
  test(`${mode} starts, pauses and resumes without a task`, async ({
    page,
    workViewPage,
  }) => {
    await workViewPage.waitForTaskList();
    await workViewPage.addTask(OLD);
    const oldId = await useTaskBefore(page);
    const spent = await timeSpentOf(page, oldId);

    await startFree(page, mode);
    await passTime(page, 2 * MINUTE);
    await expectFreeAndUntouched(page, oldId, spent);

    await pause(page);
    await resume(page);
    await expect
      .poll(async () => (await read(page)).focusMode.timer.isRunning)
      .toBe(true);
    await passTime(page, MINUTE);
    await expectFreeAndUntouched(page, oldId, spent);
    await expect(freeLabel(page)).toContainText(FREE);
  });
}

test('a session without a task counts in the focus stats of the day', async ({
  page,
  workViewPage,
}) => {
  await workViewPage.waitForTaskList();
  await workViewPage.addTask(OLD);
  const oldId = await useTaskBefore(page);
  const spent = await timeSpentOf(page, oldId);

  await startFree(page, 'Countdown');
  await passTime(page, 3 * MINUTE);
  await main(page).locator('.complete-session-btn').click();

  const logged = async (): Promise<number> =>
    Object.values((await read(page)).metric.entities)
      .flatMap((m) => m.focusSessions ?? [])
      .reduce((sum, d) => sum + d, 0);
  await expect.poll(logged).toBeGreaterThanOrEqual(near(3 * MINUTE));
  await expect(page.locator('focus-mode-session-done')).toContainText(FREE);
  await expect(page.locator('focus-mode-session-done')).not.toContainText(OLD);
  await expectFreeAndUntouched(page, oldId, spent);
});

test('Pomodoro without a task goes through the break into a second cycle', async ({
  page,
  workViewPage,
}) => {
  await workViewPage.waitForTaskList();
  await workViewPage.addTask(OLD);
  const oldId = await useTaskBefore(page);
  const spent = await timeSpentOf(page, oldId);

  await startFree(page, 'Pomodoro');
  await page.clock.fastForward(26 * MINUTE);
  await expect(page.locator('focus-mode-break')).toBeVisible();
  await expectFreeAndUntouched(page, oldId, spent);

  await skipBreak(page);
  // Second cycle: started by the app, or by the user from the setup screen.
  const play = main(page).locator('button.play-button');
  await expect(main(page)).toBeVisible();
  if (await play.isVisible()) {
    await play.click();
  }
  await expect.poll(async () => (await read(page)).focusMode.timer.purpose).toBe('work');
  expect((await read(page)).focusMode.currentCycle).toBe(2);
  await passTime(page, MINUTE);
  await expectFreeAndUntouched(page, oldId, spent);
});

test('picking a task mid-session keeps the clock and counts from then on', async ({
  page,
  workViewPage,
}) => {
  await workViewPage.waitForTaskList();
  await workViewPage.addTask(OLD);
  await workViewPage.addTask('Chosen later');
  const chosenId = await taskIdByTitle(page, 'Chosen later');

  await startFree(page, 'Countdown');
  await passTime(page, 5 * MINUTE);

  await freeLabel(page).click();
  const input = page.locator('focus-mode-task-selector input');
  await input.fill('Chosen');
  await page.getByRole('option', { name: /Chosen later/ }).click();
  await expect.poll(() => currentTaskId(page)).toBe(chosenId);
  expect(await elapsed(page)).toBeGreaterThanOrEqual(near(5 * MINUTE));

  await passTime(page, 2 * MINUTE);
  const spent = await timeSpentOf(page, chosenId);
  expect(spent).toBeGreaterThanOrEqual(near(2 * MINUTE));
  expect(spent).toBeLessThan(3 * MINUTE);

  // With a task chosen, pause and resume keep working on it.
  await pause(page);
  await expect.poll(() => currentTaskId(page)).toBeNull();
  await resume(page);
  await expect.poll(() => currentTaskId(page)).toBe(chosenId);
});

for (const state of ['running', 'paused']) {
  test(`completing the task of a ${state} session continues as free focus`, async ({
    page,
    workViewPage,
  }) => {
    await workViewPage.waitForTaskList();
    await workViewPage.addTask(OLD);
    await workViewPage.addTask('Finish me');
    const oldId = await useTaskBefore(page);
    const oldSpent = await timeSpentOf(page, oldId);
    const id = await taskIdByTitle(page, 'Finish me');

    await openFocus(page, 'Countdown');
    await dispatch(page, {
      type: '[FocusMode] Start Session',
      duration: 25 * MINUTE,
      taskId: id,
    });
    await expect.poll(() => currentTaskId(page)).toBe(id);
    await passTime(page, 4 * MINUTE);
    if (state === 'paused') {
      await pause(page);
    }

    await main(page).locator('focus-mode-task-row button:has-text("done")').click();
    await expect
      .poll(async () => (await read(page)).tasks.entities[id].isDone)
      .toBe(true);
    // The suggestion is optional.
    await page.keyboard.press('Escape');
    if (state === 'paused') {
      await resume(page);
    }

    await expect(freeLabel(page)).toContainText(FREE);
    await expect
      .poll(async () => (await read(page)).focusMode.timer.isRunning)
      .toBe(true);
    expect(await elapsed(page)).toBeGreaterThanOrEqual(near(4 * MINUTE));
    await passTime(page, MINUTE);
    await pause(page);
    await resume(page);
    await expectFreeAndUntouched(page, oldId, oldSpent);
  });
}

iosTest(
  'a session without a task comes back without a task after a reload',
  async ({ page, workViewPage }) => {
    await workViewPage.waitForTaskList();
    await workViewPage.addTask(OLD);
    const oldId = await useTaskBefore(page);
    const spent = await timeSpentOf(page, oldId);

    await startFree(page, 'Pomodoro');
    await passTime(page, 5 * MINUTE);

    await page.reload();
    await workViewPage.waitForTaskList();
    await expect
      .poll(async () => (await read(page)).focusMode.timer.isRunning)
      .toBe(true);
    await expectFreeAndUntouched(page, oldId, spent);

    // The restored choice still holds through the break and the next cycle.
    await dispatch(page, { type: '[FocusMode] Show Overlay' });
    await page.clock.fastForward(21 * MINUTE);
    await expect(page.locator('focus-mode-break')).toBeVisible();
    await skipBreak(page);
    const play = main(page).locator('button.play-button');
    await expect(main(page)).toBeVisible();
    if (await play.isVisible()) {
      await play.click();
    }
    await expect
      .poll(async () => (await read(page)).focusMode.timer.purpose)
      .toBe('work');
    await passTime(page, MINUTE);
    await expectFreeAndUntouched(page, oldId, spent);
  },
);
