/**
 * Voice-answer prototype, end to end with real speech recognition: macOS's French voice says a
 * word into a WAV file, and Chrome uses that file as its microphone. Needs macOS (`say`) and the
 * model fetched by scripts/fetch-voice-model.sh; skipped otherwise.
 */
import { chromium, expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serveDist } from './static-server';

const MODEL = 'dist/voice/vosk-model-small-fr-0.22.tar.gz';
const CHAISE = 614; // la chaise = chair

test.skip(process.platform !== 'darwin' || !existsSync(MODEL), 'needs macOS `say` and the voice model');
test.setTimeout(180_000);

/** A WAV of a French voice saying `text` with some silence around it. */
function speech(dir: string, text: string): string {
  const file = join(dir, 'mic.wav');
  execFileSync('say', ['-v', 'Thomas', '-o', file, '--file-format=WAVE', '--data-format=LEI16@16000', `[[slnc 700]] ${text} [[slnc 2500]]`]);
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

async function launch(say: string) {
  const dir = mkdtempSync(join(tmpdir(), 'fr1000-voice-'));
  const wav = speech(dir, say);
  const context = await chromium.launchPersistentContext(join(dir, 'profile'), {
    channel: 'chrome',
    headless: true,
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`],
  });
  const page = context.pages()[0] ?? (await context.newPage());
  if (process.env.VOICE_DEBUG) page.on('console', (m) => console.log('[page]', m.type(), m.text().slice(0, 300)));
  return { dir, context, page };
}

test('saying the French word flips the card and moves on, offline after the first download', async () => {
  const server = await serveDist();
  const { dir, context, page } = await launch('la chaise');
  await page.goto(server.url);
  await expect(page.locator('#sNew')).toHaveText('1000');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((ok) => navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true }));
    }
  });
  await seed(page, dir);
  // Turning voice on downloads the model once
  await expect(page.locator('#voiceHint')).toContainText('Ready. Works offline', { timeout: 120_000 });

  await server.stop(); // offline from here on
  await page.reload();
  await expect(page.locator('#sNew')).toHaveText('1'); // only la chaise left
  await page.locator('#btnStart').click();
  await expect(page.locator('#fWord')).toHaveText('chair');
  const mic = page.locator('#btnMic');
  await expect(mic).toBeVisible();
  await expect(mic).toBeEnabled({ timeout: 60_000 }); // model loaded from this device
  await mic.click();
  await expect(page.locator('#voiceMsg')).toHaveText(/✓ You said “(la )?chaise”/, { timeout: 15_000 });
  await expect(page.locator('#card')).toHaveClass(/flip/);
  // counted as Easy, and the session (one card) ends
  await expect(page.locator('#doneBox')).toBeVisible({ timeout: 5_000 });
  await expect(page.locator('#doneTxt')).toContainText('1 easy');
  await context.close();
  rmSync(dir, { recursive: true, force: true });
});

test('a different word is not accepted, and the card stays put', async () => {
  const server = await serveDist();
  const { dir, context, page } = await launch('la table');
  await page.goto(server.url);
  await expect(page.locator('#sNew')).toHaveText('1000');
  await seed(page, dir);
  await page.locator('#btnSetBack').click();
  await page.locator('#btnStart').click();
  await expect(page.locator('#fWord')).toHaveText('chair');
  await expect(page.locator('#btnMic')).toBeEnabled({ timeout: 120_000 });
  await page.locator('#btnMic').click();
  await expect(page.locator('#voiceMsg')).toHaveText(/Heard “(la )?table”\. Try again/, { timeout: 15_000 });
  await expect(page.locator('#card')).not.toHaveClass(/flip/);
  await expect(page.locator('#btnMic')).toHaveText(/Say it in French/);
  await context.close();
  await server.stop();
  rmSync(dir, { recursive: true, force: true });
});
