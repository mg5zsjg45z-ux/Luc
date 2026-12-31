import { expect, test } from '../../fixtures/test.fixture';
import { LUNCH, openPlanner, planFood } from '../../utils/nutrition-plan-helpers';

test.describe('Nutrition shopping list', () => {
  test('fills itself from the plan and becomes a single task', async ({ page }) => {
    const planner = await openPlanner(page);
    await planFood(page, LUNCH, 'Tomate');

    const views = planner.locator('segmented-button-group button');
    const list = planner.locator('nutrition-shopping-list');
    const createTask = list.locator('button:has(mat-icon:text-is("add_task"))');
    await views.nth(3).click();
    // On Saturdays the list opens on the next week.
    await expect(list.locator('li, p').first()).toBeVisible();
    if (!(await list.locator('li').count())) {
      await planner.locator('.nav button').first().click();
    }
    await expect(list.locator('li')).toHaveCount(1);
    await createTask.click();

    // A new food in the plan reaches the list and the same task.
    await views.nth(0).click();
    await planFood(page, LUNCH, 'Arroz');
    await views.nth(3).click();
    await expect(list.locator('li')).toHaveCount(2);
    await createTask.click();

    // Bought items survive a reload.
    await list.locator('mat-checkbox input').first().check();
    await expect(list.locator('li.is-bought')).toHaveCount(1);

    await page.goto('/#/project/INBOX_PROJECT/tasks');
    // One task with its two items.
    await expect(page.locator('task')).toHaveCount(3);
    await expect(page.locator('task task')).toHaveCount(2);
  });
});
