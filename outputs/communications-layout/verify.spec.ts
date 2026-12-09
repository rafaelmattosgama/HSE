import "../../ma-hse/node_modules/dotenv/config.js";
import { test, expect } from "../../ma-hse/node_modules/@playwright/test/index.mjs";

test("communications uses the desktop width and keeps opening links visible", async ({ page }) => {
  const { csrfToken } = await (await page.request.get('/api/auth/csrf')).json();
  await page.request.post('/api/auth/callback/credentials', { form: {
    csrfToken, email: process.env.N0_ADMIN_EMAIL, password: process.env.SEED_DEFAULT_PASSWORD,
    redirect: 'false', json: 'true',
  }});
  expect((await (await page.request.get('/api/auth/session')).json()).user).toBeTruthy();
  await page.route('**/api/me/onboarding', route => route.fulfill({ json: { ok: true, data: { status: 'COMPLETED' } } }));
  await page.goto('/app/maap/communications');
  const table = page.locator('table').last();
  await expect(table).toBeVisible();
  const viewport = table.locator('..');
  const link = table.locator('tbody tr').first().getByRole('link');
  const results = [];
  for (const width of [1920, 1366, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await table.evaluate(el => window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top - 100));
    await viewport.evaluate(el => el.scrollLeft = 0);
    const metrics = await viewport.evaluate(el => ({
      width: el.clientWidth, total: el.scrollWidth,
      pageOverflow: document.documentElement.scrollWidth > window.innerWidth,
      left: el.getBoundingClientRect().left, right: el.getBoundingClientRect().right,
    }));
    if (width >= 1024) expect(metrics.width).toBeGreaterThan(width - 365);
    // Mobile topbar overflow is outside this module; its table must fit its own region.
    expect(metrics.right).toBeLessThanOrEqual(width);
    for (const position of ['left', 'right']) {
      if (position === 'right') await viewport.evaluate(el => el.scrollLeft = el.scrollWidth);
      const bounds = await link.boundingBox();
      expect(bounds).toBeTruthy();
      expect(bounds!.x).toBeGreaterThanOrEqual(metrics.left);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(metrics.right);
      expect(await link.evaluate(el => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return el.contains(hit);
      })).toBe(true);
    }
    await viewport.evaluate(el => el.scrollLeft = 0);
    results.push({ viewport: width, ...metrics });
    if (width === 1920 || width === 390) {
      await page.screenshot({ path: `../outputs/communications-layout/${width}.png` });
    }
  }
  console.log(JSON.stringify(results));
});
