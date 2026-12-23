import { expect, type Locator, type Page } from '@playwright/test';

/** Order of the meal cards in the planner. */
export const LUNCH = 1;

export const openPlanner = async (page: Page): Promise<Locator> => {
  await page.goto('/#/nutrition');
  const modes = page.locator('nutrition-page .top segmented-button-group button');
  await modes.nth(1).click();
  const planner = page.locator('nutrition-planner');
  await expect(planner).toBeVisible();
  return planner;
};

export const mealCard = (page: Page, meal: number): Locator =>
  page.locator('nutrition-planner section.card:has(ul)').nth(meal);

export const planItems = (page: Page, meal: number): Locator =>
  mealCard(page, meal).locator('li .name');

/** Picks the first match in the food dialog the caller already opened. */
export const pickFood = async (page: Page, query: string): Promise<void> => {
  const dialog = page.locator('dialog-nutrition-add-food');
  await dialog.locator('input[type="search"]').fill(query);
  await dialog.locator('.results .result', { hasText: query }).first().click();
  await expect(dialog.locator('.food-name')).toBeVisible();
  await dialog.locator('mat-dialog-actions button[color="primary"]').click();
  await expect(dialog).toBeHidden();
};

export const planFood = async (
  page: Page,
  meal: number,
  query: string,
): Promise<void> => {
  await mealCard(page, meal).locator('button:has(mat-icon:text-is("add"))').click();
  await pickFood(page, query);
};

/** Repeats the open day every day. */
export const repeatDaily = async (page: Page): Promise<void> => {
  await page.locator('nutrition-planner button:has(mat-icon:text-is("repeat"))').click();
  const dialog = page.locator('dialog-plan-repeat');
  await dialog.locator('input[type="radio"]').nth(1).check();
  await dialog.locator('button[color="primary"]').click();
  await expect(dialog).toBeHidden();
};

export const shiftDay = async (page: Page, direction: 'prev' | 'next'): Promise<void> => {
  await page
    .locator('nutrition-planner .nav button')
    .nth(direction === 'prev' ? 0 : 1)
    .click();
};
