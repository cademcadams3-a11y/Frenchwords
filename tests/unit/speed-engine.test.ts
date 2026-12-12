import { describe, expect, it } from 'vitest';
import words from '../../src/data/words.json';
import { SpeedGame, type Mode, type SpeedEvent } from '../../src/speed/engine';
import type { Word } from '../../src/types';

const W = words as Word[];

function seeded(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function setup(mode: Mode, pool = W.slice(0, 40)) {
  let now = 1000;
  const events: SpeedEvent[] = [];
  const g = new SpeedGame({ mode, dir: 'fr', words: pool, candidates: W, now: () => now, rng: seeded(1), onEvent: (e) => events.push(e) });
  const advance = (ms: number) => {
    // move in small steps, as frames would
    for (let left = ms; left > 0; left -= Math.min(16, left)) {
      now += Math.min(16, left);
      g.update();
    }
  };
  const right = () => g.answer(g.question!.correct);
  const wrong = () => g.answer((g.question!.correct + 1) % 4);
  /** Wait out the reveal so the next card is up. */
  const nextCard = () => {
    while (g.phase === 'reveal') advance(1); // 1ms steps, so the next card appears exactly on time
  };
  g.start();
  return { g, events, advance, right, wrong, nextCard, setNow: (n: number) => (now = n) };
}

describe('engine: countdown and phases', () => {
  it('counts 3-2-1, then shows the first card', () => {
    const { g, events, advance } = setup('clock');
    expect(g.phase).toBe('countdown');
    advance(2990);
    expect(g.phase).toBe('countdown');
    advance(20);
    expect(g.phase).toBe('question');
    expect(events.filter((e) => e.type === 'countdown').map((e) => (e as { n: number }).n)).toEqual([3, 2, 1]);
    expect(events.at(-1)?.type).toBe('question');
  });

  it('ignores answers outside a question', () => {
    const { g } = setup('clock');
    g.answer(0);
    expect(g.correct + g.wrong).toBe(0);
  });
});

describe('Beat the Clock', () => {
  it('starts at 60s and runs down only while a card is up', () => {
    const { g, advance } = setup('clock');
    advance(3000);
    expect(g.timeLeft()).toBe(60_000);
    advance(5000);
    expect(g.timeLeft()).toBe(55_000);
  });

  it('correct: +1s and points; wrong: −3s, streak resets, no points', () => {
    const { g, advance, right, wrong, nextCard } = setup('clock');
    advance(3000);
    advance(1000);
    right(); // answered in 1s: 100 + 50 speed bonus
    expect(g.score).toBe(150);
    expect(g.timeLeft()).toBe(60_000); // 59s + 1s
    nextCard();
    advance(2500);
    right(); // 2.5s: no speed bonus
    expect(g.score).toBe(250);
    nextCard();
    const before = g.timeLeft();
    wrong();
    expect(g.score).toBe(250);
    expect(g.streak).toBe(0);
    expect(g.timeLeft()).toBe(before - 3000);
    // the 700ms reveal doesn't run the clock
    advance(700);
    expect(g.phase).toBe('question');
    expect(g.timeLeft()).toBe(before - 3000);
  });

  it('the streak multiplier applies from the 4th correct answer in a row', () => {
    const { g, advance, right, nextCard } = setup('clock');
    advance(3000);
    const gains: number[] = [];
    for (let i = 0; i < 11; i++) {
      advance(2500); // no speed bonus
      const s = g.score;
      right();
      gains.push(g.score - s);
      nextCard();
    }
    expect(gains).toEqual([100, 100, 100, 200, 200, 200, 300, 300, 300, 300, 400]);
    expect(g.multiplier()).toBe(4);
  });

  it('caps the clock at 90s', () => {
    const { g, advance, right, nextCard } = setup('clock');
    advance(3000);
    for (let i = 0; i < 40; i++) {
      right(); // instant answers: +1s each
      nextCard();
    }
    expect(g.timeLeft()).toBeLessThanOrEqual(90_000);
    expect(g.timeLeft()).toBeGreaterThan(89_000);
  });

  it('ends when the clock hits 0, or after the reveal when a penalty takes it to 0', () => {
    const a = setup('clock');
    a.advance(3000 + 60_000);
    expect(a.g.phase).toBe('finished');
    expect(a.events.at(-1)?.type).toBe('end');

    const b = setup('clock');
    b.advance(3000 + 58_000); // 2s left
    b.wrong(); // −3s → 0
    expect(b.g.phase).toBe('reveal');
    b.advance(700);
    expect(b.g.phase).toBe('finished');
  });
});

describe('Sudden Death', () => {
  it('each card starts at 6.0s and the limit shrinks 0.1s per correct answer, to 2.5s', () => {
    const { g, advance, right, nextCard } = setup('death');
    advance(3000);
    expect(g.timeLeft()).toBe(6000);
    right();
    nextCard();
    expect(g.timeLeft()).toBe(5900);
    for (let i = 0; i < 40; i++) {
      right();
      nextCard();
    }
    expect(g.timeLeft()).toBe(2500);
  });

  it('a timeout or a wrong answer costs a life; 3 lives end the game', () => {
    const { g, events, advance, wrong, nextCard } = setup('death');
    advance(3000);
    wrong();
    expect(g.lives).toBe(2);
    nextCard();
    advance(6000); // time runs out
    expect(events.some((e) => e.type === 'timeout')).toBe(true);
    expect(g.lives).toBe(1);
    nextCard();
    wrong();
    expect(g.lives).toBe(0);
    expect(g.phase).toBe('reveal');
    advance(700);
    expect(g.phase).toBe('finished');
    const s = g.summary();
    expect(s.total).toBe(3);
    expect(s.correct).toBe(0);
    expect(s.missed.map((m) => m.given === null)).toEqual([false, true, false]);
  });
});

describe('pause', () => {
  it('paused time never reduces the clock, during a card or the countdown', () => {
    const { g, advance } = setup('clock');
    advance(1000);
    g.pause();
    advance(10_000);
    expect(g.phase).toBe('paused');
    g.resume();
    expect(g.phase).toBe('countdown');
    advance(2000);
    expect(g.phase).toBe('question');
    advance(5000);
    expect(g.timeLeft()).toBe(55_000);
    g.pause();
    advance(30_000);
    expect(g.timeLeft()).toBe(55_000);
    g.resume();
    advance(1000);
    expect(g.timeLeft()).toBe(54_000);
  });

  it('answers are ignored while paused, and the speed bonus ignores paused time', () => {
    const { g, advance, right } = setup('death');
    advance(3000);
    advance(1500);
    g.pause();
    right();
    expect(g.correct).toBe(0);
    advance(20_000);
    g.resume();
    right();
    expect(g.score).toBe(150); // answered after 1.5s of play: speed bonus applies
    expect(g.lives).toBe(3);
  });
});

describe('summary', () => {
  it('reports accuracy, best streak, average time and missed words with the answer given', () => {
    const { g, advance, right, wrong, nextCard } = setup('clock');
    advance(3000);
    for (const ok of [true, true, false, true]) {
      advance(1000);
      const q = g.question!;
      if (ok) right();
      else wrong();
      if (!ok) expect(g.summary().missed.at(-1)).toEqual({ word: q.word, given: q.options[(q.correct + 1) % 4].text });
      nextCard();
    }
    const s = g.summary();
    expect(s).toMatchObject({ correct: 3, total: 4, accuracy: 75, bestStreak: 2, avgAnswerMs: 1000 });
    expect(s.missed).toHaveLength(1);
  });
});
