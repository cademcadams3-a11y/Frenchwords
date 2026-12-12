/**
 * The Speed Round engine: a small state machine with an injectable clock.
 *   idle → countdown → question ⇄ reveal → finished, and any running phase ⇄ paused.
 * It holds no DOM and no storage; the UI calls update() every frame and reacts to events.
 *
 * Time only runs while a phase is running: paused time never counts. The clock (Beat the Clock)
 * and the per-card timer (Sudden Death) only run while a card is waiting for an answer, so
 * the 700ms reveal of a wrong answer is not charged on top of the penalty.
 */
import { type Rng } from '../srs';
import type { Word } from '../types';
import { Deck, makeQuestion, type Question, type SpeedDir } from './questions';
import {
  CLOCK_START_MS,
  CORRECT_FLASH_MS,
  COUNTDOWN_MS,
  LIVES,
  REVEAL_MS,
  cardLimitMs,
  clockAfterCorrect,
  clockAfterWrong,
  multiplier,
  pointsFor,
} from './scoring';

export type Mode = 'clock' | 'death';
export type Direction = SpeedDir | 'mix';
export type Phase = 'idle' | 'countdown' | 'question' | 'reveal' | 'paused' | 'finished';

export type SpeedEvent =
  | { type: 'countdown'; n: number }
  | { type: 'question'; q: Question }
  | { type: 'correct'; q: Question; points: number; multiplierUp: boolean }
  | { type: 'wrong'; q: Question; chosen: number }
  | { type: 'timeout'; q: Question }
  | { type: 'end' };

export interface Miss {
  word: Word;
  /** The option the player tapped, or null if time ran out. */
  given: string | null;
}

export interface Summary {
  mode: Mode;
  dir: Direction;
  score: number;
  correct: number;
  /** Cards answered or timed out. */
  total: number;
  /** 0–100, rounded. */
  accuracy: number;
  bestStreak: number;
  /** Average time to tap an answer, in ms (timeouts not counted); 0 if none. */
  avgAnswerMs: number;
  /** Words answered wrong this round, latest answer first-seen order, once each. */
  missed: Miss[];
}

export interface EngineOptions {
  mode: Mode;
  dir: Direction;
  /** Words the round asks about (never Known words). */
  words: readonly Word[];
  /** Words distractors may be drawn from. */
  candidates: readonly Word[];
  now: () => number;
  rng: Rng;
  onEvent?: (e: SpeedEvent) => void;
}

export class SpeedGame {
  readonly mode: Mode;
  readonly dir: Direction;
  phase: Phase = 'idle';
  score = 0;
  streak = 0;
  bestStreak = 0;
  correct = 0;
  wrong = 0;
  timeouts = 0;
  lives = LIVES;
  question: Question | null = null;
  /** After a wrong answer: the option tapped (-1 for a timeout). */
  lastChosen: number | null = null;

  private readonly opts: EngineOptions;
  private readonly deck: Deck;
  private acc = 0;
  private runStart: number | null = null;
  private pausedFrom: Phase | null = null;
  private phaseStart = 0;
  private qStart = 0;
  private clockLeft = CLOCK_START_MS;
  private cardLimit = cardLimitMs(0);
  private revealUntil = 0;
  private endAfterReveal = false;
  private lastCount = 0;
  private answerTimes: number[] = [];
  private misses = new Map<number, Miss>();

  constructor(opts: EngineOptions) {
    this.opts = opts;
    this.mode = opts.mode;
    this.dir = opts.dir;
    this.deck = new Deck(opts.words, opts.rng);
  }

  /** Active (unpaused) time since start, in ms. */
  private t(): number {
    return this.acc + (this.runStart === null ? 0 : this.opts.now() - this.runStart);
  }

  private emit(e: SpeedEvent): void {
    this.opts.onEvent?.(e);
  }

  start(): void {
    if (this.phase !== 'idle') return;
    this.runStart = this.opts.now();
    this.phase = 'countdown';
    this.phaseStart = 0;
    this.lastCount = 3;
    this.emit({ type: 'countdown', n: 3 });
  }

  pause(): void {
    if (this.phase === 'idle' || this.phase === 'paused' || this.phase === 'finished') return;
    this.acc = this.t();
    this.runStart = null;
    this.pausedFrom = this.phase;
    this.phase = 'paused';
  }

  resume(): void {
    if (this.phase !== 'paused' || !this.pausedFrom) return;
    this.runStart = this.opts.now();
    this.phase = this.pausedFrom;
    this.pausedFrom = null;
  }

  /** End the round now (the player quit). No summary event is sent. */
  quit(): void {
    this.phase = 'finished';
    this.runStart = null;
  }

