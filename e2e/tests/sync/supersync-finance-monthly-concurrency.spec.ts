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

const bootRoute = /#\/(planner|(?:tag|project)\/.+\/tasks|financas)(?:[/?#]|$)/;

const openFinance = async (client: SimulatedE2EClient): Promise<void> => {
  await client.page.goto('/#/financas');
  await expect(client.page.locator('finance-page input[name="quick"]')).toBeVisible();
  const listToggle = client.page.getByRole('button', {
    name: 'Trocar para a visão em lista',
  });
  if (await listToggle.isVisible()) await listToggle.click();
};

const row = (client: SimulatedE2EClient, desc: string) =>
  client.page.getByRole('checkbox', { name: `Selecionar: ${desc}`, exact: true });

const unsyncedFinanceOps = async (client: SimulatedE2EClient): Promise<number> =>
  (await getLocalOpLogSummary(client.page)).filter(
    (op) => op.entityType === 'PLUGIN_USER_DATA' && !op.isSynced,
  ).length;

const tagChip = (client: SimulatedE2EClient, tag: string) =>
  client.page.locator('finance-page .chips button', { hasText: `#${tag}` });

const addExpense = async (
  client: SimulatedE2EClient,
  desc: string,
  tag?: string,
): Promise<void> => {
  const before = await unsyncedFinanceOps(client);
  const input = client.page.locator('finance-page input[name="quick"]');
  // "#tag" creates the tag in the finance settings on the fly.
  await input.fill(tag ? `10 ${desc} #${tag}` : `10 ${desc}`);
  await input.press('Enter');
  await expect(row(client, desc)).toBeVisible();
  // The UI is optimistic. Wait for the real plugin op to reach IndexedDB.
  await expect.poll(() => unsyncedFinanceOps(client)).toBeGreaterThan(before);
};

test.describe('@supersync finance concurrent monthly expenses', () => {
  for (const uploadOrder of ['A-first', 'B-first'] as const) {
    test(`keeps both additions and both new tags after sync and restart (${uploadOrder})`, async ({
      browser,
      baseURL,
      testRunId,
    }) => {
      test.slow();
      const clients: SimulatedE2EClient[] = [];
      try {
        const config = {
          ...getSuperSyncConfig(await createTestUser(testRunId)),
          enableWebSocket: false,
        };
        const a = await createSimulatedClient(browser, baseURL!, 'A', testRunId, {
          readyRouteRegex: bootRoute,
        });
        clients.push(a);
        await a.sync.setupSuperSync(config);
        await a.page.addInitScript(blockBackgroundSync);
        await openFinance(a);
        await addExpense(a, 'sincronizacao base');
        await a.sync.syncAndWait();

        const b = await createSimulatedClient(browser, baseURL!, 'B', testRunId, {
          readyRouteRegex: bootRoute,
        });
        clients.push(b);
        await b.sync.setupSuperSync(config);
        await b.page.addInitScript(blockBackgroundSync);
        await openFinance(b);
        await expect(row(b, 'sincronizacao base')).toBeVisible();

        // setupSuperSync disables automatic upload and download: both edits
        // are based on the same persisted month until manual sync.
        // Each device also creates a new tag: the settings must keep both.
        await addExpense(a, 'sincronizacao alfa', 'etiquetaalfa');
        await addExpense(b, 'sincronizacao beta', 'etiquetabeta');
        await expect(tagChip(a, 'etiquetaalfa')).toHaveCount(1);
        await expect(tagChip(b, 'etiquetabeta')).toHaveCount(1);
        await expect(row(a, 'sincronizacao beta')).toHaveCount(0);
        await expect(row(b, 'sincronizacao alfa')).toHaveCount(0);

        const order = uploadOrder === 'A-first' ? [a, b] : [b, a];
        for (const client of [...order, ...order]) {
          await client.sync.syncAndWait();
        }

        // Inspect after reload, not just optimistic state protected by the
        // finance service's local echo window.
        for (const client of clients) {
          await client.page.reload({ waitUntil: 'domcontentloaded' });
          await waitForAppReady(client.page, { routeRegex: bootRoute });
          await openFinance(client);
          for (const desc of [
            'sincronizacao base',
            'sincronizacao alfa',
            'sincronizacao beta',
          ]) {
            await expect(row(client, desc)).toHaveCount(1);
          }
          for (const tag of ['etiquetaalfa', 'etiquetabeta']) {
            await expect(tagChip(client, tag)).toHaveCount(1);
          }
        }
      } finally {
        for (const client of clients) {
          await closeClient(client);
        }
      }
    });
  }
});
