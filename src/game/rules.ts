/**
 * French 1000 Speed: the voice-only game's rules. Pure (no DOM, no clock of its own), so it is
 * unit-tested; main.ts drives it with real time and real answers.
 *
 * - 60 s on the clock; each right answer adds 1 s (up to 90 s).
 * - 100 points a word, +50 if you start speaking within 2 s. Streak multiplier ×2 from 3 in a
 *   row, ×3 from 8.
 * - 3 tries a word. After the 3rd miss the answer is shown; say it to move on, for no points.
 * - Power-ups: Streak Flame (5 in a row: double points for the next 5 words), Time Freeze
 *   (10 in a row: the clock stops for 5 s), Shield (3 fast answers in a row: your next miss
 *   doesn't break your streak).
 */
import { shuffle, type Rng } from '../srs';

export const CLOCK_MS = 60_000;
export const CLOCK_CAP_MS = 90_000;
export const CLOCK_BONUS_MS = 1_000;
export const BASE_POINTS = 100;
export const FAST_BONUS = 50;
export const FAST_MS = 2_000;
export const TRIES = 3;
export const FLAME_EVERY = 5;
export const FLAME_WORDS = 5;
export const FREEZE_EVERY = 10;
export const FREEZE_MS = 5_000;
export const SHIELD_FAST = 3;
/** Words you missed last time come back within the first few words of the next game. */
export const MISSED_EARLY = 5;
export const MISSED_KEEP = 30;

export type PowerUp = 'flame' | 'freeze' | 'shield';
export type GameEvent = PowerUp | 'shieldUsed' | 'multiplier' | 'revealed';

export interface Game {
  score: number;
  streak: number;
  bestStreak: number;
  /** Fast answers in a row, towards a Shield. */
  fastRun: number;
  clockMs: number;
  /** Time Freeze left; the clock doesn't run while this is above 0. */
  freezeMs: number;
  /** Words left on Streak Flame. */
  flameLeft: number;
  shield: boolean;
  /** Misses on the current word. */
  tries: number;
  /** The current word's answer is shown (3 misses): saying it moves on, for no points. */
  revealed: boolean;
  /** Words said right (revealed ones not included). */
  said: number;
  answerMs: number[];
  /** Word ids missed at least once this game, in order. */
  missed: number[];
  earned: Record<PowerUp, number>;
}

export function newGame(): Game {
  return {
    score: 0,
    streak: 0,
    bestStreak: 0,
    fastRun: 0,
    clockMs: CLOCK_MS,
    freezeMs: 0,
    flameLeft: 0,
    shield: false,
    tries: 0,
    revealed: false,
    said: 0,
    answerMs: [],
    missed: [],
    earned: { flame: 0, freeze: 0, shield: 0 },
  };
}

export function multiplier(streak: number): number {
  return streak >= 8 ? 3 : streak >= 3 ? 2 : 1;
}

/** Let time pass. Returns true when time is up. */
export function tick(g: Game, dtMs: number): boolean {
  if (g.freezeMs > 0) {
    const used = Math.min(g.freezeMs, dtMs);
    g.freezeMs -= used;
    dtMs -= used;
  }
  g.clockMs = Math.max(0, g.clockMs - dtMs);
  return g.clockMs === 0;
}

export interface Outcome {
  points: number;
  fast: boolean;
  events: GameEvent[];
}

/** The word was said right; answerMs = from the word appearing to starting to speak. */
export function correct(g: Game, answerMs: number): Outcome {
  if (g.revealed) {
    g.revealed = false;
    g.tries = 0;
    return { points: 0, fast: false, events: [] };
  }
  const events: GameEvent[] = [];
  const before = multiplier(g.streak);
  g.streak++;
  g.bestStreak = Math.max(g.bestStreak, g.streak);
  const fast = answerMs < FAST_MS;
  g.fastRun = fast ? g.fastRun + 1 : 0;
  const flame = g.flameLeft > 0;
  const points = (BASE_POINTS + (fast ? FAST_BONUS : 0)) * multiplier(g.streak) * (flame ? 2 : 1);
  if (flame) g.flameLeft--;
  g.score += points;
  g.said++;
  g.answerMs.push(answerMs);
  g.clockMs = Math.min(CLOCK_CAP_MS, g.clockMs + CLOCK_BONUS_MS);
  g.tries = 0;
  if (multiplier(g.streak) > before) events.push('multiplier');
  if (g.streak % FREEZE_EVERY === 0) {
    g.freezeMs = FREEZE_MS;
    g.earned.freeze++;
    events.push('freeze');
  } else if (g.streak % FLAME_EVERY === 0) {
    g.flameLeft = FLAME_WORDS;
    g.earned.flame++;
    events.push('flame');
  }
  if (g.fastRun >= SHIELD_FAST && !g.shield) {
    g.shield = true;
    g.fastRun = 0;
    g.earned.shield++;
    events.push('shield');
  }
  return { points, fast, events };
}

/** The word was said wrong (or something else was heard). */
export function miss(g: Game, wordId: number): GameEvent[] {
  if (g.revealed) return [];
  const events: GameEvent[] = [];
  g.tries++;
  if (!g.missed.includes(wordId)) g.missed.push(wordId);
  if (g.shield) {
    g.shield = false;
    events.push('shieldUsed');
  } else breakStreak(g);
  if (g.tries >= TRIES) {
    g.revealed = true;
    breakStreak(g);
    events.push('revealed');
  }
  return events;
}

function breakStreak(g: Game): void {
  g.streak = 0;
  g.fastRun = 0;
  g.flameLeft = 0;
}

/** How many more in a row for the next streak power-up, and which one it is. */
export function nextPowerUp(streak: number): { left: number; kind: 'flame' | 'freeze' } {
  const next = (Math.floor(streak / FLAME_EVERY) + 1) * FLAME_EVERY;
  return { left: next - streak, kind: next % FREEZE_EVERY === 0 ? 'freeze' : 'flame' };
}

export function averageMs(g: Game): number {
  return g.answerMs.length ? g.answerMs.reduce((a, b) => a + b, 0) / g.answerMs.length : 0;
}

/**
 * The game's word order: every word, shuffled, with up to MISSED_EARLY words missed last time
 * placed among the first ten.
 */
export function buildDeck(ids: readonly number[], lastMissed: readonly number[], rng: Rng = Math.random): number[] {
  const known = new Set(ids);
  const early = shuffle(lastMissed.filter((id) => known.has(id)), rng).slice(0, MISSED_EARLY);
  const earlySet = new Set(early);
  const rest = shuffle(ids.filter((id) => !earlySet.has(id)), rng);
  // Every other slot from the second word: 1, 3, 5, 7, 9.
  early.forEach((id, i) => rest.splice(1 + i * 2, 0, id));
  return rest;
}

/** The missed-words list to keep for next time: this game's misses first, then older ones. */
export function nextMissed(prev: readonly number[], g: Game, saidFirstTry: ReadonlySet<number>): number[] {
  const out: number[] = [];
  for (const id of [...g.missed, ...prev]) if (!out.includes(id) && !saidFirstTry.has(id)) out.push(id);
  return out.slice(0, MISSED_KEEP);
}
