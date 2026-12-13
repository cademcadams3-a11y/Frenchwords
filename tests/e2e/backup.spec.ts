import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

/** The raw saved state in IndexedDB, exactly as the app stored it. */
async function storedState(page: Page): Promise<unknown> {
  return page.evaluate(
    () =>
      new Promise((ok, fail) => {
        const open = indexedDB.open('french1000');
        open.onerror = () => fail(open.error);
        open.onsuccess = () => {
          const get = open.result.transaction('kv').objectStore('kv').get('state.v1');
          get.onsuccess = () => ok(get.result ?? null);
          get.onerror = () => fail(get.error);
        };
      }),
  );
}

async function settled(page: Page): Promise<void> {
  await page.waitForTimeout(150); // let the last IndexedDB write land
}

/** Desktop-style download (no share sheet) so the test can catch the file. */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'canShare', { value: undefined, configurable: true });
  });
});

test('Export, Reset everything, Import restores identical state', async ({ page }) => {
  await page.goto('/');
  // Build up some state: study a few cards with mixed ratings, mark some Known, change options.
  await page.locator('#segSize button[data-v="10"]').click();
  await page.locator('#segDir button[data-v="mix"]').click();
  await page.locator('#btnStart').click();
  for (const key of ['3', '2', '1', '3', '3']) {
    await page.keyboard.press(' ');
    await page.keyboard.press(key);
  }
  await page.keyboard.press('k');
  await page.locator('#btnQuit').click();
  await expect(page.locator('#toast')).not.toHaveClass(/show/, { timeout: 7000 }); // let the Undo toast go
  await page.locator('#btnList').click();
  await page.locator('#items .item', { hasText: 'merci beaucoup' }).locator('.kchip').click();
  await page.locator('#btnBack').click();
  await page.locator('#cats .chip').nth(3).click();
  await settled(page);

  const before = await storedState(page);
  const home = async () => [
    await page.locator('#sNew').textContent(),
    await page.locator('#sLearn').textContent(),
    await page.locator('#sMaster').textContent(),
    await page.locator('#sKnown').textContent(),
  ];
  const homeBefore = await home();
  expect(homeBefore[3]).toBe('2');

  // Export
  await page.locator('#btnSettings').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#btnExport').click()]);
  expect(download.suggestedFilename()).toMatch(/^french-1000-progress-\d{4}-\d{2}-\d{2}\.json$/);
  const path = await download.path();
  const backup = JSON.parse(await readFile(path, 'utf8'));
  expect(backup).toMatchObject({ app: 'french-1000', version: 1 });

  // Reset everything
  await page.locator('#btnSetBack').click();
  await page.locator('#btnReset').click();
  await page.locator('#btnResetAll').click();
  await expect(page.locator('#sNew')).toHaveText('1000');
  await expect(page.locator('#sKnown')).toHaveText('0');

  // Import: confirm dialog first, Cancel does nothing
  await page.locator('#btnSettings').click();
  await page.locator('#importFile').setInputFiles(path);
  await expect(page.locator('#importDlg')).toBeVisible();
  await expect(page.locator('#importSummary')).toContainText('2 known');
  await page.locator('#btnImportCancel').click();
  await expect(page.locator('#importDlg')).toBeHidden();
  await page.locator('#btnSetBack').click();
  await expect(page.locator('#sKnown')).toHaveText('0');

  // Import for real
  await page.locator('#btnSettings').click();
  await page.locator('#importFile').setInputFiles(path);
  await page.locator('#btnImportOk').click();
  await expect(page.locator('#backupMsg')).toContainText('Progress restored');
  await settled(page);
  expect(await storedState(page)).toEqual(before);

  await page.locator('#btnSetBack').click();
  expect(await home()).toEqual(homeBefore);
  await page.reload();
  await expect(page.locator('#sNew')).toHaveText(homeBefore[0]!); // wait for the app to start
  expect(await home()).toEqual(homeBefore);
  expect(await storedState(page)).toEqual(before);
});

test('Import rejects a file that is not a backup, and changes nothing', async ({ page }) => {
  await page.goto('/');
  await page.locator('#btnList').click();
  await page.locator('#items .item', { hasText: 'bonsoir' }).locator('.kchip').click();
  await page.locator('#btnBack').click();
  await page.locator('#btnSettings').click();
  await page.locator('#importFile').setInputFiles({ name: 'notes.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
  await expect(page.locator('#backupMsg')).toHaveText("This file isn't a French 1000 backup.");
  await expect(page.locator('#importDlg')).toBeHidden();
  await page.locator('#importFile').setInputFiles({
    name: 'broken.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ app: 'french-1000', version: 1, p: { 1: { b: 'x', d: 0 } }, k: [] })),
  });
  await expect(page.locator('#backupMsg')).toHaveText('This backup is damaged.');
  await page.locator('#btnSetBack').click();
  await expect(page.locator('#sKnown')).toHaveText('1');
});

test('Progress from the prototype (localStorage fr1000.v1) is migrated once', async ({ page }) => {
  // Prototype ids are 0-based: 0 = "bonjour" (id 1 here), 9 = "merci beaucoup" (id 10).
  const DAY = 864e5;
  const legacy = {
    p: { 0: { b: 4, d: Date.now() + 5 * DAY }, 9: { b: 1, d: 0 }, 1: { b: 2, d: Date.now() + DAY } },
    o: { dir: 'en', size: '50', order: 'shuffle', cats: ['Essentials & Phrases', 'Clothing'] },
  };
  await page.addInitScript((v) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('fr1000.v1', v);
      sessionStorage.setItem('seeded', '1');
    }
  }, JSON.stringify(legacy));
  await page.goto('/');
  await expect(page.locator('#sMaster')).toHaveText('1');
  await expect(page.locator('#sLearn')).toHaveText('2');
  await expect(page.locator('#sNew')).toHaveText('997');
  await expect(page.locator('#dueLine')).toHaveText('1 card due for review today');
  await expect(page.locator('#segDir button.on')).toHaveText('English → French');
  await expect(page.locator('#segSize button.on')).toHaveText('50');
  await expect(page.locator('#segOrder button.on')).toHaveText('Shuffle all');
  await expect(page.locator('#cats .chip.on')).toHaveCount(2);

  await page.locator('#btnList').click();
  await page.locator('#segFilter button[data-v="mastered"]').click();
  await expect(page.locator('#items .item .fr')).toHaveText(['bonjour']);
  await page.locator('#btnBack').click();

  // The old key is left untouched, and it isn't migrated again over newer progress.
  expect(await page.evaluate(() => localStorage.getItem('fr1000.v1'))).toBe(JSON.stringify(legacy));
  await page.locator('#btnReset').click();
  await page.locator('#btnResetAll').click();
  await page.reload();
  await expect(page.locator('#sNew')).toHaveText('1000');
});
