/**
 * Speed Round questions: pure functions, no DOM. Pass a seeded RNG for deterministic tests.
 */
import { shuffle, type Rng } from '../srs';
import type { Gender, ProgressMap, Word } from '../types';

export type SpeedDir = 'fr' | 'en';
export type PoolChoice = 'learning' | 'all' | 'missed';

/** Below this many words, "Learning + Mastered" falls back to "Everything not Known". (Missed words never does, unless empty.) */
export const MIN_POOL = 20;
export const OPTION_COUNT = 4;

export interface Option {
  text: string;
  wordId: number;
  /** Set when the option is French text, for gender colouring. */
  gender: Gender;
}

export interface Question {
  word: Word;
  dir: SpeedDir;
  prompt: string;
  /** Gender colouring for the prompt (only when the prompt is French). */
  promptGender: Gender;
  options: Option[];
  /** Index of the correct option. */
  correct: number;
}

/** English glosses of a word: split on " / ", lowercased, without "(…)" notes. */
export function glosses(en: string): string[] {
  return en
    .split(' / ')
    .map((g) => g.replace(/\s*\([^)]*\)/g, '').trim().toLowerCase())
    .filter(Boolean);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** True if `a` contains `b` as whole words ("to leave early" contains "to leave"). */
function containsWords(a: string, b: string): boolean {
  return new RegExp(`(^|[^\\p{L}'])${escapeRe(b)}($|[^\\p{L}'])`, 'u').test(a);
}

/**
 * Two words share a translation if any of their glosses are equal or one contains the other.
 * Then the prompt would have two right answers, so such a word can't be a distractor.
 * `strict=false` only checks for equal glosses (used when a tiny pool leaves no other choice).
 */
export function sharesGloss(a: Word, b: Word, strict = true): boolean {
  const ga = glosses(a.en);
  const gb = glosses(b.en);
  return ga.some((x) => gb.some((y) => x === y || (strict && (containsWords(x, y) || containsWords(y, x)))));
}

/**
 * The "form" of a word, used to pick distractors that can't be ruled out by their shape.
 * English → French: the article type (le / la / l' / les / verb / adjective).
 * French → English: the part of speech or gender (verb / adjective / m / f).
 */
export function formOf(w: Word, dir: SpeedDir): string {
  const verb = w.en.startsWith('to ');
  if (dir === 'en') {
    if (/^le /.test(w.fr)) return 'le';
    if (/^la /.test(w.fr)) return 'la';
    if (/^l'/.test(w.fr)) return "l'";
    if (/^les /.test(w.fr)) return 'les';
    if (verb) return 'verb';
    if (w.topicId === 'adjectives') return 'adj';
    return 'other';
  }
  if (verb) return 'verb';
  if (w.topicId === 'adjectives') return 'adj';
  if (w.gender) return w.gender;
  return 'other';
}

function optionText(w: Word, dir: SpeedDir): string {
  return dir === 'fr' ? w.en : w.fr;
}

/**
 * Pick 3 distractors for `word` from `candidates`: same topic and same form first, then same topic,
 * then same form anywhere, then anything. Never one that shares a translation with the answer
 * (or with another distractor), and never duplicate option text.
 */
export function pickDistractors(word: Word, candidates: readonly Word[], dir: SpeedDir, rng: Rng): Word[] {
  const form = formOf(word, dir);
  const tiers: Word[][] = [[], [], [], []];
  for (const c of candidates) {
    if (c.id === word.id) continue;
    const sameTopic = c.topicId === word.topicId;
    const sameForm = formOf(c, dir) === form;
    tiers[sameTopic && sameForm ? 0 : sameTopic ? 1 : sameForm ? 2 : 3].push(c);
  }
  const ordered = tiers.flatMap((t) => shuffle(t, rng));
  for (const strict of [true, false]) {
    const picked: Word[] = [];
    const texts = new Set([optionText(word, dir).toLowerCase()]);
    for (const c of ordered) {
      if (picked.length === OPTION_COUNT - 1) break;
      const text = optionText(c, dir).toLowerCase();
      if (texts.has(text)) continue;
      if ([word, ...picked].some((o) => sharesGloss(o, c, strict))) continue;
      picked.push(c);
      texts.add(text);
    }
    if (picked.length === OPTION_COUNT - 1) return picked;
  }
  throw new Error(`Not enough distractors for "${word.fr}"`);
}

/** One question: the prompt in the chosen direction and 4 shuffled options, one correct. */
export function makeQuestion(word: Word, candidates: readonly Word[], dir: SpeedDir, rng: Rng): Question {
  const words = shuffle([word, ...pickDistractors(word, candidates, dir, rng)], rng);
  return {
    word,
    dir,
    prompt: dir === 'fr' ? word.fr : word.en,
    promptGender: dir === 'fr' ? word.gender : null,
    options: words.map((w) => ({ text: optionText(w, dir), wordId: w.id, gender: dir === 'en' ? w.gender : null })),
    correct: words.indexOf(word),
  };
}

/**
 * Words in a shuffled order, none repeated until all have been used, then reshuffled
 * (without starting the new round on the word that just came up).
 */
export class Deck {
  private order: Word[] = [];
  private last: Word | null = null;
  constructor(
    private readonly words: readonly Word[],
    private readonly rng: Rng,
  ) {
    if (!words.length) throw new Error('Empty deck');
  }
  next(): Word {
    if (!this.order.length) {
      this.order = shuffle(this.words.slice(), this.rng);
      if (this.order.length > 1 && this.order[0] === this.last) this.order.push(this.order.shift()!);
    }
    this.last = this.order.shift()!;
    return this.last;
  }
}

export interface PoolInput {
  words: readonly Word[];
  pool: PoolChoice;
  cats: readonly string[];
  known: ReadonlySet<number>;
  progress: ProgressMap;
  missed: readonly number[];
}

export interface PoolResult {
  words: Word[];
  /** The pool actually used. */
  pool: PoolChoice;
  /**
   * True if "Everything not Known" was used instead: Learning + Mastered had fewer than MIN_POOL
   * words, or there are no missed words (in these topics) yet.
   */
  fellBack: boolean;
}

/** The words a round can ask about. Known words are always left out. */
export function speedPool({ words, pool, cats, known, progress, missed }: PoolInput): PoolResult {
  const inTopics = words.filter((w) => cats.includes(w.topicId) && !known.has(w.id));
  const missedSet = new Set(missed);
  const chosen =
    pool === 'all'
      ? inTopics
      : pool === 'missed'
        ? inTopics.filter((w) => missedSet.has(w.id))
        : inTopics.filter((w) => (progress[w.id]?.b ?? 0) > 0);
  // Missed words play on their own however few there are (the owner's call): drilling them is the point.
  // Only an empty Missed pool falls back.
  const enough = pool === 'missed' ? chosen.length > 0 : chosen.length >= MIN_POOL;
  if (pool === 'all' || enough) return { words: chosen, pool, fellBack: false };
  return { words: inTopics, pool: 'all', fellBack: true };
}
