import { describe, expect, it } from 'vitest';
import {
  CLOCK_CAP_MS,
  cardLimitMs,
  clockAfterCorrect,
  clockAfterWrong,
  multiplier,
  pointsFor,
} from '../../src/speed/scoring';

describe('scoring', () => {
  it('multiplier thresholds: ×1 for 0–2, ×2 for 3–5, ×3 for 6–9, ×4 for 10+', () => {
    expect([0, 1, 2, 3, 5, 6, 9, 10, 25].map(multiplier)).toEqual([1, 1, 1, 2, 2, 3, 3, 4, 4]);
  });

  it('100 × multiplier, plus 50 × multiplier within 2s', () => {
    expect(pointsFor(0, 2500)).toBe(100);
    expect(pointsFor(0, 1500)).toBe(150);
    expect(pointsFor(0, 2000)).toBe(150); // exactly 2s still counts
    expect(pointsFor(0, 2001)).toBe(100);
    expect(pointsFor(3, 3000)).toBe(200);
    expect(pointsFor(6, 1000)).toBe(450);
    expect(pointsFor(12, 500)).toBe(600);
  });
});

describe('Beat the Clock clock', () => {
  it('+1s per correct answer, capped at 90s', () => {
    expect(clockAfterCorrect(42_000)).toBe(43_000);
    expect(clockAfterCorrect(89_500)).toBe(CLOCK_CAP_MS);
    expect(clockAfterCorrect(90_000)).toBe(90_000);
  });

  it('−3s per wrong answer, and can reach zero or below (the round then ends)', () => {
    expect(clockAfterWrong(10_000)).toBe(7_000);
    expect(clockAfterWrong(2_000)).toBe(-1_000);
  });
});

describe('Sudden Death card limit', () => {
  it('starts at 6.0s, shrinks 0.1s per correct answer, floors at 2.5s', () => {
    expect(cardLimitMs(0)).toBe(6000);
    expect(cardLimitMs(1)).toBe(5900);
    expect(cardLimitMs(10)).toBe(5000);
    expect(cardLimitMs(35)).toBe(2500);
    expect(cardLimitMs(100)).toBe(2500);
  });
});
