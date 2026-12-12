/**
 * Acceptance check 6: side-by-side screenshots of the app against reference-design.html
 * at 390×844, light and dark. Writes screenshots/compare-*.png (reference left, app right)
 * and fails if the two differ by more than a small fraction of pixels.
 *
 * Phase 2 adds things the reference doesn't have (a 4th "Known" stat, the "Sort words" link,
 * and the "I know this" button under the card; Phase 3 adds the Settings / Install row). For the card front/back, the new button is
 * hidden so the ported card must still match pixel for pixel. Home has changed on purpose, so
 * its sheet is written for review but not asserted. Screenshots of the new screens are written too.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const REFERENCE = pathToFileURL(resolve('french-1000-handoff/reference-design.html')).href;
const OUT = resolve('screenshots');

// Same seeded Math.random in both pages, so both pick the same first card.
const SEED_RANDOM = `(() => {
  let a = 42;
  Math.random = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
})();`;

type Shot = 'home' | 'front' | 'back';

/** Phase 2 additions to hide when comparing the card against the reference. */
const HIDE_NEW_ON_CARD = '#btnKnow{display:none !important}';

/**
 * The reference has a WebKit bug: the card's back face can show through, mirrored (see styles.css).
 * The app fixes it; apply the same fix to the reference so we compare the design, not the bug.
 */
const REFERENCE_WEBKIT_FIX = `.face{transition:visibility 0s}
.card:not(.flip) .back{visibility:hidden}
.card.flip .front{visibility:hidden;transition-delay:.1s}
.card.flip .back{visibility:visible;transition-delay:.1s}`;

async function capture(page: Page, url: string, shot: Shot, hideCss = ''): Promise<Buffer> {
  await page.addInitScript(SEED_RANDOM);
  await page.goto(url);
  if (hideCss) await page.addStyleTag({ content: hideCss });
  await expect(page.locator('#sNew')).toHaveText('1000');
  if (shot !== 'home') {
    await page.locator('#btnStart').click();
    await expect(page.locator('#fWord')).not.toBeEmpty();
    if (shot === 'back') {
      await page.locator('#card').click();
      await page.waitForTimeout(600); // let the flip finish
    }
  }
  return page.screenshot();
}

/** Fraction of pixels that differ, computed in the browser with a canvas. */
async function diffRatio(page: Page, a: Buffer, b: Buffer): Promise<number> {
  return page.evaluate(
    async ([a64, b64]) => {
      const load = (src: string) =>
        new Promise<HTMLImageElement>((ok) => {
          const i = new Image();
          i.onload = () => ok(i);
          i.src = 'data:image/png;base64,' + src;
        });
      const [ia, ib] = await Promise.all([load(a64), load(b64)]);
      const px = (img: HTMLImageElement) => {
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, c.width, c.height).data;
      };
      const da = px(ia);
      const db = px(ib);
      if (da.length !== db.length) return 1;
      let diff = 0;
      for (let i = 0; i < da.length; i += 4) {
        if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 30) diff++;
      }
      return diff / (da.length / 4);
    },
    [a.toString('base64'), b.toString('base64')],
  );
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} mode`, () => {
    test.use({ viewport: { width: 390, height: 844 }, colorScheme, deviceScaleFactor: 2 });

    for (const shot of ['home', 'front', 'back'] as const) {
      test(`${shot} matches the reference`, async ({ browser, baseURL }) => {
        const ctxOpts = { viewport: { width: 390, height: 844 }, colorScheme, deviceScaleFactor: 2 };
        const refCtx = await browser.newContext(ctxOpts);
        const appCtx = await browser.newContext(ctxOpts);
        const ref = await capture(await refCtx.newPage(), REFERENCE, shot, REFERENCE_WEBKIT_FIX);
        const app = await capture(await appCtx.newPage(), baseURL + '/', shot, shot === 'home' ? '' : HIDE_NEW_ON_CARD);

        mkdirSync(OUT, { recursive: true });
        const sheet = await refCtx.newPage();
        await sheet.setViewportSize({ width: 800, height: 880 });
        await sheet.setContent(`<body style="margin:0;display:flex;gap:20px;background:#888;padding:10px">
          <img style="width:390px" src="data:image/png;base64,${ref.toString('base64')}">
          <img style="width:390px" src="data:image/png;base64,${app.toString('base64')}"></body>`);
        await sheet.screenshot({ path: `${OUT}/compare-${colorScheme}-${shot}.png`, fullPage: true });

        const ratio = await diffRatio(sheet, ref, app);
        console.log(`${colorScheme}/${shot}: ${(ratio * 100).toFixed(2)}% of pixels differ`);
        if (shot !== 'home') expect(ratio).toBeLessThan(0.005);

        await refCtx.close();
        await appCtx.close();
      });
    }
  });
}

/** The new Phase 2 screens, for review (no reference to compare with). */
for (const colorScheme of ['light', 'dark'] as const) {
  test(`new screens (${colorScheme})`, async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.addInitScript(SEED_RANDOM);
    await page.goto(baseURL + '/');
    mkdirSync(OUT, { recursive: true });
    const shot = (name: string) => page.screenshot({ path: `${OUT}/new-${colorScheme}-${name}.png` });

    await page.locator('#btnStart').click();
    await shot('study-front');
    await page.locator('#btnKnow').click();
    await shot('study-toast');
    await page.locator('#btnQuit').click();

    await page.locator('#btnSort').click();
    await shot('sort-picker');
    await page.locator('#sortCats .chip').first().click();
    await shot('sort-card');

    await page.locator('#btnSortBack').click();
    await page.locator('#btnList').click();
    await page.locator('#segFilter button[data-v="known"]').click();
    await shot('list-known');
    await page.locator('#segFilter button[data-v="all"]').click();
    await shot('list-all');

    await page.locator('#btnBack').click();
    await page.locator('#btnReset').click();
    await shot('reset-dialog');
    await page.locator('#btnResetCancel').click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot('home');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await shot('home-bottom');

    await page.locator('#btnSettings').click();
    await shot('settings');
    await page.locator('#importFile').setInputFiles({
      name: 'b.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ app: 'french-1000', version: 1, p: { 1: { b: 4, d: 0 } }, k: [2, 3] })),
    });
    await shot('import-dialog');
    await page.locator('#btnImportCancel').click();
    await page.locator('#btnSetInstall').click();
    await shot('install-ios');
    await ctx.close();
  });
}

/** Speed Round screens for review (SPEED_ROUND.md test 5): setup, in-game, results. */
for (const colorScheme of ['light', 'dark'] as const) {
  test(`speed round screens (${colorScheme})`, async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.addInitScript(SEED_RANDOM);
    await page.clock.install();
    await page.goto(baseURL + '/');
    mkdirSync(OUT, { recursive: true });
    const shot = (name: string) => page.screenshot({ path: `${OUT}/speed-${colorScheme}-${name}.png` });
    await shot('home');
    await page.locator('#btnSpeed').click();
    await shot('setup');
    await page.locator('#btnSpStart').click();
    await page.clock.runFor(3200);
    await shot('game');
    await page.locator('#spOpts button').first().click();
    await page.clock.runFor(80);
    await shot('feedback');
    await page.clock.fastForward(70_000);
    await page.clock.runFor(100);
    await expect(page.locator('#spResults')).toBeVisible();
    await shot('results');
    await ctx.close();
  });
}
