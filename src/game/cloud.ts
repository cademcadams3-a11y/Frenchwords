/**
 * French 1000 Speed: the Supabase calls. This module (and the Supabase library) is loaded only
 * when a player signs in or is signed in, so a player who never signs in never contacts it.
 * Row-level security on the server limits every call to the signed-in player's own rows.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { GameRecord, LinkType } from './merge';
import { AUTH_KEY } from './sync';

const url = import.meta.env.VITE_SUPABASE_URL as string;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;

let sb: SupabaseClient | null = null;
function client(): SupabaseClient {
  return (sb ??= createClient(url, key, {
    auth: { storageKey: AUTH_KEY, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  }));
}

/** Emails a sign-in code. Makes the account the first time. */
export async function sendCode(email: string): Promise<void> {
  const { error } = await client().auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
  if (error) throw error;
}

export async function verifyCode(email: string, token: string): Promise<{ id: string; email: string }> {
  const { data, error } = await client().auth.verifyOtp({ email, token, type: 'email' });
  if (error) throw error;
  if (!data.user) throw new Error('No account came back');
  return { id: data.user.id, email: data.user.email ?? email };
}

/** Signs in with the link from the email (its token), pasted into the game. */
export async function verifyLink(tokenHash: string, type: LinkType): Promise<{ id: string; email: string }> {
  const { data, error } = await client().auth.verifyOtp({ token_hash: tokenHash, type });
  if (error) throw error;
  if (!data.user) throw new Error('No account came back');
  return { id: data.user.id, email: data.user.email ?? '' };
}

/** The signed-in player, from the saved session (refreshed when needed), or null. */
export async function currentUser(): Promise<{ id: string; email: string } | null> {
  const { data } = await client().auth.getSession();
  const u = data.session?.user;
  return u ? { id: u.id, email: u.email ?? '' } : null;
}

export async function signOut(): Promise<void> {
  // 'local' signs out this device only, and works offline.
  await client().auth.signOut({ scope: 'local' });
}

/** Sends games; ones already on the server (same id) are skipped. */
export async function pushGames(games: readonly GameRecord[]): Promise<void> {
  for (let i = 0; i < games.length; i += 200) {
    const { error } = await client()
      .from('game_results')
      .upsert(games.slice(i, i + 200), { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw error;
  }
}

export type PulledGame = GameRecord & { created_at: string };

/** Games that reached the server after `since` (all of them when null), oldest first. */
export async function pullGames(since: string | null): Promise<PulledGame[]> {
  const out: PulledGame[] = [];
  const PAGE = 1000;
  for (;;) {
    let q = client()
      .from('game_results')
      .select('id, played_at, score, said, best_streak, avg_ms, powerups, missed, app_version, created_at')
      .order('created_at', { ascending: true })
      .range(out.length, out.length + PAGE - 1);
    if (since) q = q.gt('created_at', since);
    const { data, error } = await q;
    if (error) throw error;
    out.push(...((data ?? []) as PulledGame[]));
    if (!data || data.length < PAGE) return out;
  }
}

export async function pullMissed(): Promise<number[] | null> {
  const { data, error } = await client().from('speed_state').select('missed').maybeSingle();
  if (error) throw error;
  return data ? (data.missed as number[]) : null;
}

export async function pushMissed(userId: string, missed: readonly number[]): Promise<void> {
  const { error } = await client()
    .from('speed_state')
    .upsert({ user_id: userId, missed, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) throw error;
}
