/**
 * French 1000 Speed: signing in with an emailed code, and backing up games. Supabase is faked
 * here (no real account or email), so this checks the screens and what the game sends.
 *   npx playwright test tests/e2e/game-account.chrome.ts --project chrome-installable
 * (CHROMIUM_PATH=… uses a preinstalled Chromium.) Needs the build (npm run build).
 */
import { chromium, expect, test, type Route } from '@playwright/test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serveDist } from './static-server';

const DIST = 'dist';
const SUPABASE = /^VITE_SUPABASE_URL=(.+)$/m.exec(existsSync('.env') ? readFileSync('.env', 'utf8') : '')?.[1]?.trim();
test.skip(!existsSync(join(DIST, 'speed')) || !SUPABASE, 'needs the build and VITE_SUPABASE_URL in .env');

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const USER = { id: '11111111-2222-4333-8444-555555555555', email: 'player@example.com', aud: 'authenticated', role: 'authenticated' };

for (const how of ['code', 'key'] as const)
test(`sign in with a ${how}, then saved games are backed up and a tap on the sheet never starts a game`, async () => {
  const server = await serveDist(DIST);
  const dir = mkdtempSync(join(tmpdir(), 'fr1000-acct-'));
  const context = await chromium.launchPersistentContext(join(dir, 'profile'), {
    executablePath: process.env.CHROMIUM_PATH,
    headless: true,
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
  });
  const page = context.pages()[0] ?? (await context.newPage());
  const calls: { method: string; path: string; body: unknown }[] = [];
  const otherHosts: string[] = [];
  const otpUrls: string[] = [];
  page.on('request', (r) => {
    const u = r.url();
    if (!u.startsWith(server.url) && !u.startsWith(SUPABASE!) && !/^(blob|data):/.test(u)) otherHosts.push(u);
  });
  const exp = Math.floor(Date.now() / 1000) + 3600;
  await page.route(`${SUPABASE}/**`, async (route: Route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    calls.push({ method: req.method(), path, body: req.postDataJSON?.() ?? null });
    otpUrls.push(req.url());
    if (path === '/auth/v1/otp') return route.fulfill({ json: {} });
    if (path === '/auth/v1/verify' || path === '/auth/v1/token') {
      const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER.id, email: USER.email, role: 'authenticated', aud: 'authenticated', exp })}.sig`;
      return route.fulfill({ json: { access_token: token, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'r1', user: USER } });
    }
    if (path.startsWith('/rest/v1/') && req.method() === 'GET') return route.fulfill({ json: [] });
    if (path.startsWith('/rest/v1/')) return route.fulfill({ status: 201, body: '' });
    return route.fulfill({ status: 404, json: {} });
  });

  await page.goto(`${server.url}speed/`);
  // A game played before signing in, saved on this phone.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('french1000-speed');
        open.onsuccess = () => {
          const tx = open.result.transaction('kv', 'readwrite');
          const rec = { id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', played_at: new Date().toISOString(), score: 1450, said: 9, best_streak: 6, avg_ms: 1400, powerups: { flame: 1, freeze: 0, shield: 1 }, missed: [12], app_version: 'test' };
          tx.objectStore('kv').put([rec], 'games');
          tx.objectStore('kv').put([rec.id], 'outbox');
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
        open.onerror = () => reject(open.error);
      }),
  );
  await page.reload();
  expect(calls).toEqual([]); // not signed in: Supabase is never contacted
  await expect(page.locator('#best')).toHaveText('1,450');

  const btn = page.locator('#acctBtn');
  await expect(btn).toHaveText('Back up');
  await btn.click();
  await expect(page.locator('#acct')).toBeVisible();
  await expect(page.locator('#welcome')).toBeVisible(); // the tap didn't start a game
  await expect(page.locator('#acctEmail')).toBeFocused();

  await page.locator('#emailForm button').click();
  await expect(page.locator('#acctErr')).toHaveText('Type your email address.');
  await page.locator('#acctEmail').fill(' Player@Example.com ');
  await page.keyboard.press('Enter');
  await expect(page.locator('#codeNote')).toContainText('player@example.com');
  expect(calls.find((c) => c.path === '/auth/v1/otp')?.body).toMatchObject({ email: 'player@example.com', create_user: true });
  // The email's link comes back to this page.
  expect(decodeURIComponent(otpUrls.find((u) => u.includes('/auth/v1/otp'))!)).toContain(`redirect_to=${server.url}speed/`);

  if (how === 'code') await page.locator('#acctCode').fill('123 456');
  else {
    await page.locator('#acctCode').fill('https://example.com/some-link');
    await page.keyboard.press('Enter');
    await expect(page.locator('#acctErr')).toContainText("That's a link. Tap it in the email instead");
    await page.locator('#acctCode').fill('F1000-pastedKey123456');
  }
  await page.keyboard.press('Enter');
  await expect(page.locator('#acctWho')).toHaveText('player@example.com');
  await expect(page.locator('#acctState')).toContainText('Synced just now');
  expect(calls.find((c) => c.path === (how === 'code' ? '/auth/v1/verify' : '/auth/v1/token'))?.body).toMatchObject(
    how === 'code' ? { email: 'player@example.com', token: '123456', type: 'email' } : {},
  );
  if (how === 'key') expect(calls.find((c) => c.path === '/auth/v1/token')?.body).toMatchObject({ refresh_token: 'pastedKey123456' });

  // The saved game went to the server, then the missed words.
  const sent = calls.find((c) => c.path === '/rest/v1/game_results' && c.method === 'POST')?.body as { id: string; score: number }[];
  expect(sent.map((g) => [g.id, g.score])).toEqual([['aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', 1450]]);
  expect(calls.find((c) => c.path === '/rest/v1/speed_state' && c.method === 'POST')?.body).toMatchObject({ user_id: USER.id, missed: [] });

  await page.keyboard.press('Escape');
  await expect(page.locator('#acct')).toBeHidden();
  await expect(page.locator('#welcome')).toBeVisible();
  await expect(btn).toHaveText('Synced');

  // Delete my account: asks first, Cancel keeps it, then it calls the server and signs out.
  if (how === 'key') {
    await btn.click();
    await page.locator('#delAsk').click();
    await expect(page.locator('#acctDel')).toBeVisible();
    await page.locator('#delNo').click();
    await expect(page.locator('#acctWho')).toBeVisible();
    expect(calls.some((c) => c.path.includes('delete_my_account'))).toBe(false);
    await page.locator('#delAsk').click();
    await page.locator('#delYes').click();
    await expect(page.locator('#acctDone')).toHaveText('Your account and its saved games were deleted.');
    expect(calls.filter((c) => c.path === '/rest/v1/rpc/delete_my_account' && c.method === 'POST')).toHaveLength(1);
    await expect(page.locator('#acctEmail')).toBeVisible();
    await expect(btn).toHaveText('Back up');
    await page.keyboard.press('Escape');
    expect(otherHosts).toEqual([]);
    await context.close();
    await server.stop();
    rmSync(dir, { recursive: true, force: true });
    return;
  }

  // Still signed in after a reload; signing out works offline.
  await page.reload();
  await expect(btn).toHaveText('Synced');
  await context.setOffline(true);
  await btn.click();
  await page.locator('#signOut').click();
  await expect(page.locator('#acctEmail')).toBeVisible();
  await expect(btn).toHaveText('Back up');

  expect(otherHosts).toEqual([]);
  await context.close();
  await server.stop();
  rmSync(dir, { recursive: true, force: true });
});

test('the page the email link opens shows a key to copy, or says why the link failed', async () => {
  const server = await serveDist(DIST);
  const dir = mkdtempSync(join(tmpdir(), 'fr1000-land-'));
  const context = await chromium.launchPersistentContext(join(dir, 'profile'), {
    executablePath: process.env.CHROMIUM_PATH,
    headless: true,
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
  });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = context.pages()[0] ?? (await context.newPage());
  const supa: string[] = [];
  await page.route(`${SUPABASE}/**`, (r) => {
    supa.push(r.request().url());
    return r.fulfill({ status: 500, json: {} });
  });
  await page.goto(`${server.url}speed/#access_token=a.b.c&expires_in=3600&refresh_token=handoffKey987&token_type=bearer&type=magiclink`);
  await expect(page.locator('#handoff')).toBeVisible();
  await expect(page.locator('#handoffKey')).toHaveText('F1000-handoffKey987');
  expect(new URL(page.url()).hash).toBe(''); // not left in the address bar
  await page.locator('#handoffCopy').click();
  await expect(page.locator('#handoffCopy')).toContainText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('F1000-handoffKey987');
  await expect(page.locator('#welcome')).toBeVisible(); // no game started underneath
  expect(supa).toEqual([]); // copying doesn't use the key up

  await page.goto('about:blank'); // a fresh load, as when the email's link opens
  await page.goto(`${server.url}speed/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`);
  await expect(page.locator('#handoffBad')).toBeVisible();
  await expect(page.locator('#handoffWhy')).toHaveText('It was already used or has expired.');
  await page.locator('#handoffClose').click();
  await expect(page.locator('#handoff')).toBeHidden();

  await context.close();
  await server.stop();
  rmSync(dir, { recursive: true, force: true });
});
