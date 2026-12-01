/**
 * Acceptance check 5: Chrome considers the app installable.
 * Lighthouse 12+ no longer has a PWA category; its old "installable-manifest" audit asked Chrome
 * for Page.getInstallabilityErrors, which is what this test does directly (Google Chrome, via CDP).
 */
import { chromium, expect, test } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('Chrome reports no installability errors and a valid manifest', async ({ baseURL }) => {
  // A normal (non-incognito) profile: Chrome never offers installs in incognito windows.
  const dir = mkdtempSync(join(tmpdir(), 'fr1000-chrome-'));
  const context = await chromium.launchPersistentContext(dir, { channel: 'chrome', headless: true });
  const page = context.pages()[0] ?? (await context.newPage());
  await page.goto(baseURL + '/');
  await expect(page.locator('#sNew')).toHaveText('1000');
  await page.evaluate(() => navigator.serviceWorker.ready);
  const cdp = await context.newCDPSession(page);
  const { installabilityErrors } = (await cdp.send('Page.getInstallabilityErrors')) as {
    installabilityErrors: { errorId: string }[];
  };
  expect(installabilityErrors.map((e) => e.errorId)).toEqual([]);

  const { url, errors, data } = (await cdp.send('Page.getAppManifest')) as {
    url: string;
    errors: { message: string }[];
    data: string;
  };
  expect(url).toMatch(/manifest\.webmanifest$/);
  expect(errors).toEqual([]);
  const m = JSON.parse(data);
  expect(m).toMatchObject({ name: 'French 1000', short_name: 'French 1000', display: 'standalone', theme_color: '#1d3557', background_color: '#f6f3ee' });
  const sizes = m.icons.map((i: { sizes: string; purpose: string }) => `${i.sizes} ${i.purpose}`);
  expect(sizes).toEqual(['192x192 any', '512x512 any', '512x512 maskable']);
  await context.close();
  rmSync(dir, { recursive: true, force: true });
});
