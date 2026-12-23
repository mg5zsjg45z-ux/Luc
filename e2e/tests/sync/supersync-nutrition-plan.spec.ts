import { expect, test } from '../../fixtures/supersync.fixture';
import {
  closeClient,
  createSimulatedClient,
  createTestUser,
  getSuperSyncConfig,
  type SimulatedE2EClient,
} from '../../utils/supersync-helpers';
import {
  LUNCH,
  mealCard,
  openPlanner,
  planFood,
  planItems,
  repeatDaily,
} from '../../utils/nutrition-plan-helpers';

const DINNER = 3;

test.describe('@supersync nutrition plan', () => {
  test('reaches the other device, and confirming on both does not log it twice', async ({
    browser,
    baseURL,
    testRunId,
  }) => {
    test.slow();
    const clients: SimulatedE2EClient[] = [];
    try {
      const config = {
        ...getSuperSyncConfig(await createTestUser(testRunId)),
        isEncryptionEnabled: false,
        enableWebSocket: false,
      };
      const a = await createSimulatedClient(browser, baseURL!, 'A', testRunId);
      clients.push(a);
      await a.sync.setupSuperSync(config);
      await openPlanner(a.page);
      await planFood(a.page, LUNCH, 'Arroz');
      await repeatDaily(a.page);
      await a.sync.syncAndWait();

      const b = await createSimulatedClient(browser, baseURL!, 'B', testRunId);
      clients.push(b);
      await b.sync.setupSuperSync(config);
      await openPlanner(b.page);
      await expect(planItems(b.page, LUNCH)).toHaveCount(1);

      // Both devices confirm the same meal while apart; B also plans dinner.
      for (const client of clients) {
        await mealCard(client.page, LUNCH).locator('button[mat-stroked-button]').click();
        const dialog = client.page.locator('dialog-plan-confirm');
        await dialog.locator('button[color="primary"]').click();
        await expect(mealCard(client.page, LUNCH).locator('.done')).toBeVisible();
      }
      await planFood(b.page, DINNER, 'Alface');
      await b.page.locator('dialog-plan-choice mat-dialog-actions button').nth(1).click();
      await expect(planItems(b.page, DINNER)).toHaveCount(1);

      for (const client of [a, b, a, b]) await client.sync.syncAndWait();

      for (const client of clients) {
        await openPlanner(client.page);
        await expect(planItems(client.page, LUNCH)).toHaveCount(1);
        await expect(planItems(client.page, DINNER)).toHaveCount(1);
        await client.page
          .locator('nutrition-page .top segmented-button-group button')
          .nth(0)
          .click();
        await expect(
          client.page.locator('nutrition-meal-list').nth(LUNCH).locator('li'),
        ).toHaveCount(1);
      }
    } finally {
      for (const client of clients) await closeClient(client);
    }
  });
});
