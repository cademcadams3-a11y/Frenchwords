import { expect, test, type Page } from '@playwright/test';

async function openSettings(page: Page) {
  await page.locator('#btnSettings').click();
  await expect(page.locator('#settings')).toBeVisible();
}

const bg = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const LIGHT_BG = 'rgb(246, 243, 238)';
const DARK_BG = 'rgb(20, 22, 28)';

test('Settings: defaults are auto-play off, 20 new words a day, system theme', async ({ page }) => {
  await page.goto('/');
  await openSettings(page);
  await expect(page.locator('#segAuto button.on')).toHaveText('Off');
  await expect(page.locator('#segLimit button.on')).toHaveText('20');
  await expect(page.locator('#segTheme button.on')).toHaveText('System');
  await expect(page.locator('#segLimit button.on')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#limitHint')).toContainText('at most 20 new words a day');
});

test.describe('theme override', () => {
  test.use({ colorScheme: 'dark' });
  test('Light and Dark override the system, survive a reload, and System follows it again', async ({ page }) => {
    await page.goto('/');
    expect(await bg(page)).toBe(DARK_BG);
    await openSettings(page);
    await page.locator('#segTheme button[data-v="light"]').click();
    expect(await bg(page)).toBe(LIGHT_BG);
    await page.reload();
    // Applied before the app's script runs, so there's no dark flash first.
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');
    expect(await bg(page)).toBe(LIGHT_BG);
    await openSettings(page);
    await page.locator('#segTheme button[data-v="system"]').click();
    expect(await bg(page)).toBe(DARK_BG);
  });
});

test('Theme Dark forces dark on a light-mode phone', async ({ page }) => {
  await page.goto('/');
  expect(await bg(page)).toBe(LIGHT_BG);
  await openSettings(page);
  await page.locator('#segTheme button[data-v="dark"]').click();
  expect(await bg(page)).toBe(DARK_BG);
});

test('Auto-play speaks the French word when it appears, only when turned on', async ({ page }) => {
  await page.addInitScript(() => {
    const said: string[] = [];
    (window as unknown as { said: string[] }).said = said;
    speechSynthesis.speak = (u: SpeechSynthesisUtterance) => void said.push(u.text);
  });
  const said = () => page.evaluate(() => (window as unknown as { said: string[] }).said.slice());
  await page.goto('/');
  await page.locator('#btnStart').click();
  await page.locator('#card').click();
  expect(await said()).toEqual([]); // off by default

  await page.locator('#btnQuit').click();
  await openSettings(page);
  await page.locator('#segAuto button[data-v="on"]').click();
  await page.locator('#btnSetBack').click();
  await page.reload(); // remembered
  await expect(page.locator('#sNew')).toHaveText('1000'); // app loaded and wired up
  await page.locator('#segDir button[data-v="fr"]').click();
  await page.locator('#btnStart').click();
  const front = (await page.locator('#fWord').textContent())!;
  await expect.poll(said).toHaveLength(1);
  expect((await said())[0]).toBe(front.replace(/\((m|f|m\/f)\)/g, '').replace(/\.\.\./g, '').replace(/ \/ /g, ', '));

  // English → French: it speaks on reveal instead
  await page.locator('#btnQuit').click();
  await page.locator('#segDir button[data-v="en"]').click();
  await page.locator('#btnStart').click();
  const before = (await said()).length;
  await page.waitForTimeout(100);
  expect((await said()).length).toBe(before);
  await page.locator('#card').click();
  await expect.poll(async () => (await said()).length).toBe(before + 1);
});

test('Daily new-word limit: Smart review stops adding new words at the limit', async ({ page }) => {
  await page.goto('/');
  await openSettings(page);
  await page.locator('#segLimit button[data-v="10"]').click();
  await page.locator('#btnSetBack').click();
  await page.locator('#segSize button[data-v="20"]').click();
  await page.locator('#btnStart').click();
  await expect(page.locator('#progTxt')).toHaveText('0/10'); // only 10 new allowed, nothing else to review
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press(' ');
    await page.keyboard.press('3');
  }
  await expect(page.locator('#doneBox')).toBeVisible();
  await page.locator('#btnHome').click();
  await expect(page.locator('#dueLine')).toHaveText("Today's new words are done — nice work! Extra practice is still open.");

  // Smart review now offers practice on the 10 words already started, and no new ones
  await page.locator('#btnStart').click();
  await expect(page.locator('#progTxt')).toHaveText('0/10');
  for (let i = 0; i < 10; i++) {
    await expect(page.locator('#fLvl')).not.toHaveText('new');
    await page.keyboard.press(' ');
    await page.keyboard.press('2');
  }
  await page.locator('#btnHome').click();

  // If those words are then marked Known, there is nothing left to offer today
  await page.locator('#btnList').click();
  await page.locator('#segFilter button[data-v="learning"]').click();
  for (let i = 0; i < 10; i++) await page.locator('#items .item .kchip').first().click();
  await page.locator('#btnBack').click();
  let message = '';
  page.once('dialog', (d) => {
    message = d.message();
    void d.accept();
  });
  await page.locator('#btnStart').click();
  await expect.poll(() => message).toContain("That's your 10 new words for today");

  // Shuffle all isn't limited
  await page.locator('#segOrder button[data-v="shuffle"]').click();
  await page.locator('#btnStart').click();
  await expect(page.locator('#progTxt')).toHaveText('0/20');
  await page.locator('#btnQuit').click();

  // Raising the limit allows more today
  await page.locator('#segOrder button[data-v="smart"]').click();
  await openSettings(page);
  await page.locator('#segLimit button[data-v="30"]').click();
  await expect(page.locator('#limitHint')).toContainText("You've started 10 today");
  await page.locator('#btnSetBack').click();
  await page.locator('#btnStart').click();
  await expect(page.locator('#progTxt')).toHaveText('0/20');
  await expect(page.locator('#fLvl')).toHaveText('new');
});

