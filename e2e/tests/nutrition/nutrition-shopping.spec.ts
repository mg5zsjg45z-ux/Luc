import { expect, test } from '../../fixtures/test.fixture';
import {
  LUNCH,
  mealCard,
  openPlanner,
  planFood,
} from '../../utils/nutrition-plan-helpers';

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

  test('puts a custom food in the chosen section and keeps its name', async ({
    page,
  }) => {
    const planner = await openPlanner(page);
    await mealCard(page, LUNCH).locator('button:has(mat-icon:text-is("add"))').click();
    const dialog = page.locator('dialog-nutrition-add-food');
    await dialog.locator('button.create').click();
    await dialog.locator('input[name="name"]').fill('Tilápia #promo 30m');
    await dialog.locator('input[name="kcal"]').fill('128');
    await dialog.locator('mat-select').click();
    // Automatic, produce, meat, …
    await page.locator('mat-option').nth(2).click();
    await dialog.locator('mat-dialog-actions button[type="submit"]').click();
    await dialog.locator('mat-dialog-actions button[color="primary"]').click();
    await expect(dialog).toBeHidden();

    const list = planner.locator('nutrition-shopping-list');
    await planner.locator('segmented-button-group button').nth(3).click();
    await expect(list.locator('li, p').first()).toBeVisible();
    // On Saturdays the list opens on the next week.
    if (!(await list.locator('li').count())) {
      await planner.locator('.nav button').first().click();
    }
    await expect(list.locator('h3')).toHaveText(/Meat and fish|Carnes e peixes/);
    await list.locator('button:has(mat-icon:text-is("add_task"))').click();

    await page.goto('/#/project/INBOX_PROJECT/tasks');
    await expect(page.locator('task task')).toContainText('🥩 Tilápia #promo 30m: 100 g');
  });
});
