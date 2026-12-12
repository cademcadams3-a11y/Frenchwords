/**
 * Speed Round end to end (SPEED_ROUND.md). Playwright's fake clock drives the timers,
 * so a 60-second round takes a moment.
 */
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { serveDist, type StaticServer } from './static-server';

const words: { fr: string; en: string; topicId: string }[] = JSON.parse(readFileSync('src/data/words.json', 'utf8'));

const EN_BY_FR = new Map(words.map((w) => [w.fr, w.en]));

/** Wait (on the fake clock) until a card is waiting for an answer. */
async function waitForCard(page: Page) {
  for (let i = 0; i < 200; i++) {
    if (await page.locator('#spOpts:not(.wait) button:not([disabled])').first().isVisible()) return;
    await page.clock.runFor(50);
  }
  throw new Error('No card appeared');
}

/** The correct option's index for the card on screen (French → English). */
async function correctIndex(page: Page): Promise<number> {
  const fr = (await page.locator('#spWord').textContent())!;
  const en = EN_BY_FR.get(fr)!;
  const texts = await page.locator('#spOpts button').allTextContents();
  const i = texts.indexOf(en);
  expect(i, `answer for "${fr}"`).toBeGreaterThanOrEqual(0);
  return i;
}

async function answerRight(page: Page) {
  await waitForCard(page);
  await page.locator('#spOpts button').nth(await correctIndex(page)).click();
}

/** Tap a wrong option; returns { fr, chose, right }. */
async function answerWrong(page: Page) {
  await waitForCard(page);
  const fr = (await page.locator('#spWord').textContent())!;
  const right = await correctIndex(page);
  const wrong = (right + 1) % 4;
  const chose = (await page.locator('#spOpts button').nth(wrong).textContent())!;
  await page.locator('#spOpts button').nth(wrong).click();
  return { fr, chose, right, wrong };
}

async function startRound(page: Page, mode: 'clock' | 'death' = 'clock') {
  await page.locator('#btnSpeed').click();
  await page.locator(`#segSpMode button[data-v="${mode}"]`).click();
  await page.locator('#segSpDir button[data-v="fr"]').click();
  await page.locator('#btnSpStart').click();
  await expect(page.locator('#spGame')).toBeVisible();
}

test.describe('offline', () => {
  let server: StaticServer;
  test.beforeEach(async () => {
    server = await serveDist();
  });
  test.afterEach(async () => {
    await server.stop();
  });

  test('a full Beat the Clock round works offline, saves the score, and Home shows the best after reload', async ({ page }) => {
    await page.goto(server.url);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise((ok) => navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true }));
      }
    });
    await server.stop(); // offline from here on
    await page.clock.install();
    await page.reload();
    await expect(page.locator('#speedBest')).toHaveText('Not played yet');

    await startRound(page);
    await expect(page.locator('#spWord')).toHaveText('3');
    for (let i = 0; i < 5; i++) {
      await answerRight(page);
      await page.clock.runFor(300);
    }
    await answerWrong(page);
    await page.clock.runFor(800);
    await page.clock.fastForward(70_000); // let the clock run out (one jump, like a long frame)
    await page.clock.runFor(100);
    await expect(page.locator('#spResults')).toBeVisible();
    const score = (await page.locator('#spFinal').textContent())!;
    expect(Number(score.replace(/,/g, ''))).toBeGreaterThanOrEqual(500);
    await expect(page.locator('#spNewBest')).toBeVisible();
    await expect(page.locator('#spResCorrect')).toHaveText('5');
    await expect(page.locator('#spResAcc')).toHaveText('83%');

    await page.locator('#btnSpHome').click();
    await expect(page.locator('#speedBest')).toHaveText(`Best: ${score} (Beat the Clock)`);
    await expect(page.locator('#btnSpeedMissed')).toHaveText('1 missed word ready to practise');
    await page.reload();
    await expect(page.locator('#speedBest')).toHaveText(`Best: ${score} (Beat the Clock)`);
  });
});

