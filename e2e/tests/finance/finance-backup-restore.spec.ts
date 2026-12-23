import { expect, test } from '../../fixtures/test.fixture';
import { ImportPage } from '../../pages/import.page';
import type { Page } from '@playwright/test';

const openFinance = async (page: Page): Promise<void> => {
  await page.goto('/#/financas');
  await expect(page.locator('finance-page')).toBeVisible();
};

const addExpense = async (page: Page, text: string): Promise<void> => {
  const form = page.locator('finance-page form.quick');
  await form.locator('input[name="quick"]').fill(text);
  await form.locator('button[type="submit"]').click();
};

const openBackupSettings = async (page: Page): Promise<void> => {
  await page.goto('/#/config');
  await page.locator('.mat-mdc-tab:has(mat-icon:has-text("cloud_sync"))').click();
  await page.locator('collapsible .collapsible-header', { hasText: /Import/ }).click();
  await expect(page.locator('file-imex')).toBeVisible();
};

test.describe('Finance backup restore', () => {
  test('shows the restored entries right after an edit', async ({ page }) => {
    await openFinance(page);
    const entries = page.locator('finance-page .tx .desc');
    await addExpense(page, '10 padaria');
    await expect(entries).toContainText(['padaria']);

    const importPage = new ImportPage(page);
    await openBackupSettings(page);
    const download = page.waitForEvent('download');
    await importPage.exportBackupBtn.click();
    const path = await (await download).path();

    await openFinance(page);
    await addExpense(page, '20 farmacia');
    await expect(entries).toHaveCount(2);

    // Restored within seconds of the edit: what the backup lacks must not stay.
    await openBackupSettings(page);
    await importPage.importBackupFile(path);
    await openFinance(page);
    await expect(entries).toHaveCount(1);
    await expect(entries).toContainText(['padaria']);
  });
});
