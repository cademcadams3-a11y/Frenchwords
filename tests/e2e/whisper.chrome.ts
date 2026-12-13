/**
 * Voice answers, end to end with real speech recognition: a French voice saying a word is fed to
 * Chromium as its microphone. Run with the chrome project (it builds the app first):
 *   npx playwright test tests/e2e/whisper.chrome.ts --project chrome-installable
 * (CHROMIUM_PATH=… uses a preinstalled Chromium instead of Playwright's own.)
 * Speech comes from macOS `say`, or from VOICE_WAV_DIR (WAV files named after the words, e.g.
 * la_voiture.wav, made with any French TTS such as Piper). Skipped when neither is available.
 */
import { chromium, expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serveDist } from './static-server';

const DIST = 'dist';
const WAVS = process.env.VOICE_WAV_DIR;
const VOITURE = 736; // la voiture = car

test.skip(
  !existsSync(join(DIST, 'ort')) || (process.platform !== 'darwin' && !WAVS),
  'needs the build and a French voice',
);
test.setTimeout(300_000);

function speech(dir: string, word: string): string {
  if (WAVS) return join(WAVS, `${word}.wav`);
  const file = join(dir, 'mic.wav');
  execFileSync('say', ['-v', 'Thomas', '-o', file, '--file-format=WAVE', '--data-format=LEI16@16000', `[[slnc 1000]] ${word.replace('_', ' ')} [[slnc 3000]]`]);
  return file;
}

/** Only "la voiture" left to study, English → French, voice answers on. */
async function seed(page: Page, dir: string) {
  const backup = {
    app: 'french-1000',
    version: 1,
    exportedAt: new Date().toISOString(),
    p: {},
    k: Array.from({ length: 1000 }, (_, i) => i + 1).filter((id) => id !== VOITURE),
    o: { dir: 'en', size: '10', order: 'smart', cats: ['places-travel'] },
    s: { autoplay: false, newLimit: '20', theme: 'system', voice: true },
    n: { day: '', count: 0 },
  };
  const file = join(dir, 'seed.json');
  writeFileSync(file, JSON.stringify(backup));
  await page.locator('#btnSettings').click();
  await page.locator('#importFile').setInputFiles(file);
  await page.locator('#btnImportOk').click();
  await expect(page.locator('#backupMsg')).toContainText('Progress restored');
}

async function launch(word: string) {
  const dir = mkdtempSync(join(tmpdir(), 'fr1000-whisper-'));
  const context = await chromium.launchPersistentContext(join(dir, 'profile'), {
    executablePath: process.env.CHROMIUM_PATH, // e.g. a preinstalled Chromium on Linux
    headless: true,
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${speech(dir, word)}`],
  });
  const page = context.pages()[0] ?? (await context.newPage());
  if (process.env.VOICE_DEBUG) page.on('console', (m) => console.log('[page]', m.type(), m.text().slice(0, 300)));
  return { dir, context, page };
}

async function answerCar(word: string) {
  const server = await serveDist(DIST);
  const { dir, context, page } = await launch(word);
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.goto(server.url);
  await expect(page.locator('#sNew')).toHaveText('1000');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise((ok) => navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true }));
  });
  await seed(page, dir);
  await expect(page.locator('#voiceHint')).toContainText('Ready. Works offline', { timeout: 240_000 });
  expect(requests.every((u) => u.startsWith(server.url) || u.startsWith('blob:') || u.startsWith('data:'))).toBe(true);

  await server.stop(); // offline from here on
  await page.reload();
  await expect(page.locator('#sNew')).toHaveText('1');
  await page.locator('#btnStart').click();
  await expect(page.locator('#fWord')).toHaveText('car');
  // Offline, the model loads by itself from this device's cache.
  await expect(page.locator('#micTxt')).toHaveText('Say it in French', { timeout: 120_000 });
  await page.locator('#btnMic').click();
  await expect(page.locator('#voiceMsg')).not.toBeEmpty({ timeout: 60_000 });
  return { dir, context, page };
}

test('saying the French word flips the card and counts it, offline after the first download', async () => {
  const { dir, context, page } = await answerCar('la_voiture');
  await expect(page.locator('#voiceMsg')).toHaveText(/✓ You said “(la )?voiture”/i, { timeout: 30_000 });
  await expect(page.locator('#doneBox')).toBeVisible({ timeout: 5_000 });
  await expect(page.locator('#doneTxt')).toContainText('1 easy');
  await context.close();
  rmSync(dir, { recursive: true, force: true });
});

test('a different word is not accepted', async () => {
  const { dir, context, page } = await answerCar('maison');
  await expect(page.locator('#voiceMsg')).toHaveText(/Heard “.*maison.*”\. Try again/i, { timeout: 30_000 });
  await expect(page.locator('#card')).not.toHaveClass(/flip/);
  await context.close();
  rmSync(dir, { recursive: true, force: true });
});
