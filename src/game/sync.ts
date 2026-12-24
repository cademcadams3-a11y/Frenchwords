/**
 * French 1000 Speed: games on this phone, and backup and sync with the player's account
 * (docs/BACKEND_PLAN.md, section 3). Everything is saved on the phone first; games wait in an
 * outbox until the phone is online and signed in. Playing never waits for the network.
 */
import { createStore, get, set, update } from 'idb-keyval';
import { mergeMissed, nextCursor, unionGames, type GameRecord, type LinkType } from './merge';

/** Where the Supabase library keeps the sign-in session (localStorage). */
export const AUTH_KEY = 'fr1000-speed-auth';

export const cloudConfigured = !!import.meta.env.VITE_SUPABASE_URL && !!import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

const store = createStore('french1000-speed', 'kv');
const K = { games: 'games', outbox: 'outbox', cursor: 'syncCursor', missed: 'missed', base: 'missedBase', email: 'accountEmail' };

type Cloud = typeof import('./cloud');
let cloudP: Promise<Cloud> | null = null;
const cloud = (): Promise<Cloud> => (cloudP ??= import('./cloud'));

export function hasSession(): boolean {
  try {
    return !!localStorage.getItem(AUTH_KEY);
  } catch {
    return false;
  }
}

/* ---------- Status, for the screens ---------- */
export interface SyncStatus {
  /** off: not signed in; idle: signed in, nothing happening yet. */
  state: 'off' | 'idle' | 'syncing' | 'ok' | 'offline' | 'error';
  email: string;
  /** Games not yet on the server. */
  pending: number;
  /** When the last sync finished. */
  at: number;
}
let status: SyncStatus = { state: 'off', email: '', pending: 0, at: 0 };
const listeners = new Set<(s: SyncStatus) => void>();
export function onSyncStatus(fn: (s: SyncStatus) => void): void {
  listeners.add(fn);
  fn(status);
}
function setStatus(p: Partial<SyncStatus>): void {
  status = { ...status, ...p };
  for (const fn of listeners) fn(status);
}

/** Called with the combined games and missed words after a sync brought anything new. */
let onData: (games: GameRecord[], missed: number[]) => void = () => {};
export function onSyncedData(fn: typeof onData): void {
  onData = fn;
}

/** Told about sync failures that aren't just a lost connection (for crash reports). */
let onError: (e: unknown) => void = () => {};
export function onSyncError(fn: typeof onError): void {
  onError = fn;
}

/* ---------- On this phone ---------- */
export async function localGames(): Promise<GameRecord[]> {
  return (await get<GameRecord[]>(K.games, store).catch(() => undefined)) ?? [];
}

/** Saves a finished game on the phone and puts it in the outbox. */
export async function recordGame(rec: GameRecord): Promise<void> {
  await update<GameRecord[]>(K.games, (v) => [...(v ?? []), rec], store);
  await update<string[]>(K.outbox, (v) => [...(v ?? []), rec.id], store);
  setStatus({ pending: status.pending + 1 });
}

/** Restores the status line at start-up: who is signed in, how many games wait. */
export async function initSync(): Promise<void> {
  const [outbox, email] = await Promise.all([
    get<string[]>(K.outbox, store).catch(() => undefined),
    get<string>(K.email, store).catch(() => undefined),
  ]);
  setStatus({ pending: outbox?.length ?? 0, email: email ?? '', state: cloudConfigured && hasSession() ? 'idle' : 'off' });
  if (status.state === 'idle') void syncNow();
  window.addEventListener('online', () => void syncNow());
}

/* ---------- Signing in ---------- */
export async function sendCode(email: string): Promise<void> {
  await (await cloud()).sendCode(email);
}

export type SignInProof =
  | { code: string }
  | { tokenHash: string; type: LinkType }
  | { key: string }
  | { accessToken: string; refreshToken: string };

/** Signs in with the emailed code, a pasted link, the sign-in key, or the link's own landing. */
export async function verifyCode(email: string, proof: SignInProof): Promise<void> {
  const c = await cloud();
  const user =
    'code' in proof ? await c.verifyCode(email, proof.code)
    : 'key' in proof ? await c.useKey(proof.key)
    : 'accessToken' in proof ? await c.useLanding(proof.accessToken, proof.refreshToken)
    : await c.verifyLink(proof.tokenHash, proof.type);
  const who = user.email || email;
  await set(K.email, who, store);
  setStatus({ email: who, state: 'idle' });
  await syncNow();
}

