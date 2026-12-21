/**
 * French 1000 Speed (speed/), end to end with real speech recognition: a recorded French voice is
 * Chromium's microphone, played on a loop, so the always-on mic hears it again and again.
 * The word list is cut to one word ("la voiture" = car) so the voice always matches the card.
 *   VOICE_WAV_DIR=… npx playwright test tests/e2e/game.chrome.ts --project chrome-installable
 * (CHROMIUM_PATH=… uses a preinstalled Chromium.) Needs the build (npm run build) and WAV files
 * named after the words (la_voiture.wav, maison.wav), made with any French TTS such as Piper.
 */
import { chromium, expect, test } from '@playwright/test';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serveDist } from './static-server';

const DIST = 'dist';
const WAVS = process.env.VOICE_WAV_DIR;

test.skip(!existsSync(join(DIST, 'ort')) || !WAVS, 'needs the build and VOICE_WAV_DIR');
test.setTimeout(300_000);

const words = (): unknown[] => {
  const file = readdirSync(join(DIST, 'assets')).find((f) => /^words-.*\.json$/.test(f))!;
  return (JSON.parse(readFileSync(join(DIST, 'assets', file), 'utf8')) as { id: number }[]).filter((w) => w.id === 736);
};

async function play(wav: string) {
  const server = await serveDist(DIST);
  const dir = mkdtempSync(join(tmpdir(), 'fr1000-game-'));
  const context = await chromium.launchPersistentContext(join(dir, 'profile'), {
    executablePath: process.env.CHROMIUM_PATH,
    headless: true,
    viewport: { width: 390, height: 844 },
    // No service worker, so the one-word list below is what the page gets.
    serviceWorkers: 'block',
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${join(WAVS!, wav)}`, '--autoplay-policy=no-user-gesture-required'],
  });
  const page = context.pages()[0] ?? (await context.newPage());
  if (process.env.VOICE_DEBUG) page.on('console', (m) => console.log('[page]', m.text().slice(0, 300)));
  const offsite: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith(server.url) && !/^(blob|data):/.test(r.url())) offsite.push(r.url());
  });
  await page.route(/\/assets\/words-.*\.json$/, (r) => r.fulfill({ json: words() }));
  await page.goto(`${server.url}speed/`);
  await expect(page.locator('#startSub')).toContainText('Mic on', { timeout: 240_000 });
  const done = async () => {
    expect(offsite).toEqual([]);
    await context.close();
    await server.stop();
    rmSync(dir, { recursive: true, force: true });
  };
  return { page, done };
}

test('saying the word scores, and time running out shows the results', async () => {
  const { page, done } = await play('la_voiture.wav');
  await page.locator('#welcome').click();
  await expect(page.locator('#count')).toBeVisible();
  await expect(page.locator('#play')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#en')).toHaveText('the car');
  // The looping voice answers again and again: a streak builds.
  await expect.poll(() => page.evaluate(() => window.__speed!.game().said), { timeout: 90_000 }).toBeGreaterThanOrEqual(3);
  expect(Number((await page.locator('#score').textContent())!.replace(/\D/g, ''))).toBeGreaterThan(0);
  await expect(page.locator('#mult')).toHaveText('×2');
  // End the game early.
  await page.evaluate(() => {
    const g = window.__speed!.game();
    g.clockMs = 300;
    g.freezeMs = 0;
  });
  await expect(page.locator('#over')).toBeVisible({ timeout: 5_000 });
  await expect(page.locator('#stSaid')).not.toHaveText('0');
  // The game is saved on the phone for backup (not sent anywhere: not signed in).
  const saved = await page.evaluate(
    () =>
      new Promise<{ score: number; said: number }[]>((resolve) => {
        const open = indexedDB.open('french1000-speed');
        open.onsuccess = () => {
          const get = open.result.transaction('kv').objectStore('kv').get('games');
          get.onsuccess = () => resolve(get.result ?? []);
        };
      }),
  );
  expect(saved).toHaveLength(1);
  expect(saved[0].said).toBeGreaterThanOrEqual(3);
  await done();
});

test('a wrong word is a miss; after 3 the answer is shown', async () => {
  const { page, done } = await play('maison.wav');
  await page.locator('#welcome').click();
  await expect(page.locator('#play')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#sub')).toContainText('Heard', { timeout: 60_000 });
  await expect(page.locator('#card')).toHaveClass(/shown/, { timeout: 90_000 });
  await expect(page.locator('#fr')).toHaveText('la voiture');
  await expect(page.locator('#sub')).toHaveText('Say it to keep going. No points.');
  expect(await page.evaluate(() => window.__speed!.game().score)).toBe(0);
  await done();
});

test('works offline once loaded, with no requests off the site', async () => {
  const server = await serveDist(DIST);
  const dir = mkdtempSync(join(tmpdir(), 'fr1000-game-'));
  const context = await chromium.launchPersistentContext(join(dir, 'profile'), {
    executablePath: process.env.CHROMIUM_PATH,
    headless: true,
    viewport: { width: 390, height: 844 },
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${join(WAVS!, 'la_voiture.wav')}`],
  });
  const page = context.pages()[0] ?? (await context.newPage());
  const offsite: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith(server.url) && !/^(blob|data):/.test(r.url())) offsite.push(r.url());
  });
  await page.goto(`${server.url}speed/`);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise((ok) => navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true }));
  });
  await expect(page.locator('#startSub')).toContainText('Mic on', { timeout: 240_000 });
  await server.stop();
  await context.setOffline(true);
  const failed: string[] = [];
  page.on('requestfailed', (r) => failed.push(r.url()));
  await page.reload();
  await expect(page.locator('#startSub')).toContainText('Mic on', { timeout: 60_000 });
  await page.locator('#welcome').click();
  await expect(page.locator('#play')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#en')).not.toBeEmpty();
  expect(failed).toEqual([]);
  expect(offsite).toEqual([]);
  await context.close();
  rmSync(dir, { recursive: true, force: true });
});