  /** Time left on the clock (Beat the Clock) or on this card (Sudden Death), in ms. */
  timeLeft(): number {
    const T = this.t();
    const running = this.phase === 'question' || (this.phase === 'paused' && this.pausedFrom === 'question');
    const spent = running ? T - this.qStart : 0;
    return Math.max(0, (this.mode === 'clock' ? this.clockLeft : this.cardLimit) - spent);
  }

  /** The full time the bar is measured against: 60s for the clock, the card limit in Sudden Death. */
  timeScale(): number {
    return this.mode === 'clock' ? 60_000 : this.cardLimit;
  }

  multiplier(): number {
    return multiplier(this.streak);
  }

  /** Advance time-based transitions. Call every frame (and whenever the clock may have moved). */
  update(): void {
    const T = this.t();
    if (this.phase === 'countdown') {
      const n = 3 - Math.floor((T - this.phaseStart) / 1000);
      if (T - this.phaseStart >= COUNTDOWN_MS) this.nextQuestion(this.phaseStart + COUNTDOWN_MS);
      else if (n !== this.lastCount) {
        this.lastCount = n;
        this.emit({ type: 'countdown', n });
      }
    } else if (this.phase === 'question') {
      if (this.timeLeft() > 0) return;
      const q = this.question!;
      if (this.mode === 'clock') {
        this.clockLeft = 0;
        this.finish();
      } else {
        this.timeouts++;
        this.lastChosen = -1;
        this.loseLife(q, null);
        this.emit({ type: 'timeout', q });
        this.reveal(this.qStart + this.cardLimit, REVEAL_MS);
      }
    } else if (this.phase === 'reveal' && T >= this.revealUntil) {
      if (this.endAfterReveal) this.finish();
      else this.nextQuestion(this.revealUntil);
    }
  }

  /** The player taps option `i`. Ignored unless a card is waiting for an answer. */
  answer(i: number): void {
    this.update();
    if (this.phase !== 'question' || !this.question) return;
    const q = this.question;
    const T = this.t();
    const ms = T - this.qStart;
    if (this.mode === 'clock') this.clockLeft -= ms;
    if (i === q.correct) {
      const before = this.multiplier();
      const points = pointsFor(this.streak, ms);
      this.score += points;
      this.streak++;
      this.correct++;
      this.bestStreak = Math.max(this.bestStreak, this.streak);
      this.answerTimes.push(ms);
      if (this.mode === 'clock') this.clockLeft = clockAfterCorrect(this.clockLeft);
      this.lastChosen = null;
      this.emit({ type: 'correct', q, points, multiplierUp: this.multiplier() > before });
      this.reveal(T, CORRECT_FLASH_MS);
    } else {
      this.wrong++;
      this.answerTimes.push(ms);
      this.lastChosen = i;
      if (this.mode === 'clock') {
        this.clockLeft = clockAfterWrong(this.clockLeft);
        this.streak = 0;
        this.misses.set(q.word.id, { word: q.word, given: q.options[i].text });
        if (this.clockLeft <= 0) {
          this.clockLeft = 0;
          this.endAfterReveal = true;
        }
      } else {
        this.loseLife(q, q.options[i].text);
      }
      this.emit({ type: 'wrong', q, chosen: i });
      this.reveal(T, REVEAL_MS);
    }
  }

  private loseLife(q: Question, given: string | null): void {
    this.streak = 0;
    this.lives--;
    this.misses.set(q.word.id, { word: q.word, given });
    if (this.lives <= 0) this.endAfterReveal = true;
  }

  private reveal(from: number, ms: number): void {
    this.phase = 'reveal';
    this.revealUntil = from + ms;
  }

  private nextQuestion(at: number): void {
    const word = this.deck.next();
    const dir: SpeedDir = this.dir === 'mix' ? (this.opts.rng() < 0.5 ? 'fr' : 'en') : this.dir;
    this.question = makeQuestion(word, this.opts.candidates, dir, this.opts.rng);
    this.lastChosen = null;
    this.qStart = at;
    this.cardLimit = cardLimitMs(this.correct);
    this.phase = 'question';
    this.emit({ type: 'question', q: this.question });
  }

  private finish(): void {
    this.phase = 'finished';
    this.runStart = null;
    this.emit({ type: 'end' });
  }

  summary(): Summary {
    const total = this.correct + this.wrong + this.timeouts;
    const taps = this.answerTimes;
    return {
      mode: this.mode,
      dir: this.dir,
      score: this.score,
      correct: this.correct,
      total,
      accuracy: total ? Math.round((this.correct / total) * 100) : 0,
      bestStreak: this.bestStreak,
      avgAnswerMs: taps.length ? Math.round(taps.reduce((a, b) => a + b, 0) / taps.length) : 0,
      missed: [...this.misses.values()],
    };
  }
}
