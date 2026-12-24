import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SyncStatus } from '../../src/game/sync';
import { bestScore, cleanCode, cleanEmail, mergeMissed, nextCursor, parseSignInKey, parseSignInLink, readLanding, unionGames, type GameRecord } from '../../src/game/merge';

/* ---------- Fakes: IndexedDB (idb-keyval), the Supabase calls, the browser ---------- */
const db = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  createStore: () => ({}),
  get: async (k: string) => structuredClone(db.get(k)),
  set: async (k: string, v: unknown) => void db.set(k, structuredClone(v)),
  update: async (k: string, fn: (v: unknown) => unknown) => void db.set(k, structuredClone(fn(structuredClone(db.get(k))))),
}));

interface Row extends GameRecord { created_at: string; user_id: string }
const server = { games: [] as Row[], missed: null as number[] | null, user: { id: 'u1', email: 'a@b.c' } as { id: string; email: string } | null, clock: 0, fail: false };
vi.mock('../../src/game/cloud', () => ({
  currentUser: async () => server.user,
  pushGames: async (games: GameRecord[]) => {
    if (server.fail) throw new Error('boom');
    for (const g of games)
      if (!server.games.some((r) => r.id === g.id))
        server.games.push({ ...structuredClone(g), user_id: server.user!.id, created_at: new Date(Date.UTC(2026, 11, 21, 0, 0, ++server.clock)).toISOString() });
  },
  pullGames: async (since: string | null) => server.games.filter((r) => !since || r.created_at > since).map(({ user_id: _, ...r }) => structuredClone(r)),
  pullMissed: async () => server.missed && [...server.missed],
  pushMissed: async (_: string, m: number[]) => void (server.missed = [...m]),
  signOut: async () => {},
  deleteAccount: async () => {
    server.games = server.games.filter((r) => r.user_id !== server.user!.id);
    server.missed = null;
  },
}));

const ls = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => ls.set(k, v), removeItem: (k: string) => ls.delete(k) });
vi.stubGlobal('navigator', { onLine: true });
vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');

const sync = await import('../../src/game/sync');

let n = 0;
function game(score: number, missed: number[] = []): GameRecord {
  n++;
  return { id: `g${n}`, played_at: new Date(Date.UTC(2026, 11, 20, 0, n)).toISOString(), score, said: 3, best_streak: 2, avg_ms: 1500, powerups: { flame: 0, freeze: 0, shield: 0 }, missed, app_version: 'test' };
}

/** Pretends to be a second phone: its own local data, same server. */
function swapPhone(other: Map<string, unknown>): Map<string, unknown> {
  const mine = new Map(db);
  db.clear();
  for (const [k, v] of other) db.set(k, v);
  return mine;
}

beforeEach(() => {
  db.clear();
  ls.clear();
  ls.set(sync.AUTH_KEY, '{"session":1}');
  server.games = [];
  server.missed = null;
  server.user = { id: 'u1', email: 'a@b.c' };
  server.fail = false;
  (navigator as { onLine: boolean }).onLine = true;
});

describe('combining games from two devices (pure)', () => {
  it('union keeps each game once, oldest first', () => {
    const [a, b, c] = [game(1), game(2), game(3)];
    expect(unionGames([c, a], [b, a]).map((g) => g.id)).toEqual([a.id, b.id, c.id]);
  });
  it('best score comes from the games, or the older saved best if higher', () => {
    expect(bestScore([game(300), game(900)], 500)).toBe(900);
    expect(bestScore([game(300)], 500)).toBe(500);
    expect(bestScore([])).toBe(0);
  });
  it('missed words: this device first, each once, and words said right here are dropped from the other list', () => {
    expect(mergeMissed([1, 2], [2, 3])).toEqual([1, 2, 3]);
    // Word 5 was in the list at the last sync and this phone has since said it right.
    expect(mergeMissed([1], [5, 6], [1, 5])).toEqual([1, 6]);
    expect(mergeMissed(Array.from({ length: 40 }, (_, i) => i), [])).toHaveLength(30);
  });
  it('the next download starts a little before the newest game downloaded', () => {
    expect(nextCursor(null, [])).toBeNull();
    expect(nextCursor('x', [])).toBe('x');
    expect(nextCursor(null, [{ created_at: '2026-12-21T00:10:00.000Z' }, { created_at: '2026-12-21T00:20:00.000Z' }])).toBe('2026-12-21T00:15:00.000Z');
  });
  it('sign-in codes and emails are tidied or refused', () => {
    expect(cleanCode(' 123 456 ')).toBe('123456');
    expect(cleanCode('12345')).toBeNull();
    expect(cleanCode('12345678')).toBe('12345678');
    expect(cleanEmail('  Me@Example.COM ')).toBe('me@example.com');
    expect(cleanEmail('me@example')).toBeNull();
  });
});