/** Signs this phone out. Games stay on the phone. */
export async function signOut(): Promise<void> {
  if (hasSession()) await (await cloud()).signOut().catch(() => {});
  try {
    localStorage.removeItem(AUTH_KEY);
  } catch {
    /* nothing saved */
  }
  // Start from scratch next time, so another account gets every game on this phone.
  await Promise.all([set(K.email, '', store), set(K.cursor, null, store), set(K.base, [], store)]).catch(() => {});
  const games = await localGames();
  await set(K.outbox, games.map((g) => g.id), store).catch(() => {});
  setStatus({ state: 'off', email: '', pending: games.length, at: 0 });
}

/**
 * Deletes the account and everything in it on the server, then signs this phone out.
 * Games on this phone stay, and aren't sent again unless the player signs in later.
 */
export async function deleteAccount(): Promise<void> {
  if (!navigator.onLine) throw Object.assign(new Error('offline'), { code: 'offline' });
  await (await cloud()).deleteAccount();
  await signOut();
  await set(K.outbox, [], store).catch(() => {});
  setStatus({ pending: 0 });
}

/* ---------- Sync ---------- */
let running: Promise<void> | null = null;

/** Sends waiting games, fetches games from other devices and combines the missed words. */
export function syncNow(): Promise<void> {
  if (!cloudConfigured || !hasSession()) {
    setStatus({ state: 'off' });
    return Promise.resolve();
  }
  if (!navigator.onLine) {
    setStatus({ state: 'offline' });
    return Promise.resolve();
  }
  return (running ??= run().finally(() => (running = null)));
}

async function run(): Promise<void> {
  setStatus({ state: 'syncing' });
  try {
    const c = await cloud();
    const user = await c.currentUser();
    if (!user) {
      setStatus({ state: 'off', email: '' });
      return;
    }

    // 1. Send games that wait in the outbox.
    const [games, outbox] = await Promise.all([localGames(), get<string[]>(K.outbox, store).then((v) => v ?? [])]);
    const waiting = new Set(outbox);
    const unsent = games.filter((g) => waiting.has(g.id));
    if (unsent.length) {
      await c.pushGames(unsent);
      const sent = new Set(unsent.map((g) => g.id));
      // A game finished while this ran stays in the outbox.
      await update<string[]>(K.outbox, (v) => (v ?? []).filter((id) => !sent.has(id)), store);
      setStatus({ pending: ((await get<string[]>(K.outbox, store)) ?? []).length });
    } else setStatus({ pending: 0 });

    // 2. Fetch games from other devices.
    const cursor = (await get<string | null>(K.cursor, store)) ?? null;
    const pulled = await c.pullGames(cursor);
    const mine = await localGames();
    const merged = unionGames(mine, pulled.map(({ created_at: _, ...g }) => g));
    if (merged.length !== mine.length) await set(K.games, merged, store);
    await set(K.cursor, nextCursor(cursor, pulled), store);

    // 3. Combine the missed-words list.
    const [localMissed, base, remoteMissed] = await Promise.all([
      get<number[]>(K.missed, store).then((v) => v ?? []),
      get<number[]>(K.base, store).then((v) => v ?? []),
      c.pullMissed(),
    ]);
    const missed = mergeMissed(localMissed, remoteMissed ?? [], base);
    if (!remoteMissed || !sameList(missed, remoteMissed)) await c.pushMissed(user.id, missed);
    await Promise.all([set(K.missed, missed, store), set(K.base, missed, store)]);

    if (user.email && user.email !== status.email) await set(K.email, user.email, store);
    setStatus({ state: 'ok', at: Date.now(), email: user.email || status.email });
    onData(merged, missed);
  } catch (e) {
    // Everything stays on the phone and in the outbox; the next sync tries again.
    setStatus({ state: navigator.onLine ? 'error' : 'offline' });
    onError(e);
  }
}

function sameList(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
