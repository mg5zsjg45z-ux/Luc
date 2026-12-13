import { test, expect } from '@playwright/test';
import { skipOnboardingForE2E } from '../../utils/waits';
import { waitForAngularStability } from '../../utils/waits';

/**
 * The Luc finance tab lives behind the /financas route. In a fresh E2E context
 * no finance PIN is configured, so the page boots straight into the (empty)
 * dashboard instead of the PIN lock screen.
 *
 * This test deliberately uses the base Playwright `test` rather than the shared
 * fixture: the shared `page` fixture auto-navigates to `/` and `waitForAppReady`
 * expects a work-view route (/#/tag/.../tasks), which would time out on
 * /#/financas. We install skip-onboarding before the first navigation and wait
 * for the finance page to render directly.
 */
test.describe('Finance boot route (#financas)', () => {
  test('loads the finance page when navigating to /financas', async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();

    try {
      // Skip onboarding before any app JS runs.
      await page.addInitScript(skipOnboardingForE2E);

      await page.goto('/#/financas', { waitUntil: 'domcontentloaded' });

      await expect(page).toHaveURL(/\/#\/financas/);
      await expect(page.locator('finance-page')).toBeVisible();

      await waitForAngularStability(page);
    } finally {
      await context.close();
    }
  });
});
