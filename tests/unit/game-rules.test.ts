import { describe, expect, it } from 'vitest';
import {
  BASE_POINTS,
  CLOCK_CAP_MS,
  CLOCK_MS,
  FAST_BONUS,
  FREEZE_MS,
  buildDeck,
  correct,
  miss,
  multiplier,
  newGame,
  nextMissed,
  nextPowerUp,
  tick,
} from '../../src/game/rules';

const SLOW = 3000;
const FAST = 1000;

describe('game rules', () => {
  it('scores 100 a word, +50 when fast, with the streak multiplier', () => {
    const g = newGame();
    expect(correct(g, SLOW).points).toBe(BASE_POINTS);
    expect(correct(g, FAST).points).toBe(BASE_POINTS + FAST_BONUS);
    // Third in a row: ×2.
    expect(correct(g, SLOW).points).toBe(BASE_POINTS * 2);
    expect(multiplier(2)).toBe(1);
    expect(multiplier(3)).toBe(2);
    expect(multiplier(7)).toBe(2);
    expect(multiplier(8)).toBe(3);
  });

  it('adds a second per right answer, up to the cap', () => {
    const g = newGame();
    correct(g, SLOW);
    expect(g.clockMs).toBe(CLOCK_MS + 1000);
    g.clockMs = CLOCK_CAP_MS;
    correct(g, SLOW);
    expect(g.clockMs).toBe(CLOCK_CAP_MS);
  });

  it('runs the clock down and ends at zero', () => {
    const g = newGame();
    expect(tick(g, 10_000)).toBe(false);
    expect(g.clockMs).toBe(50_000);
    expect(tick(g, 60_000)).toBe(true);
    expect(g.clockMs).toBe(0);
  });

  it('Streak Flame at 5 in a row doubles the next 5 words', () => {
    const g = newGame();
    for (let i = 0; i < 4; i++) correct(g, SLOW);
    const fifth = correct(g, SLOW);
    expect(fifth.events).toContain('flame');
    expect(fifth.points).toBe(BASE_POINTS * 2); // doubling starts on the next word
    expect(g.flameLeft).toBe(5);
    expect(correct(g, SLOW).points).toBe(BASE_POINTS * 2 * 2);
    expect(g.flameLeft).toBe(4);
    expect(g.earned.flame).toBe(1);
  });

  it('Time Freeze at 10 in a row stops the clock for 5 s', () => {
    const g = newGame();
    let ev: string[] = [];
    for (let i = 0; i < 10; i++) ev = correct(g, SLOW).events;
    expect(ev).toContain('freeze');
    expect(ev).not.toContain('flame');
    const clock = g.clockMs;
    tick(g, FREEZE_MS - 1000);
    expect(g.clockMs).toBe(clock);
    tick(g, 3000); // 1 s of freeze left, then 2 s of clock
    expect(g.freezeMs).toBe(0);
    expect(g.clockMs).toBe(clock - 2000);
  });

  it('Shield after 3 fast answers in a row saves the streak once', () => {
    const g = newGame();
    correct(g, FAST);
    correct(g, FAST);
    expect(correct(g, FAST).events).toContain('shield');
    expect(g.shield).toBe(true);
    expect(miss(g, 1)).toContain('shieldUsed');
    expect(g.streak).toBe(3);
    expect(g.shield).toBe(false);
    miss(g, 1);
    expect(g.streak).toBe(0);
  });

  it('a slow answer resets the run towards a Shield', () => {
    const g = newGame();
    correct(g, FAST);
    correct(g, FAST);
    correct(g, SLOW);
    expect(correct(g, FAST).events).not.toContain('shield');
    expect(g.shield).toBe(false);
  });

  it('a miss breaks the streak and ends Streak Flame', () => {
    const g = newGame();
    for (let i = 0; i < 5; i++) correct(g, SLOW);
    expect(g.flameLeft).toBe(5);
    miss(g, 7);
    expect(g.streak).toBe(0);
    expect(g.flameLeft).toBe(0);
    expect(g.missed).toEqual([7]);
  });

  it('after 3 misses the answer is shown; saying it moves on for no points', () => {
    const g = newGame();
    miss(g, 7);
    miss(g, 7);
    expect(miss(g, 7)).toContain('revealed');
    expect(g.revealed).toBe(true);
    expect(miss(g, 7)).toEqual([]); // no more misses counted on a shown answer
    const r = correct(g, FAST);
    expect(r.points).toBe(0);
    expect(g.revealed).toBe(false);
    expect(g.tries).toBe(0);
    expect(g.said).toBe(0);
    expect(g.streak).toBe(0);
    expect(g.missed).toEqual([7]);
  });

  it('a Shield still lets the third miss show the answer', () => {
    const g = newGame();
    g.shield = true;
    g.streak = 4;
    miss(g, 1);
    expect(g.streak).toBe(4);
    miss(g, 1);
    expect(miss(g, 1)).toContain('revealed');
    expect(g.streak).toBe(0);
  });

  it('says how far the next power-up is', () => {
    expect(nextPowerUp(0)).toEqual({ left: 5, kind: 'flame' });
    expect(nextPowerUp(3)).toEqual({ left: 2, kind: 'flame' });
    expect(nextPowerUp(5)).toEqual({ left: 5, kind: 'freeze' });
    expect(nextPowerUp(9)).toEqual({ left: 1, kind: 'freeze' });
    expect(nextPowerUp(10)).toEqual({ left: 5, kind: 'flame' });
  });

  it('deals every word once, with last game’s misses early', () => {
    const ids = Array.from({ length: 1000 }, (_, i) => i + 1);
    const deck = buildDeck(ids, [500, 600, 9999]);
    expect(deck).toHaveLength(1000);
    expect(new Set(deck).size).toBe(1000);
    expect(deck.slice(0, 10)).toEqual(expect.arrayContaining([500, 600]));
  });

  it('keeps missed words until they are said first time', () => {
    const g = newGame();
    miss(g, 3);
    expect(nextMissed([1, 2, 3], g, new Set([2]))).toEqual([3, 1]);
  });
});
