import { expect, test } from '@playwright/test';

test('Install help: iPhone Safari shows the Add to Home Screen steps', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#btnInstall')).toBeVisible();
  await page.locator('#btnInstall').click();
  await expect(page.locator('#instIos')).toBeVisible();
  await expect(page.locator('#instIos')).toContainText('Add to Home Screen');
  await expect(page.locator('#instPrompt')).toBeHidden();
  await page.locator('#btnInstBack').click();
  await expect(page.locator('#home')).toBeVisible();
});

test('Install help: Android/Chrome uses the browser install prompt', async ({ browser }) => {
  const ctx = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36',
    viewport: { width: 412, height: 915 },
  });
  const page = await ctx.newPage();
  await page.goto('http://localhost:4173/');
  await expect(page.locator('#sNew')).toHaveText('1000');
  // Simulate Chrome's beforeinstallprompt.
  await page.evaluate(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true }) as Event & Record<string, unknown>;
    e.prompt = async () => {
      (window as unknown as { prompted: boolean }).prompted = true;
    };
    e.userChoice = Promise.resolve({ outcome: 'accepted' });
    window.dispatchEvent(e);
  });
  await page.locator('#btnInstall').click();
  await expect(page.locator('#instPrompt')).toBeVisible();
  await expect(page.locator('#instIos')).toBeHidden();
  await page.locator('#btnInstallNow').click();
  await expect(page.locator('#instDone')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { prompted: boolean }).prompted)).toBe(true);
  await page.locator('#btnInstBack').click();
  await expect(page.locator('#btnInstall')).toBeHidden();
  await ctx.close();
});

test('Install links are hidden when running from the Home Screen', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true, configurable: true });
  });
  await page.goto('/');
  await expect(page.locator('#sNew')).toHaveText('1000');
  await expect(page.locator('#btnInstall')).toBeHidden();
  await expect(page.locator('#btnSettings')).toBeVisible();
  await page.locator('#btnSettings').click();
  await expect(page.locator('#setInstallRow')).toBeHidden();
});
