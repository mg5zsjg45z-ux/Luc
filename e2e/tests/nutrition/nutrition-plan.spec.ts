import * as fs from 'fs';
import { expect, test } from '../../fixtures/test.fixture';
import { ImportPage } from '../../pages/import.page';
import type { Page } from '@playwright/test';
import {
  LUNCH,
  mealCard,
  openPlanner,
  pickFood,
  planFood,
  planItems,
  repeatDaily,
  shiftDay,
} from '../../utils/nutrition-plan-helpers';

/** Luc shows import/export straight in the "Sync & Backup" tab. */
const openBackupSettings = async (page: Page): Promise<void> => {
  await page.goto('/#/config');
  await page.locator('.mat-mdc-tab:has(mat-icon:has-text("cloud_sync"))').click();
  await page.locator('collapsible .collapsible-header', { hasText: /Import/ }).click();
  await expect(page.locator('file-imex')).toBeVisible();
};

/**
 * O navegador de teste nega o armazenamento persistente e o Luc avisa com um
 * snack (só na web) que ocuparia o lugar do "Desfazer".
 */
const grantPersistence = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    navigator.storage.persist = async () => true;
    navigator.storage.persisted = async () => true;
  });
  // O fixture já abriu o app: só uma recarga aplica o script.
  await page.reload();
};

test.describe('Nutrition planning', () => {
  test('keeps the plan apart from the log and only adds what is confirmed', async ({
    page,
  }) => {
    await page.goto('/#/nutrition');
    const loggedLunch = page.locator('nutrition-meal-list').nth(LUNCH).locator('li');
    await page
      .locator('nutrition-meal-list')
      .nth(LUNCH)
      .locator('.meal-head button')
      .click();
    await pickFood(page, 'Alface');
    await expect(loggedLunch).toHaveCount(1);
    const loggedBefore = await loggedLunch.locator('.e-name').innerText();

    await openPlanner(page);
    await planFood(page, LUNCH, 'Arroz');
    await expect(planItems(page, LUNCH)).toHaveCount(1);

    // Planning alone does not count as eaten.
    const modes = page.locator('nutrition-page .top segmented-button-group button');
    await modes.nth(0).click();
    await expect(loggedLunch).toHaveCount(1);

    await modes.nth(1).click();
    await mealCard(page, LUNCH).locator('button[mat-stroked-button]').click();
    const dialog = page.locator('dialog-plan-confirm');
    await expect(dialog.locator('.notice')).toContainText(loggedBefore);
    await dialog.locator('input[type="number"]').fill('150');
    await dialog.locator('button[color="primary"]').click();
    await expect(mealCard(page, LUNCH).locator('.done')).toBeVisible();

    await modes.nth(0).click();
    await expect(loggedLunch).toHaveCount(2);
    await expect(loggedLunch.nth(0).locator('.e-name')).toHaveText(loggedBefore);
    await expect(loggedLunch.nth(0).locator('input')).toHaveValue('100');
    await expect(loggedLunch.nth(1).locator('input')).toHaveValue('150');
  });

  test('changes a repeated day alone or from that day on', async ({ page }) => {
    await openPlanner(page);
    await planFood(page, LUNCH, 'Arroz');
    await repeatDaily(page);

    const answerScope = (index: number): Promise<void> =>
      page.locator('dialog-plan-choice mat-dialog-actions button').nth(index).click();

    await shiftDay(page, 'next');
    await expect(planItems(page, LUNCH)).toHaveCount(1);
    await planFood(page, LUNCH, 'Alface');
    await answerScope(1); // only this day
    await expect(planItems(page, LUNCH)).toHaveCount(2);

    await shiftDay(page, 'next');
    await expect(planItems(page, LUNCH)).toHaveCount(1);
    await planFood(page, LUNCH, 'Banana');
    await answerScope(2); // from this day on
    await expect(planItems(page, LUNCH)).toHaveCount(2);

    await shiftDay(page, 'next');
    await expect(planItems(page, LUNCH)).toHaveCount(2);
    await expect(planItems(page, LUNCH).nth(1)).toContainText('Banana');
    await shiftDay(page, 'prev');
    await shiftDay(page, 'prev');
    await expect(planItems(page, LUNCH).nth(1)).toContainText('Alface');
  });

  test('is part of the backup', async ({ page }) => {
    await openPlanner(page);
    // Empate entre repetições é decidido pelo id. Ids decrescentes fazem a que é
    // criada depois vencer, se ela sobreviver por engano à restauração.
    await page.evaluate(() => {
      let next = 999_999;
      crypto.randomUUID = () =>
        `00000000-0000-4000-8000-${String(next--).padStart(12, '0')}`;
    });
    await planFood(page, LUNCH, 'Arroz');
    await repeatDaily(page);
    const planned = await planItems(page, LUNCH).innerText();

    const importPage = new ImportPage(page);
    await openBackupSettings(page);
    const download = page.waitForEvent('download');
    await importPage.exportBackupBtn.click();
    const path = await (await download).path();
    const backup = fs.readFileSync(path, 'utf-8');
    expect(backup).toContain('luc-nutrition:plan:rule:');

    // Change the plan, then restore: the saved plan comes back.
    await openPlanner(page);
    await mealCard(page, LUNCH).locator('li button').click();
    await page.locator('dialog-plan-choice mat-dialog-actions button').nth(2).click();
    await expect(planItems(page, LUNCH)).toHaveCount(0);

    await openBackupSettings(page);
    await importPage.importBackupFile(path);
    await openPlanner(page);
    await expect(planItems(page, LUNCH)).toHaveText([planned]);
  });

  test('imports a plan file day by day and can undo it', async ({ page }) => {
    await grantPersistence(page);
    const day = (foodId: string): object => ({
      refeicoes: [{ tipo: 'lunch', itens: [{ foodId, nome: 'x', gramas: 100 }] }],
    });
    await openPlanner(page);
    await page.locator('nutrition-planner input[type="file"]').setInputFiles({
      name: 'plan.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ dias: [day('3'), day('488')] })),
    });
    const dialog = page.locator('dialog-plan-import');
    await expect(dialog.locator('li')).toHaveCount(2);
    await dialog.locator('button[color="primary"]').click();
    await expect(dialog).toBeHidden();

    await expect(planItems(page, LUNCH)).toContainText(['Arroz']);
    await shiftDay(page, 'next');
    await expect(planItems(page, LUNCH)).toContainText(['Ovo']);

    await page.locator('snack-custom button.action').click();
    await expect(planItems(page, LUNCH)).toHaveCount(0);
  });

  test('refuses a file that would leave a planned day empty', async ({ page }) => {
    await grantPersistence(page);
    const file = (
      foodId: string,
    ): { name: string; mimeType: string; buffer: Buffer } => ({
      name: 'plan.json',
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify({
          dias: [{ refeicoes: [{ tipo: 'lunch', itens: [{ foodId, gramas: 100 }] }] }],
        }),
      ),
    });
    await openPlanner(page);
    const input = page.locator('nutrition-planner input[type="file"]');
    await input.setInputFiles(file('3'));
    await page.locator('dialog-plan-import button[color="primary"]').click();
    await expect(planItems(page, LUNCH)).toContainText(['Arroz']);

    await input.setInputFiles(file('nope'));
    await expect(page.locator('snack-custom').filter({ hasText: 'nope' })).toBeVisible();
    await expect(page.locator('dialog-plan-import')).toHaveCount(0);
    await expect(planItems(page, LUNCH)).toContainText(['Arroz']);
  });
});
