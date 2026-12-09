import "../../ma-hse/node_modules/dotenv/config.js";
import { test, expect } from "../../ma-hse/node_modules/@playwright/test/index.mjs";

test('balanced communications and actions layouts', async ({ page }) => {
  const { csrfToken } = await (await page.request.get('/api/auth/csrf')).json();
  await page.request.post('/api/auth/callback/credentials', { form: {
    csrfToken, email: process.env.N0_ADMIN_EMAIL, password: process.env.SEED_DEFAULT_PASSWORD,
    redirect: 'false', json: 'true',
  }});
  expect((await (await page.request.get('/api/auth/session')).json()).user).toBeTruthy();
  await page.route('**/api/me/onboarding', route => route.fulfill({ json: { ok: true, data: { status: 'COMPLETED' } } }));
  const results = [];
  for (const module of ['communications', 'actions']) {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(`/app/maap/${module}`);
    const table = page.locator('table').last();
    await expect(table).toBeVisible();
    if (module === 'communications') await page.locator('summary').filter({ hasText: /Comunica/ }).click();
    const form = page.locator('form').first();
    for (const width of [1920, 2560, 1366, 390]) {
      await page.setViewportSize({ width, height: 1080 });
      const fieldWidths = await form.locator('select, input:not([type=checkbox]), textarea').evaluateAll(els => els.map(el => el.getBoundingClientRect().width));
      if (width >= 1366) expect(Math.max(...fieldWidths)).toBeLessThanOrEqual(580);
      const viewport = table.locator('..');
      await table.evaluate(el => window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top - 100));
      await viewport.evaluate(el => el.scrollLeft = 0);
      const action = module === 'communications'
        ? table.locator('tbody tr').first().getByRole('link')
        : table.locator('tbody tr').first().getByRole('button').first();
      await expect(action).toBeVisible();
      const container = await viewport.boundingBox();
      for (const position of ['left', 'right']) {
        if (position === 'right') await viewport.evaluate(el => el.scrollLeft = el.scrollWidth);
        const box = await action.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(container!.x);
        expect(box!.x + box!.width).toBeLessThanOrEqual(container!.x + container!.width);
      }
      results.push({ module, width, maxFieldWidth: Math.max(...fieldWidths), tableViewport: container!.width });
    }
    await page.setViewportSize({ width: 1920, height: 1080 });
    await table.locator('..').evaluate(el => el.scrollLeft = 0);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `../outputs/actions-layout/${module}.png` });
    if (module === 'actions') {
      const button = table.locator('tbody tr').first().getByRole('button').first();
      await button.click();
      await expect(button).toHaveAttribute('aria-expanded', 'true');
      await expect(table.locator('tbody tr').nth(1).locator('td')).toHaveAttribute('colspan', '9');
      await page.screenshot({ path: '../outputs/actions-layout/action-expanded.png' });
      await button.click();
      await expect(button).toHaveAttribute('aria-expanded', 'false');
    }
  }
  console.log(JSON.stringify(results));
});
