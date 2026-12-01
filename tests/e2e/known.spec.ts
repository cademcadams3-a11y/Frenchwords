import { expect, test, type Page } from '@playwright/test';

const ESSENTIALS = 'Essentials & Phrases';
const ESSENTIALS_SIZE = 56;

async function onlyTopic(page: Page, name: string) {
  await page.locator('#btnAll').click(); // all selected by default → clear all
  await page.locator('#cats .chip', { hasText: name }).click();
}

async function sortWord(page: Page): Promise<string> {
  return (await page.locator('#sortWord').textContent()) ?? '';
}

/** Swipe the Quick Sort card horizontally with the mouse (pointer events). */
async function swipe(page: Page, dx: number) {
  const box = (await page.locator('#sortCard').boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y, { steps: 4 });
  await page.mouse.move(x + dx, y, { steps: 4 });
  await page.mouse.up();
}

/** Go through a whole session with the keyboard and return every word shown on either side. */
async function runSession(page: Page): Promise<{ seen: Set<string>; total: number }> {
  await page.locator('#btnStart').click();
  const total = +(await page.locator('#progTxt').textContent())!.split('/')[1];
  const seen = new Set<string>();
  for (let i = 0; i < total; i++) {
    seen.add((await page.locator('#fWord').textContent()) ?? '');
    await page.keyboard.press(' ');
    seen.add((await page.locator('#bWord').textContent()) ?? '');
    await page.keyboard.press('3');
  }
  await expect(page.locator('#doneBox')).toBeVisible();
  await page.locator('#btnHome').click();
  return { seen, total };
}

test('Quick Sort: mark 5 known, undo works, and they never appear in any session mode', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await page.locator('#btnSort').click();
  await expect(page.locator('#sortCats .chip', { hasText: ESSENTIALS })).toContainText(`${ESSENTIALS_SIZE} left`);
  await page.locator('#sortCats .chip', { hasText: ESSENTIALS }).click();
  await expect(page.locator('#sortTxt')).toHaveText(`0/${ESSENTIALS_SIZE}`);
  await expect(page.locator('#btnSortUndo')).toBeDisabled();

  const known: string[] = [];

  // 1: tap "Know it"
  known.push(await sortWord(page));
  await page.locator('#btnKnowIt').click();
  await expect(page.locator('#sortTxt')).toHaveText(`1/${ESSENTIALS_SIZE}`);

  // 2: tap "Learn it", then undo it: the same word comes back
  const learned = await sortWord(page);
  await page.locator('#btnLearnIt').click();
  await expect(page.locator('#sortTxt')).toHaveText(`2/${ESSENTIALS_SIZE}`);
  await page.locator('#btnSortUndo').click();
  await expect(page.locator('#sortWord')).toHaveText(learned);
  await expect(page.locator('#sortTxt')).toHaveText(`1/${ESSENTIALS_SIZE}`);

  // 3: swipe right = know
  known.push(await sortWord(page));
  await swipe(page, 200);
  await expect(page.locator('#sortTxt')).toHaveText(`2/${ESSENTIALS_SIZE}`);

  // a short drag snaps back and does nothing
  const stay = await sortWord(page);
  await swipe(page, 40);
  await expect(page.locator('#sortTxt')).toHaveText(`2/${ESSENTIALS_SIZE}`);
  await expect(page.locator('#sortWord')).toHaveText(stay);

  // swipe left = learn
  await swipe(page, -200);
  await expect(page.locator('#sortTxt')).toHaveText(`3/${ESSENTIALS_SIZE}`);

  // 4: know, then undo the know: the word is no longer Known
  const undone = await sortWord(page);
  await page.locator('#btnKnowIt').click();
  await expect(page.locator('#sortTxt')).toHaveText(`4/${ESSENTIALS_SIZE}`);
  await page.locator('#btnSortUndo').click();
  await expect(page.locator('#sortWord')).toHaveText(undone);
  await expect(page.locator('#sortTxt')).toHaveText(`3/${ESSENTIALS_SIZE}`);

  // 4 and 5 for real: keyboard right arrow
  for (let i = 0; i < 3; i++) {
    known.push(await sortWord(page));
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#sortTxt')).toHaveText(`${4 + i}/${ESSENTIALS_SIZE}`);
  }
  expect(known).toHaveLength(5);
  expect(new Set(known).size).toBe(5);

  // Leave the deck: the picker now shows 5 fewer
  await page.locator('#btnSortQuit').click();
  await expect(page.locator('#sortCats .chip', { hasText: ESSENTIALS })).toContainText(`${ESSENTIALS_SIZE - 5} left`);
  await page.locator('#btnSortBack').click();

  // Home: 4th stat and chip count
  await expect(page.locator('#sKnown')).toHaveText('5');
  await expect(page.locator('#sNew')).toHaveText('995');
  await expect(page.locator('#cats .chip', { hasText: ESSENTIALS })).toContainText(`5/${ESSENTIALS_SIZE}`);

  // Word list Known filter shows exactly those 5
  await page.locator('#btnList').click();
  await page.locator('#segFilter button[data-v="known"]').click();
  await expect(page.locator('#items .item .fr')).toHaveText(known);
  await page.locator('#btnBack').click();

  // Sessions in every order × direction, Essentials only: none of the 5 ever shows.
  // No daily new-word limit here, so Smart review can include every remaining word.
  await page.locator('#btnSettings').click();
  await page.locator('#segLimit button[data-v="none"]').click();
  await page.locator('#btnSetBack').click();
  await onlyTopic(page, ESSENTIALS);
  await page.locator('#segSize button[data-v="100"]').click();
  for (const order of ['smart', 'shuffle']) {
    for (const dir of ['fr', 'en', 'mix']) {
      await page.locator(`#segOrder button[data-v="${order}"]`).click();
      await page.locator(`#segDir button[data-v="${dir}"]`).click();
      const { seen, total } = await runSession(page);
      expect(total, `${order}/${dir}`).toBe(ESSENTIALS_SIZE - 5);
      for (const k of known) expect(seen.has(k), `${order}/${dir} showed "${k}"`).toBe(false);
    }
  }

  // Still known after a reload
  await page.reload();
  await expect(page.locator('#sKnown')).toHaveText('5');
});

