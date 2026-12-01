/**
 * Scheduling logic, ported exactly from reference-design.html.
 * Pure functions only: no DOM, no storage, no Date.now(). Callers pass `now` and `rng`.
 */
import type { Progress, ProgressMap, Rating, Word, Order } from './types';

export const DAY = 864e5;
export const HOUR = 36e5;
/** Days until the next review, indexed by box. Box 1 = learning, re-see next session. */
export const INTERVALS = [0, 0, 1, 3, 7, 16, 35] as const;
export const MAX_BOX = INTERVALS.length - 1;
export const MASTER_BOX = 4;
/** "Again" puts the card back this many positions later in the same session. */
export const AGAIN_OFFSET = 3;
/**
 * A card rated "Again" comes back at most this many times in one session, so a session
 * always finishes. After that it counts as done; it is still due now, so it leads the next session.
 */
export const MAX_REQUEUES = 3;

export const NEW_PROGRESS: Readonly<Progress> = Object.freeze({ b: 0, d: 0 });

export type Rng = () => number;

export function progressOf(map: ProgressMap, id: number): Progress {
  return map[id] ?? NEW_PROGRESS;
}

export function isMastered(p: Progress): boolean {
  return p.b >= MASTER_BOX;
}

export function isDue(p: Progress, now: number): boolean {
  return p.b > 0 && p.d <= now;
}

export type Status = 'new' | 'learning' | 'mastered' | 'known';

/** Known overrides everything else: a known word is neither new, learning nor mastered. */
export function statusOf(p: Progress, known = false): Status {
  if (known) return 'known';
  if (p.b === 0) return 'new';
  return isMastered(p) ? 'mastered' : 'learning';
}

const NONE: ReadonlySet<number> = new Set();

/** Label shown top-right on the card front. */
export function levelLabel(p: Progress): string {
  if (p.b === 0) return 'new';
  return isMastered(p) ? '★ mastered' : 'level ' + p.b;
}

/** Apply a rating and return the new progress (input is not mutated). */
export function rate(p: Progress, r: Rating, now: number): Progress {
  if (r === 1) return { b: 1, d: now }; // Again: back to learning, due now
  let b: number;
  if (r === 2) {
    b = Math.max(1, p.b); // Hard: stay at level (min 1)…
    if (b === 1) b = 2; //   …but a box-1 card moves up to 2
  } else {
    b = Math.min(MAX_BOX, p.b === 0 ? 3 : p.b + 1); // Easy: up one; new cards jump to 3
  }
  return { b, d: now + INTERVALS[b] * DAY - HOUR }; // minus 1h so "tomorrow" means tomorrow
}

/** Fisher–Yates, in place. Returns the same array. */
export function shuffle<T>(a: T[], rng: Rng = Math.random): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export interface SessionOptions {
  size: number;
  order: Order;
  /** Words marked Known. They are excluded in every mode. */
  known?: ReadonlySet<number>;
  /** Smart review only: the most new words to add (the daily limit left). Default: no limit. */
  newLimit?: number;
}

/**
 * Pick the cards for a session, before the final shuffle.
 * Known words are removed first, whatever the mode.
 * Smart: due cards (lowest box first), then new cards in words.json order (at most
 * `newLimit` of them), then the least-known remaining learned cards as filler.
 * Shuffle: a random sample of the pool.
 */
export function selectSession(
  allWords: readonly Word[],
  progress: ProgressMap,
  { size, order, known = NONE, newLimit = Infinity }: SessionOptions,
  now: number,
  rng: Rng = Math.random,
): Word[] {
  const pool = known.size ? allWords.filter((w) => !known.has(w.id)) : allWords;
  if (order === 'shuffle') return shuffle(pool.slice(), rng).slice(0, size);
  const pr = (w: Word) => progressOf(progress, w.id);
  const due = shuffle(pool.filter((w) => isDue(pr(w), now)), rng).sort((a, b) => pr(a).b - pr(b).b);
  const fresh = pool.filter((w) => pr(w).b === 0); // keep list order: useful words first
  let s = due.slice(0, size);
  if (s.length < size) s = s.concat(fresh.slice(0, Math.min(size - s.length, Math.max(0, newLimit))));
  if (s.length < size) {
    // nothing else due and no new words left (or allowed): practise the least-known learned cards
    const chosen = new Set(s);
    const rest = pool
      .filter((w) => !chosen.has(w) && pr(w).b > 0)
      .sort((a, b) => pr(a).b - pr(b).b || pr(a).d - pr(b).d);
    s = s.concat(rest.slice(0, size - s.length));
  }
  return s;
}

/** The full session: selection, then shuffled (smart mode), exactly as the reference does it. */
export function buildSession(
  pool: readonly Word[],
  progress: ProgressMap,
  opts: SessionOptions,
  now: number,
  rng: Rng = Math.random,
): Word[] {
  const s = selectSession(pool, progress, opts, now, rng);
  return opts.order === 'shuffle' ? s : shuffle(s, rng);
}

/** Put a card rated "Again" back into the queue a few positions later. Mutates `queue`. */
export function requeueAgain<T>(queue: T[], card: T): void {
  queue.splice(Math.min(AGAIN_OFFSET, queue.length), 0, card);
}

/** Whether a card that has already come back `timesRequeued` times this session may come back again. */
export function canRequeue(timesRequeued: number): boolean {
  return timesRequeued < MAX_REQUEUES;
}

export interface Counts {
  newCount: number;
  learning: number;
  mastered: number;
  known: number;
  /** Cards due for review, not counting Known words. */
  due: number;
}

/** The four counts add up to words.length. */
export function countProgress(
  words: readonly Word[],
  progress: ProgressMap,
  now: number,
  known: ReadonlySet<number> = NONE,
): Counts {
  const c: Counts = { newCount: 0, learning: 0, mastered: 0, known: 0, due: 0 };
  for (const w of words) {
    const p = progressOf(progress, w.id);
    const s = statusOf(p, known.has(w.id));
    if (s === 'new') c.newCount++;
    else if (s === 'mastered') c.mastered++;
    else if (s === 'known') c.known++;
    else c.learning++;
    if (s !== 'known' && isDue(p, now)) c.due++;
  }
  return c;
}