test('wrong answers highlight the right option and show up in the Missed list', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  await startRound(page, 'death');
  const miss = await answerWrong(page);
  await expect(page.locator('#spOpts button').nth(miss.wrong)).toHaveClass(/bad/);
  await expect(page.locator('#spOpts button').nth(miss.right)).toHaveClass(/ok/);
  await expect(page.locator('#spOpts button').nth(miss.right)).toContainText('✓');
  await expect(page.locator('#spSide')).toHaveText('❤️❤️🖤');
  await page.clock.runFor(800);
  await answerRight(page);
  await page.clock.runFor(400);
  // Let two cards time out to end the game
  await page.clock.runFor(8_000);
  await page.clock.runFor(8_000);
  await expect(page.locator('#spResults')).toBeVisible();
  const rows = page.locator('#spMissed .item');
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText(miss.fr);
  await expect(rows.first()).toContainText(`You chose: ${miss.chose}`);
  await expect(rows.nth(1)).toContainText('Time ran out');
});

test('backgrounding the app pauses the round, and paused time never counts', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  await startRound(page, 'clock');
  await waitForCard(page);
  await page.clock.runFor(5_000);
  expect(Number(await page.locator('#spTime').textContent())).toBeLessThanOrEqual(55);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.locator('#spPauseDlg')).toBeVisible();
  // Read the time once paused (the fake clock also moves with real time, so not before)
  const before = Number(await page.locator('#spTime').textContent());
  await page.clock.runFor(30_000);
  expect(Number(await page.locator('#spTime').textContent())).toBe(before);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  });
  await page.locator('#btnSpResume').click();
  await page.clock.runFor(1_000);
  const after = Number(await page.locator('#spTime').textContent());
  expect(before - after).toBeGreaterThan(0.8);
  expect(before - after).toBeLessThan(1.3);

  // ✕ pauses too, and Quit goes back to setup without saving a score
  await page.locator('#btnSpPause').click();
  await expect(page.locator('#spPauseDlg')).toBeVisible();
  await page.locator('#btnSpQuit').click();
  await expect(page.locator('#spSetup')).toBeVisible();
  await page.locator('#btnSpBack').click();
  await expect(page.locator('#speedBest')).toHaveText('Not played yet');
});

test('Study missed words runs a normal session of them; Easy takes a word out of the Missed pool', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  await startRound(page, 'death');
  const missed: string[] = [];
  for (let i = 0; i < 3; i++) {
    missed.push((await answerWrong(page)).fr);
    await page.clock.runFor(800);
  }
  await expect(page.locator('#spResults')).toBeVisible();
  await page.locator('#btnSpStudy').click();
  await expect(page.locator('#study')).toBeVisible();
  await expect(page.locator('#progTxt')).toHaveText('0/3');
  const seen = [];
  for (let i = 0; i < 3; i++) {
    seen.push(await page.locator('#fWord').textContent());
    await page.keyboard.press(' ');
    await page.keyboard.press(i === 0 ? '3' : '2'); // first one Easy, the rest Hard
  }
  expect(seen.sort()).toEqual([...missed].sort());
  await page.locator('#btnHome').click();
  await expect(page.locator('#btnSpeedMissed')).toHaveText('2 missed words ready to practise');
  await page.locator('#btnSpeedMissed').click();
  await expect(page.locator('#segSpPool button.on')).toHaveText('Missed words');
  await expect(page.locator('#spPoolNote')).toHaveText('2 missed words. They repeat until the round ends.');

  // The round asks only those 2 words, over and over
  await page.locator('#segSpMode button[data-v="clock"]').click();
  await page.locator('#btnSpStart').click();
  const asked = new Set<string>();
  for (let i = 0; i < 6; i++) {
    await answerRight(page);
    asked.add((await page.locator('#spWord').textContent())!);
    await page.clock.runFor(300);
  }
  expect(asked.size).toBe(2);
  for (const fr of asked) expect(missed).toContain(fr);
});

