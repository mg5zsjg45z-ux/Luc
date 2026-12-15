import { expect, test } from '../../fixtures/supersync.fixture';
import {
  closeClient,
  createSimulatedClient,
  createTestUser,
  getLocalOpLogSummary,
  getSuperSyncConfig,
  type SimulatedE2EClient,
} from '../../utils/supersync-helpers';
import { blockBackgroundSync } from '../../utils/time-preserving-resolution-helpers';
import { waitForAppReady } from '../../utils/waits';

const openNutrition = async (client: SimulatedE2EClient): Promise<void> => {
  await client.page.goto('/#/nutrition');
  await expect(client.page.locator('nutrition-page .weight-input input')).toBeVisible();
};

const pendingOps = async (client: SimulatedE2EClient): Promise<number> =>
  (await getLocalOpLogSummary(client.page)).filter(
    (op) => op.entityType === 'PLUGIN_USER_DATA' && !op.isSynced,
  ).length;

const record = async (
  client: SimulatedE2EClient,
  action: () => Promise<void>,
): Promise<void> => {
  const before = await pendingOps(client);
  await action();
  await expect.poll(() => pendingOps(client)).toBeGreaterThan(before);
};

const weight = (client: SimulatedE2EClient) =>
  client.page.locator('nutrition-page .weight-input input');
const exercise = (client: SimulatedE2EClient) =>
  client.page.locator('nutrition-page .exercise-result input');
const water = (client: SimulatedE2EClient) =>
  client.page.locator('nutrition-page .two-col .luc-big');

const addFoodDialog = async (client: SimulatedE2EClient) => {
  await client.page.locator('nutrition-meal-list .meal-head button').first().click();
  const dialog = client.page.locator('dialog-nutrition-add-food');
  await expect(dialog).toBeVisible();
  return dialog;
};

const createCustomFood = async (
  client: SimulatedE2EClient,
  name: string,
): Promise<void> => {
  const dialog = await addFoodDialog(client);
  await dialog.locator('button.create').click();
  await dialog.locator('input[name="name"]').fill(name);
  await dialog.locator('input[name="kcal"]').fill('100');
  await dialog.locator('button[type="submit"]').click();
  await expect(dialog.locator('.food-name')).toHaveText(name);
  await dialog.locator('button[mat-dialog-close]').click();
  await expect(dialog).toBeHidden();
};

const customFoodNames = async (client: SimulatedE2EClient): Promise<string[]> => {
  const dialog = await addFoodDialog(client);
  await dialog.locator('input[type="search"]').fill('lucteste');
  const names = dialog.locator('.results .result .name');
  await expect(names.first()).toBeVisible();
  // Only the food's own text, without the "custom" badge next to it.
  const found = await names.evaluateAll((els) =>
    els.map((el) =>
      [...el.childNodes]
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent ?? '')
        .join('')
        .trim(),
    ),
  );
  await dialog.locator('button[mat-dialog-close]').click();
  await expect(dialog).toBeHidden();
  return found;
};

test.describe('@supersync nutrition concurrent monthly logs', () => {
  for (const uploadOrder of ['A-first', 'B-first'] as const) {
    test(`preserves independent edits after sync and restart (${uploadOrder})`, async ({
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
        await a.page.addInitScript(blockBackgroundSync);
        await openNutrition(a);
        await record(a, async () => {
          await weight(a).fill('80');
          await weight(a).press('Tab');
        });
        await a.sync.syncAndWait();

        const b = await createSimulatedClient(browser, baseURL!, 'B', testRunId);
        clients.push(b);
        await b.sync.setupSuperSync(config);
        await b.page.addInitScript(blockBackgroundSync);
        await openNutrition(b);
        await expect(weight(b)).toHaveValue('80');

        await record(a, async () => {
          await a.page
            .locator('nutrition-page .two-col')
            .getByRole('button', { name: /\+250 ml/ })
            .click();
        });
        await record(b, async () => {
          await exercise(b).fill('123');
          await exercise(b).press('Tab');
        });
        await expect(water(a)).toHaveText('250 ml');
        await expect(exercise(b)).toHaveValue('123');
        await expect(exercise(a)).toHaveValue('');
        await expect(water(b)).toHaveText('0 ml');

        const order = uploadOrder === 'A-first' ? [a, b] : [b, a];
        for (const client of [...order, ...order]) {
          await client.sync.syncAndWait();
        }

        for (const client of clients) {
          await client.page.reload({ waitUntil: 'domcontentloaded' });
          // The reload keeps the Nutrition route, so only wait for the app shell.
          await waitForAppReady(client.page, { ensureRoute: false });
          await openNutrition(client);
          await expect(weight(client)).toHaveValue('80');
          await expect(water(client)).toHaveText('250 ml');
          await expect(exercise(client)).toHaveValue('123');
        }
      } finally {
        for (const client of clients) {
          await closeClient(client);
        }
      }
    });
  }

  for (const uploadOrder of ['A-first', 'B-first'] as const) {
    test(`keeps custom foods created on both devices (${uploadOrder})`, async ({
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
        await a.page.addInitScript(blockBackgroundSync);
        await openNutrition(a);
        await record(a, () => createCustomFood(a, 'lucteste base'));
        await a.sync.syncAndWait();

        const b = await createSimulatedClient(browser, baseURL!, 'B', testRunId);
        clients.push(b);
        await b.sync.setupSuperSync(config);
        await b.page.addInitScript(blockBackgroundSync);
        await openNutrition(b);
        expect(await customFoodNames(b)).toContain('lucteste base');

        await record(a, () => createCustomFood(a, 'lucteste alfa'));
        await record(b, () => createCustomFood(b, 'lucteste beta'));

        const order = uploadOrder === 'A-first' ? [a, b] : [b, a];
        for (const client of [...order, ...order]) {
          await client.sync.syncAndWait();
        }

        for (const client of clients) {
          await client.page.reload({ waitUntil: 'domcontentloaded' });
          await waitForAppReady(client.page, { ensureRoute: false });
          await openNutrition(client);
          await expect
            .poll(async () => (await customFoodNames(client)).sort())
            .toEqual(['lucteste alfa', 'lucteste base', 'lucteste beta']);
        }
      } finally {
        for (const client of clients) {
          await closeClient(client);
        }
      }
    });
  }
});