describe('the sign-in link from the email, pasted', () => {
  const P = 'https://abcd.supabase.co';
  const link = `${P}/auth/v1/verify?token=0123456789abcdef0123456789abcdef&type=magiclink&redirect_to=https://x.github.io/Frenchwords/speed/`;
  it('gives the token and type', () => {
    expect(parseSignInLink(link, P)).toEqual({ tokenHash: '0123456789abcdef0123456789abcdef', type: 'magiclink' });
    expect(parseSignInLink(`  Log in: ${link.replace('magiclink', 'signup').replace(/&/g, '&amp;')} `, P)).toEqual({ tokenHash: '0123456789abcdef0123456789abcdef', type: 'signup' });
  });
  it('refuses other sites, other pages, and links without a token', () => {
    expect(parseSignInLink(link.replace(P, 'https://evil.example'), P)).toBeNull();
    expect(parseSignInLink(link.replace('/verify', '/other'), P)).toBeNull();
    expect(parseSignInLink(`${P}/auth/v1/verify?type=magiclink`, P)).toBeNull();
    expect(parseSignInLink('123456', P)).toBeNull();
  });
});

describe('the sign-in key and the page the link opens', () => {
  it('finds the key in pasted text', () => {
    expect(parseSignInKey(' F1000-ab12CD34ef ')).toBe('ab12CD34ef');
    expect(parseSignInKey('Key: F1000-ab12_cd-34\n')).toBe('ab12_cd-34');
    expect(parseSignInKey('ab12CD34ef')).toBeNull();
    expect(parseSignInKey('F1000-short')).toBeNull();
  });
  it('reads a sign-in or an error after "#"', () => {
    expect(readLanding('#access_token=a.b.c&expires_in=3600&refresh_token=r123&token_type=bearer&type=magiclink')).toEqual({ ok: true, accessToken: 'a.b.c', refreshToken: 'r123' });
    expect(readLanding('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired')).toEqual({ ok: false, code: 'otp_expired', message: 'Email link is invalid or has expired' });
    expect(readLanding('')).toBeNull();
    expect(readLanding('#top')).toBeNull();
  });
});

describe('sync', () => {
  it('a finished game waits in the outbox and is sent once', async () => {
    await sync.recordGame(game(400));
    expect(db.get('outbox')).toHaveLength(1);
    await sync.syncNow();
    expect(server.games).toHaveLength(1);
    expect(db.get('outbox')).toEqual([]);
    await sync.syncNow();
    expect(server.games).toHaveLength(1);
  });

  it('a new phone gets every game and the best score; both phones end with the same games', async () => {
    const onData = vi.fn();
    sync.onSyncedData(onData);
    await sync.recordGame(game(400));
    await sync.recordGame(game(1200, [7]));
    await sync.syncNow();
    const phoneA = swapPhone(new Map()); // phone B, nothing on it
    await sync.recordGame(game(800));
    await sync.syncNow();
    expect((db.get('games') as GameRecord[]).map((g) => g.score).sort()).toEqual([1200, 400, 800]);
    expect(bestScore(onData.mock.lastCall![0])).toBe(1200);
    swapPhone(phoneA); // back to phone A
    await sync.syncNow();
    expect(db.get('games') as GameRecord[]).toHaveLength(3);
  });

  it('missed words are combined across phones', async () => {
    db.set('missed', [1, 2]);
    await sync.syncNow();
    expect(server.missed).toEqual([1, 2]);
    const phoneA = swapPhone(new Map([['missed', [9]]]));
    await sync.syncNow();
    expect(db.get('missed')).toEqual([9, 1, 2]);
    swapPhone(phoneA);
    db.set('missed', [2]); // phone A said word 1 right since
    await sync.syncNow();
    expect(server.missed).toEqual([2, 9]);
  });

  it('offline: nothing is sent, the game stays in the outbox, and it goes later', async () => {
    (navigator as { onLine: boolean }).onLine = false;
    await sync.recordGame(game(100));
    await sync.syncNow();
    expect(server.games).toHaveLength(0);
    let st!: SyncStatus;
    sync.onSyncStatus((s) => (st = s));
    expect(st.state).toBe('offline');
    expect(st.pending).toBe(1);
    (navigator as { onLine: boolean }).onLine = true;
    await sync.syncNow();
    expect(server.games).toHaveLength(1);
    expect(st.state).toBe('ok');
  });

  it('a failed send keeps the game in the outbox and reports the error', async () => {
    const onError = vi.fn();
    sync.onSyncError(onError);
    server.fail = true;
    await sync.recordGame(game(100));
    await sync.syncNow();
    expect(onError).toHaveBeenCalled();
    expect(db.get('outbox')).toHaveLength(1);
    server.fail = false;
    await sync.syncNow();
    expect(server.games).toHaveLength(1);
  });

  it('signed out: never contacts the server; signing out queues every game for the next account', async () => {
    await sync.recordGame(game(100));
    await sync.syncNow();
    await sync.signOut();
    expect(ls.has(sync.AUTH_KEY)).toBe(false);
    await sync.recordGame(game(200));
    server.games = [];
    await sync.syncNow();
    expect(server.games).toHaveLength(0);
    expect(db.get('outbox')).toHaveLength(2);
  });

  it('delete my account: server data gone, phone signed out, games kept here and not re-sent', async () => {
    await sync.recordGame(game(300));
    await sync.syncNow();
    await sync.deleteAccount();
    expect(server.games).toHaveLength(0);
    expect(ls.has(sync.AUTH_KEY)).toBe(false);
    expect(db.get('games') as GameRecord[]).toHaveLength(1);
    expect(db.get('outbox')).toEqual([]);
  });

  it('delete my account needs a connection', async () => {
    (navigator as { onLine: boolean }).onLine = false;
    await expect(sync.deleteAccount()).rejects.toMatchObject({ code: 'offline' });
    expect(ls.has(sync.AUTH_KEY)).toBe(true);
  });
});
