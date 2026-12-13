/**
 * Acceptance check 1: load once online, go offline, reload, and finish a 10-card session.
 * Every request after going offline must be answered by the service worker; none may fail.
 *
 * "Offline" here means the server is shut down, so nothing can reach the network at all.
 * (Playwright's setOffline() in WebKit also blocks the service worker's own cache reads,
 * which a real iPhone doesn't do, so it can't be used for this test.)
 */
import { expect, test } from '@playwright/test';
import { serveDist, type StaticServer } from './static-server';

let server: StaticServer;
test.beforeEach(async () => {
  server = await serveDist();
});
test.afterEach(async () => {
  await server.stop();
});

test('works offline after the first visit', async ({ page }) => {
  await page.goto(server.url);
  await expect(page.locator('#sNew')).toHaveText('1000');

  // Wait until the service worker has installed and controls the page.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((ok) => navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true }));
    }
  });

  // Voice answers are on by default and fetch the speech model (~77 MB) once, in the background.
  // Like a learner who keeps the app open after installing, wait for that before going offline.
  await page.locator('#btnSettings').click();
  await expect(page.locator('#voiceHint')).toContainText('Ready', { timeout: 120_000 });
  await page.locator('#btnSetBack').click();

  const failed: string[] = [];
  const network: string[] = [];
  page.on('requestfailed', (r) => failed.push(`${r.url()} ${r.failure()?.errorText ?? ''}`));
  page.on('response', (r) => {
    if (r.status() >= 400) failed.push(`${r.url()} ${r.status()}`);
    if (!r.fromServiceWorker()) network.push(r.url());
  });

  await server.stop(); // offline from here on
  await page.reload();
  await expect(page.locator('#sNew')).toHaveText('1000');

  await page.locator('#segSize button[data-v="10"]').click();
  await page.locator('#btnStart').click();
  await expect(page.locator('#progTxt')).toHaveText('0/10');
  for (let i = 0; i < 10; i++) {
    await page.locator('#card').click();
    await expect(page.locator('#answers')).toHaveClass(/show/);
    await page.locator('#answers button', { hasText: 'Easy' }).click();
  }
  await expect(page.locator('#doneBox')).toBeVisible();
  await page.locator('#btnHome').click();
  await expect(page.locator('#sLearn')).toHaveText('10');

  // The word list (all 1,000 words) and every other screen work offline too.
  await page.locator('#btnList').click();
  await expect(page.locator('#items .item')).toHaveCount(1000);
  await page.locator('#btnBack').click();
  await page.locator('#btnSettings').click();
  await expect(page.locator('#btnExport')).toBeVisible();

  expect(failed).toEqual([]);
  expect(network).toEqual([]);
});

test('the service worker precaches words.json and every built file', async ({ page }) => {
  await page.goto(server.url);
  await page.evaluate(() => navigator.serviceWorker.ready);
  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      for (const req of await (await caches.open(name)).keys()) urls.push(new URL(req.url).pathname);
    }
    return urls;
  });
  expect(cached.some((u) => /\/assets\/words-[\w-]+\.json$/.test(u))).toBe(true);
  for (const f of ['/index.html', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/maskable-512.png']) {
    expect(cached).toContain(f);
  }
  expect(cached.some((u) => /\/assets\/index-[\w-]+\.js$/.test(u))).toBe(true);
  expect(cached.some((u) => /\/assets\/index-[\w-]+\.css$/.test(u))).toBe(true);
});
