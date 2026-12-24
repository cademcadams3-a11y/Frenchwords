/**
 * French 1000 Speed: how games from different devices are combined (docs/BACKEND_PLAN.md,
 * section 3). Pure, so it is unit-tested. Games are never edited, only added, so combining is a
 * union by id; the best score and stats are worked out from the games.
 */

/** One finished game, as stored on the phone and in Supabase (table game_results). */
export interface GameRecord {
  /** Made on the phone (a UUID), so sending it twice is harmless. */
  id: string;
  /** ISO time the game ended. */
  played_at: string;
  score: number;
  said: number;
  best_streak: number;
  avg_ms: number;
  powerups: { flame: number; freeze: number; shield: number };
  /** Word ids missed in this game. */
  missed: number[];
  app_version: string;
}

import { MISSED_KEEP } from './rules';

/** All games from both lists, each once, oldest first. */
export function unionGames(a: readonly GameRecord[], b: readonly GameRecord[]): GameRecord[] {
  const byId = new Map<string, GameRecord>();
  for (const g of [...a, ...b]) if (!byId.has(g.id)) byId.set(g.id, g);
  return [...byId.values()].sort((x, y) => x.played_at.localeCompare(y.played_at));
}

/** The best score: the highest game, or the score saved before games were kept (if higher). */
export function bestScore(games: readonly GameRecord[], savedBest = 0): number {
  return games.reduce((m, g) => Math.max(m, g.score), savedBest);
}

/**
 * The missed-words list, combined: this device's first (newest first), then the other device's,
 * each word once. A word this device dropped since the last sync (because it was said right) is
 * dropped from the other list too; `base` is the list as it was after the last sync.
 */
export function mergeMissed(local: readonly number[], remote: readonly number[], base: readonly number[] = []): number[] {
  const dropped = new Set(base.filter((id) => !local.includes(id)));
  const out: number[] = [];
  for (const id of [...local, ...remote]) if (!out.includes(id) && !dropped.has(id)) out.push(id);
  return out.slice(0, MISSED_KEEP);
}

/**
 * Where the next download should start: a little before the newest game already downloaded,
 * so a game another device sent at about the same time isn't skipped (repeats are dropped by id).
 */
export function nextCursor(prev: string | null, pulled: readonly { created_at?: string }[], overlapMs = 5 * 60_000): string | null {
  const newest = pulled.reduce<string | null>((m, r) => (r.created_at && (!m || r.created_at > m) ? r.created_at : m), null);
  if (!newest) return prev;
  return new Date(Date.parse(newest) - overlapMs).toISOString();
}

/** A valid sign-in code: Supabase sends 6 to 10 digits. */
export function cleanCode(text: string): string | null {
  const digits = text.replace(/\D/g, '');
  return digits.length >= 6 && digits.length <= 10 ? digits : null;
}

/** A plausible email address (Supabase does the real check). */
export function cleanEmail(text: string): string | null {
  const e = text.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

export type LinkType = 'magiclink' | 'signup' | 'email';
/**
 * The sign-in link from Supabase's standard email, pasted into the game (copied, not tapped:
 * tapping uses it up in Safari). Only links to this game's Supabase project are accepted.
 * The link looks like https://<project>.supabase.co/auth/v1/verify?token=…&type=magiclink&redirect_to=…
 */
export function parseSignInLink(text: string, projectUrl: string): { tokenHash: string; type: LinkType } | null {
  const raw = text.trim().match(/https?:\/\/\S+/)?.[0];
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(raw.replace(/&amp;/g, '&'));
  } catch {
    return null;
  }
  if (u.origin !== new URL(projectUrl).origin || !u.pathname.endsWith('/auth/v1/verify')) return null;
  const tokenHash = u.searchParams.get('token') ?? u.searchParams.get('token_hash');
  if (!tokenHash || !/^[\w-]{10,}$/.test(tokenHash)) return null;
  const t = u.searchParams.get('type');
  return { tokenHash, type: t === 'signup' ? 'signup' : t === 'magiclink' ? 'magiclink' : 'email' };
}

/** The sign-in key the Safari page shows after the email's link is tapped: "F1000-" + a refresh token. */
export const KEY_PREFIX = 'F1000-';
export function parseSignInKey(text: string): string | null {
  const m = /F1000-([A-Za-z0-9_-]{8,})/.exec(text.trim());
  return m ? m[1] : null;
}

/** What a page opened from the email's link carries after "#": a sign-in, or why it failed. */
export type LinkLanding = { ok: true; accessToken: string; refreshToken: string } | { ok: false; code: string; message: string } | null;
export function readLanding(hash: string): LinkLanding {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const refreshToken = p.get('refresh_token');
  const accessToken = p.get('access_token');
  if (refreshToken && accessToken) return { ok: true, accessToken, refreshToken };
  if (p.get('error') || p.get('error_code')) return { ok: false, code: p.get('error_code') ?? p.get('error') ?? '', message: p.get('error_description') ?? '' };
  return null;
}