test('with no missed words yet, the Missed pool falls back to everything not Known', async ({ page }) => {
  await page.goto('/');
  await page.locator('#btnSpeed').click();
  await page.locator('#segSpPool button[data-v="missed"]').click();
  await expect(page.locator('#spPoolNote')).toHaveText('No missed words in these topics yet, so this round uses everything not Known (1000 words).');
  await expect(page.locator('#btnSpStart')).toBeEnabled();
});

test('Export → Reset everything → Import restores best scores and the Missed pool', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'canShare', { value: undefined, configurable: true });
  });
  await page.clock.install();
  await page.goto('/');
  await startRound(page, 'death');
  await answerRight(page);
  await page.clock.runFor(400);
  await answerRight(page);
  await page.clock.runFor(400);
  for (let i = 0; i < 3; i++) {
    await answerWrong(page);
    await page.clock.runFor(800);
  }
  await expect(page.locator('#spResults')).toBeVisible();
  const score = (await page.locator('#spFinal').textContent())!;
  await page.locator('#btnSpSetup').click();
  await page.locator('#btnSpBack').click();
  await expect(page.locator('#speedBest')).toHaveText(`Best: ${score} (Sudden Death)`);
  await expect(page.locator('#btnSpeedMissed')).toHaveText('3 missed words ready to practise');

  await page.locator('#btnSettings').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#btnExport').click()]);
  const path = await download.path();
  expect(JSON.parse(await readFile(path, 'utf8')).sp.missed).toHaveLength(3);

  await page.locator('#btnSetBack').click();
  await page.locator('#btnReset').click();
  await page.locator('#btnResetAll').click();
  await expect(page.locator('#btnSpeedMissed')).toBeHidden();
  await expect(page.locator('#btnSpeed')).toContainText('Not played yet'); // Sudden Death is still the chosen mode

  await page.locator('#btnSettings').click();
  await page.locator('#importFile').setInputFiles(path);
  await page.locator('#btnImportOk').click();
  await page.locator('#btnSetBack').click();
  await expect(page.locator('#speedBest')).toHaveText(`Best: ${score} (Sudden Death)`);
  await expect(page.locator('#btnSpeedMissed')).toHaveText('3 missed words ready to practise');
});

test('Reset study progress keeps Speed Round scores', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  await startRound(page, 'death');
  await answerRight(page);
  await page.clock.runFor(400);
  await page.clock.runFor(30_000);
  await expect(page.locator('#spResults')).toBeVisible();
  await page.locator('#btnSpHome').click();
  const best = await page.locator('#speedBest').textContent();
  await page.locator('#btnReset').click();
  await page.locator('#btnResetStudy').click();
  await expect(page.locator('#speedBest')).toHaveText(best!);
});

test('keys 1–4 answer, and Known words never come up', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  // Mark the whole Clothing topic Known except 0 words, then play Clothing + Numbers
  await page.locator('#btnSort').click();
  await page.locator('#sortCats .chip', { hasText: 'Clothing' }).click();
  for (let i = 0; i < 15; i++) {
    await page.keyboard.press('ArrowRight');
    await page.clock.runFor(250);
  }
  await page.locator('#btnSortHome').click();
  await page.locator('#btnSpeed').click();
  await page.locator('#btnSpAll').click(); // clear all
  await page.locator('#spCats .chip', { hasText: 'Clothing' }).click();
  await expect(page.locator('#spPoolNote')).toHaveText('You know every word in these topics. Pick other topics.');
  await expect(page.locator('#btnSpStart')).toBeDisabled();
  await page.locator('#spCats .chip', { hasText: 'Numbers' }).click();
  await page.locator('#segSpPool button[data-v="all"]').click();
  await page.locator('#btnSpStart').click();
  const clothing = new Set(words.filter((w) => w.topicId === 'clothing').map((w) => w.fr));
  for (let i = 0; i < 12; i++) {
    await waitForCard(page);
    const fr = (await page.locator('#spWord').textContent())!;
    expect(clothing.has(fr), fr).toBe(false);
    await page.keyboard.press(String((await correctIndex(page)) + 1));
    await page.clock.runFor(300);
  }
  await expect(page.locator('#spScore')).not.toHaveText('0');
});