test('Study: "I know this" works on both sides, with a 5-second Undo', async ({ page }) => {
  await page.goto('/');
  await page.locator('#segSize button[data-v="10"]').click();
  await page.locator('#btnStart').click();
  await expect(page.locator('#btnKnow')).toBeVisible();

  // Front side, without flipping
  const first = (await page.locator('#fWord').textContent())!;
  await page.locator('#btnKnow').click();
  await expect(page.locator('#progTxt')).toHaveText('1/10');
  await expect(page.locator('#toast')).toHaveClass(/show/);
  await expect(page.locator('#toastMsg')).toContainText(first);

  // Undo brings the same card back
  const second = (await page.locator('#fWord').textContent())!;
  await page.locator('#toastUndo').click();
  await expect(page.locator('#toast')).not.toHaveClass(/show/);
  await expect(page.locator('#fWord')).toHaveText(first);
  await expect(page.locator('#progTxt')).toHaveText('0/10');

  // ...and the card that was showing comes right after it
  await page.keyboard.press(' ');
  await page.keyboard.press('3');
  await expect(page.locator('#fWord')).toHaveText(second);

  // Back side, after flipping
  await page.locator('#card').click();
  await expect(page.locator('#answers')).toHaveClass(/show/);
  await page.locator('#btnKnow').click();
  await expect(page.locator('#progTxt')).toHaveText('2/10');

  // The toast goes away on its own after about 5 seconds
  await expect(page.locator('#toast')).toHaveClass(/show/);
  await expect(page.locator('#toast')).not.toHaveClass(/show/, { timeout: 7000 });

  await page.locator('#btnQuit').click();
  await expect(page.locator('#sKnown')).toHaveText('1');
});

