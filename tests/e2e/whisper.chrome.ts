/**
 * Whisper test copy, end to end with real speech recognition: a French voice saying a word is
 * fed to Chromium as its microphone. Build first, then run with the chrome project:
 *   VITE_VARIANT=whispertest npx vite build --outDir dist-whisper
 *   npx playwright test tests/e2e/whisper.chrome.ts --project chrome-installable
 * (CHROMIUM_PATH=… uses a preinstalled Chromium instead of Playwright's own.)
 * Speech comes from macOS `say`, or from VOICE_WAV_DIR (WAV files named after the words, e.g.
 * chaise.wav, made with any French TTS such as Piper). Skipped when neither is available.
 */
import { chromium, expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serveDist } from './static-server';

const DIST = 'dist-whisper';
const WAVS = process.env.VOICE_WAV_DIR;
const CHAISE = 614; // la chaise = chair

test.skip(
  !existsSync(join(DIST, 'ort')) || (process.platform !== 'darwin' && !WAVS),
  'needs the Whisper build and a French voice',
);
test.setTimeout(300_000);

function speech(dir: string, word: string): string {
  if (WAVS) return join(WAVS, `${word}.wav`);
  const file = join(dir, 'mic.wav');
  execFileSync('say', ['-v', 'Thomas', '-o', file, '--file-format=WAVE', '--data-format=LEI16@16000', `[[slnc 1000]] ${word} [[slnc 3000]]`]);
  return file;
}

/** Only "la chaise" left to study, English → French, voice answers on. */
async function seed(page: Page, dir: string) {
  const backup = {
    app: 'french-1000',
    version: 1,
    exportedAt: new Date().toISOString(),
    p: {},
    k: Array.from({ length: 1000 }, (_, i) => i + 1).filter((id) => id !== CHAISE),
    o: { dir: 'en', size: '10', order: 'smart', cats: ['home-objects'] },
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

async function answerChair(word: string) {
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
  await expect(page.locator('#voiceHint')).toContainText('Ready (Whisper)', { timeout: 240_000 });
  expect(requests.every((u) => u.startsWith(server.url) || u.startsWith('blob:') || u.startsWith('data:'))).toBe(true);

  await server.stop(); // offline from here on
  await page.reload();
  await expect(page.locator('#sNew')).toHaveText('1');
  await page.locator('#btnStart').click();
  await expect(page.locator('#fWord')).toHaveText('chair');
  await expect(page.locator('#btnMic')).toBeEnabled({ timeout: 120_000 }); // model from this device
  await page.locator('#btnMic').click();
  const t0 = Date.now();
  await expect(page.locator('#micTxt')).toHaveText('Checking…', { timeout: 15_000 });
  const t1 = Date.now();
  await expect(page.locator('#voiceMsg')).not.toBeEmpty({ timeout: 60_000 });
  console.log(`[timing] ${word}: heard after ${t1 - t0} ms, checked in ${Date.now() - t1} ms`);
  return { dir, context, page };
}

test('saying the French word flips the card and counts it, offline after the first download', async () => {
  const { dir, context, page } = await answerChair('chaise');
  await expect(page.locator('#voiceMsg')).toHaveText(/✓ You said “(la )?chaise”/i, { timeout: 30_000 });
  await expect(page.locator('#doneBox')).toBeVisible({ timeout: 5_000 });
  await expect(page.locator('#doneTxt')).toContainText('1 easy');
  await context.close();
  rmSync(dir, { recursive: true, force: true });
});

test('a different word is not accepted', async () => {
  const { dir, context, page } = await answerChair('maison');
  await expect(page.locator('#voiceMsg')).toHaveText(/Heard “.*maison.*”\. Try again/i, { timeout: 30_000 });
  await expect(page.locator('#card')).not.toHaveClass(/flip/);
  await context.close();
  rmSync(dir, { recursive: true, force: true });
});
