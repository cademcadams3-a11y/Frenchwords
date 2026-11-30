import { expect, test, type Page } from '@playwright/test';

/** Collect any failed network request so tests can assert there were none. */
function trackFailures(page: Page): string[] {
  const failed: string[] = [];
  page.on('requestfailed', (r) => failed.push(`${r.url()} ${r.failure()?.errorText ?? ''}`));
  page.on('response', (r) => {
    if (r.status() >= 400) failed.push(`${r.url()} ${r.status()}`);
  });
  return failed;
}

async function flipAndRate(page: Page, label: 'Again' | 'Hard' | 'Easy') {
  await page.locator('#card').click();
  await expect(page.locator('#answers')).toHaveClass(/show/);
  await page.locator('#answers button', { hasText: label }).click();
}

test('home shows a fresh state', async ({ page }) => {
  const failed = trackFailures(page);
  await page.goto('/');
  await expect(page.locator('#home h1')).toHaveText('French 1000');
  await expect(page.locator('#sNew')).toHaveText('1000');
  await expect(page.locator('#sLearn')).toHaveText('0');
  await expect(page.locator('#sMaster')).toHaveText('0');
  await expect(page.locator('#dueLine')).toContainText('20 cards is a good daily habit');
  await expect(page.locator('#cats .chip')).toHaveCount(17);
  await expect(page.locator('#cats .chip.on')).toHaveCount(17);
  expect(failed).toEqual([]);
});

test('complete a 10-card session, with progress saved across reloads', async ({ page }) => {
  const failed = trackFailures(page);
  await page.goto('/');
  await page.locator('#segSize button[data-v="10"]').click();
  await page.locator('#btnStart').click();
  await expect(page.locator('#progTxt')).toHaveText('0/10');

  // Answers stay hidden until the card is flipped
  await expect(page.locator('#answers')).not.toHaveClass(/show/);

  // "Again" keeps the count where it is and the card comes back later
  await flipAndRate(page, 'Again');
  await expect(page.locator('#progTxt')).toHaveText('0/10');

  for (let i = 0; i < 10; i++) await flipAndRate(page, 'Easy');

  await expect(page.locator('#doneBox')).toBeVisible();
  await expect(page.locator('#doneTxt')).toHaveText('10 words reviewed · 10 easy · 0 hard · 1 repeated');

  await page.locator('#btnHome').click();
  await expect(page.locator('#sNew')).toHaveText('990');
  await expect(page.locator('#sLearn')).toHaveText('10');
  await expect(page.locator('#sMaster')).toHaveText('0');

  await page.reload();
  await expect(page.locator('#sLearn')).toHaveText('10');
  // The segment choice is remembered too
  await expect(page.locator('#segSize button.on')).toHaveText('10');
  expect(failed).toEqual([]);
});

test('keyboard: space flips, 1/2/3 rate', async ({ page }) => {
  await page.goto('/');
  await page.locator('#segSize button[data-v="10"]').click();
  await page.locator('#btnStart').click();
  await page.keyboard.press('3'); // ignored before flipping
  await expect(page.locator('#progTxt')).toHaveText('0/10');
  await page.keyboard.press(' ');
  await expect(page.locator('#card')).toHaveClass(/flip/);
  await page.keyboard.press('2');
  await expect(page.locator('#progTxt')).toHaveText('1/10');
});

test('topics: clear all blocks starting, select all restores', async ({ page }) => {
  await page.goto('/');
  await page.locator('#btnAll').click();
  await expect(page.locator('#cats .chip.on')).toHaveCount(0);
  await expect(page.locator('#btnAll')).toHaveText('Select all');
  page.once('dialog', (d) => d.accept());
  await page.locator('#btnStart').click();
  await expect(page.locator('#home')).toBeVisible();
  await page.locator('#btnAll').click();
  await expect(page.locator('#cats .chip.on')).toHaveCount(17);
});

test('reset progress asks first', async ({ page }) => {
  await page.goto('/');
  await page.locator('#segSize button[data-v="10"]').click();
  await page.locator('#btnStart').click();
  await flipAndRate(page, 'Easy');
  await page.locator('#btnQuit').click();
  await expect(page.locator('#sLearn')).toHaveText('1');

  await page.locator('#btnReset').click();
  await page.locator('#btnResetCancel').click();
  await expect(page.locator('#sLearn')).toHaveText('1');

  await page.locator('#btnReset').click();
  await page.locator('#btnResetStudy').click();
  await expect(page.locator('#sLearn')).toHaveText('0');
  await expect(page.locator('#sNew')).toHaveText('1000');
});

test('word list: grouped, accent-insensitive search in both languages', async ({ page }) => {
  await page.goto('/');
  await page.locator('#btnList').click();
  await expect(page.locator('#items .item')).toHaveCount(1000);
  await expect(page.locator('#items h2')).toHaveCount(17);

  await page.locator('#q').fill('desole');
  await expect(page.locator('#items .item .fr')).toContainText(['désolé / désolée']);

  await page.locator('#q').fill('see you tomorrow');
  await expect(page.locator('#items .item .fr')).toHaveText(['à demain']);

  await page.locator('#q').fill('zzzz');
  await expect(page.locator('#items')).toHaveText('No matches.');

  await page.locator('#btnBack').click();
  await expect(page.locator('#home')).toBeVisible();
});

test('after a flip, the next card shows its front, not the mirrored back (WebKit fix)', async ({ page }) => {
  await page.goto('/');
  await page.locator('#btnStart').click();
  const visibility = (sel: string) => page.locator(sel).evaluate((el) => getComputedStyle(el).visibility);
  await expect.poll(() => visibility('#card .back')).toBe('hidden');
  await flipAndRate(page, 'Easy');
  await expect(page.locator('#card')).not.toHaveClass(/flip/);
  await expect.poll(() => visibility('#card .back')).toBe('hidden');
  await expect.poll(() => visibility('#card .front')).toBe('visible');
  await page.locator('#card').click();
  await expect.poll(() => visibility('#card .back')).toBe('visible');
  await expect.poll(() => visibility('#card .front')).toBe('hidden');
});

test('reset dialog opens with Cancel focused', async ({ page }) => {
  await page.goto('/');
  await page.locator('#btnReset').click();
  await expect(page.locator('#btnResetCancel')).toBeFocused();
});