test('Study: marking the last card Known, then Undo, reopens the session', async ({ page }) => {
  await page.goto('/');
  await page.locator('#segSize button[data-v="10"]').click();
  await page.locator('#btnStart').click();
  for (let i = 0; i < 9; i++) {
    await page.keyboard.press(' ');
    await page.keyboard.press('3');
  }
  const last = (await page.locator('#fWord').textContent())!;
  await page.locator('#btnKnow').click();
  await expect(page.locator('#doneTxt')).toContainText('1 marked known');
  await page.locator('#toastUndo').click();
  await expect(page.locator('#cardArea')).toBeVisible();
  await expect(page.locator('#fWord')).toHaveText(last);
  await expect(page.locator('#progTxt')).toHaveText('9/10');
});

test('Word list: toggle Known and filter by status', async ({ page }) => {
  await page.goto('/');
  await page.locator('#btnList').click();
  const row = page.locator('#items .item', { hasText: 'merci beaucoup' });
  await row.locator('.kchip').click();
  await expect(row.locator('.kchip')).toHaveText('✓ Known');
  await expect(row.locator('.kchip')).toHaveAttribute('aria-pressed', 'true');

  await page.locator('#segFilter button[data-v="known"]').click();
  await expect(page.locator('#items .item')).toHaveCount(1);
  await page.locator('#segFilter button[data-v="new"]').click();
  await expect(page.locator('#items .item')).toHaveCount(999);
  await page.locator('#segFilter button[data-v="mastered"]').click();
  await expect(page.locator('#items')).toHaveText('No matches.');

  await page.locator('#segFilter button[data-v="known"]').click();
  await page.locator('#items .item .kchip').click(); // unmark: it leaves the Known filter
  await expect(page.locator('#items')).toHaveText('No matches.');
  await page.locator('#segFilter button[data-v="all"]').click();
  await expect(page.locator('#items .item')).toHaveCount(1000);
});

test('Reset: "study progress" keeps Known, "everything" clears it', async ({ page }) => {
  await page.goto('/');
  await page.locator('#btnList').click();
  await page.locator('#items .item', { hasText: 'bonsoir' }).locator('.kchip').click();
  await page.locator('#btnBack').click();
  await page.locator('#segSize button[data-v="10"]').click();
  await page.locator('#btnStart').click();
  await page.keyboard.press(' ');
  await page.keyboard.press('3');
  await page.locator('#btnQuit').click();
  await expect(page.locator('#sLearn')).toHaveText('1');
  await expect(page.locator('#sKnown')).toHaveText('1');

  // Cancel does nothing
  await page.locator('#btnReset').click();
  await expect(page.locator('#resetDlg')).toBeVisible();
  await page.locator('#btnResetCancel').click();
  await expect(page.locator('#resetDlg')).toBeHidden();
  await expect(page.locator('#sLearn')).toHaveText('1');

  await page.locator('#btnReset').click();
  await page.locator('#btnResetStudy').click();
  await expect(page.locator('#sLearn')).toHaveText('0');
  await expect(page.locator('#sKnown')).toHaveText('1');

  await page.locator('#btnReset').click();
  await page.locator('#btnResetAll').click();
  await expect(page.locator('#sKnown')).toHaveText('0');
  await expect(page.locator('#sNew')).toHaveText('1000');

  await page.reload();
  await expect(page.locator('#sNew')).toHaveText('1000');
});

test('Studying every word in a topic away leaves nothing to start', async ({ page }) => {
  await page.goto('/');
  await onlyTopic(page, 'Clothing');
  await page.locator('#btnSort').click();
  await page.locator('#sortCats .chip', { hasText: 'Clothing' }).click();
  for (let i = 1; i <= 14; i++) {
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#sortTxt')).toHaveText(`${i}/15`);
  }
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#sortDone')).toBeVisible();
  await expect(page.locator('#sortDoneTxt')).toHaveText('15 marked known · 0 to learn');
  await page.locator('#btnSortHome').click();
  await expect(page.locator('#cats .chip', { hasText: 'Clothing' })).toContainText('15/15');
  let message = '';
  page.once('dialog', (d) => {
    message = d.message();
    void d.accept();
  });
  await page.locator('#btnStart').click();
  await expect.poll(() => message).toBe('You already know every word in these topics.');
  await expect(page.locator('#home')).toBeVisible();
});