test('"Again" on every card: the session still finishes', async ({ page }) => {
  await page.goto('/');
  await page.locator('#segSize button[data-v="10"]').click();
  await page.locator('#btnStart').click();
  let answers = 0;
  while (!(await page.locator('#doneBox').isVisible()) && answers < 100) {
    await page.keyboard.press(' ');
    await page.keyboard.press('1');
    answers++;
  }
  await expect(page.locator('#doneBox')).toBeVisible();
  expect(answers).toBe(40); // each card: first try + 3 comebacks
  await expect(page.locator('#doneTxt')).toHaveText('10 words reviewed · 0 easy · 0 hard · 40 repeated');
});

test.describe('reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test('the card flips instantly', async ({ page }) => {
    await page.goto('/');
    await page.locator('#btnStart').click();
    const dur = await page.locator('#card').evaluate((el) => getComputedStyle(el).transitionDuration);
    expect(dur).toBe('0s');
    await page.locator('#card').click();
    expect(await page.locator('#card .front').evaluate((el) => getComputedStyle(el).visibility)).toBe('hidden');
    expect(await page.locator('#card .back').evaluate((el) => getComputedStyle(el).visibility)).toBe('visible');
  });
});

test('the flip still animates normally without reduced motion', async ({ page }) => {
  await page.goto('/');
  await page.locator('#btnStart').click();
  expect(await page.locator('#card').evaluate((el) => getComputedStyle(el).transitionDuration)).toBe('0.45s');
});

test('keyboard focus is visible', async ({ page }) => {
  await page.goto('/');
  // Safari doesn't Tab to buttons by default, so focus one directly (as a keyboard would).
  for (const sel of ['#btnList', '#btnStart', '#cats .chip >> nth=0', '#segSize button >> nth=0']) {
    await page.locator(sel).focus();
    const o = await page.locator(sel).evaluate((el) => {
      const cs = getComputedStyle(el);
      return { visible: el.matches(':focus-visible'), style: cs.outlineStyle, width: cs.outlineWidth };
    });
    expect(o, sel).toEqual({ visible: true, style: 'solid', width: '3px' });
  }
  // The study card is focusable too (Space/Enter flips it).
  await page.locator('#btnStart').click();
  expect(await page.locator('#card').getAttribute('tabindex')).toBe('0');
  expect(await page.locator('#card').getAttribute('role')).toBe('button');
});

/** Every visible button can be hit 21px from its centre in each direction (a 44px target or more). */
async function checkTargets(page: Page, where: string) {
  const misses = await page.evaluate(() => {
    const out: string[] = [];
    for (const b of document.querySelectorAll<HTMLElement>('button')) {
      const r = b.getBoundingClientRect();
      if (!r.width || getComputedStyle(b).visibility === 'hidden' || r.bottom < 0 || r.top > innerHeight) continue;
      if (b.closest('.toast:not(.show), dialog:not([open])')) continue;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      for (const [x, y] of [
        [cx, cy - 21.5],
        [cx, cy + 21.5],
        [cx - 21.5, cy],
        [cx + 21.5, cy],
      ]) {
        if (y < 0 || y > innerHeight || x < 0 || x > innerWidth) continue;
        const hit = document.elementFromPoint(x, y);
        if (!hit || !(hit === b || b.contains(hit))) {
          out.push(`${b.id || b.className || b.textContent?.trim()} (${Math.round(r.width)}×${Math.round(r.height)}) at ${Math.round(x - cx)},${Math.round(y - cy)} hit ${hit?.id || hit?.className || hit?.tagName}`);
          break;
        }
      }
    }
    return out;
  });
  expect(misses, where).toEqual([]);
}

test('touch targets are at least 44×44px', async ({ page }) => {
  await page.goto('/');
  await checkTargets(page, 'home');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await checkTargets(page, 'home bottom');
  await page.locator('#btnStart').click();
  await checkTargets(page, 'study front');
  await page.locator('#card').click();
  await page.waitForFunction(() => document.getAnimations().length === 0); // let the flip finish
  await checkTargets(page, 'study back');
  await page.locator('#btnQuit').click();
  await page.locator('#btnList').click();
  await checkTargets(page, 'word list');
  await page.locator('#btnBack').click();
  await page.locator('#btnSort').click();
  await checkTargets(page, 'sort picker');
  await page.locator('#sortCats .chip').first().click();
  await checkTargets(page, 'sort card');
  await page.locator('#btnSortBack').click();
  await openSettings(page);
  await checkTargets(page, 'settings');
});

test('the Undo toast goes away when you leave the study screen', async ({ page }) => {
  await page.goto('/');
  await page.locator('#btnStart').click();
  await page.locator('#btnKnow').click();
  await expect(page.locator('#toast')).toHaveClass(/show/);
  await page.locator('#btnQuit').click();
  await expect(page.locator('#toast')).not.toHaveClass(/show/);
  await expect(page.locator('#sKnown')).toHaveText('1'); // leaving keeps it Known
});
