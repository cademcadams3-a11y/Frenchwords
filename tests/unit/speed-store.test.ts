import { beforeEach, describe, expect, it } from 'vitest';
import {
  SPEED_HISTORY_MAX,
  bestForMode,
  clearSpeedMiss,
  defaultSpeed,
  recordSpeedMiss,
  recordSpeedResult,
  sanitizeSpeed,
  state,
} from '../../src/store';

beforeEach(() => {
  state.p = {};
  state.sp = defaultSpeed();
});

describe('Speed Round and study progress', () => {
  it('a wrong answer adds the word to Missed once; a Mastered word drops to box 2, due now', () => {
    state.p[10] = { b: 5, d: 9e12 };
    recordSpeedMiss(10, 1000);
    recordSpeedMiss(10, 2000);
    expect(state.sp.missed).toEqual([10]);
    expect(state.p[10]).toEqual({ b: 2, d: 1000 });
  });

  it('New and Learning words keep their schedule', () => {
    state.p[11] = { b: 3, d: 5000 };
    recordSpeedMiss(11, 1000);
    recordSpeedMiss(12, 1000); // new: no progress entry
    expect(state.p[11]).toEqual({ b: 3, d: 5000 });
    expect(state.p[12]).toBeUndefined();
    expect(state.sp.missed).toEqual([11, 12]);
  });

  it('clearSpeedMiss removes a word from Missed', () => {
    state.sp.missed = [1, 2, 3];
    clearSpeedMiss(2);
    expect(state.sp.missed).toEqual([1, 3]);
  });
});

describe('results and best scores', () => {
  it('keeps the best per mode + direction, and reports a new best', () => {
    expect(recordSpeedResult({ mode: 'clock', dir: 'fr', score: 1000, correct: 8, total: 9 }, 1)).toBe(true);
    expect(recordSpeedResult({ mode: 'clock', dir: 'fr', score: 800, correct: 6, total: 9 }, 2)).toBe(false);
    expect(recordSpeedResult({ mode: 'clock', dir: 'en', score: 900, correct: 7, total: 9 }, 3)).toBe(true);
    expect(recordSpeedResult({ mode: 'death', dir: 'fr', score: 0, correct: 0, total: 3 }, 4)).toBe(false); // 0 is never a best
    expect(state.sp.best).toEqual({ 'clock:fr': { score: 1000, date: 1 }, 'clock:en': { score: 900, date: 3 } });
    expect(bestForMode('clock')).toBe(1000);
    expect(bestForMode('death')).toBeNull();
  });

  it('keeps only the last 50 rounds', () => {
    for (let i = 0; i < 60; i++) recordSpeedResult({ mode: 'death', dir: 'mix', score: i, correct: 0, total: 1 }, i);
    expect(state.sp.history).toHaveLength(SPEED_HISTORY_MAX);
    expect(state.sp.history[0].score).toBe(10);
  });
});

describe('sanitizeSpeed', () => {
  it('keeps good data and drops bad entries', () => {
    const sp = sanitizeSpeed({
      best: { 'clock:fr': { score: 10, date: 1 }, 'nope:fr': { score: 1, date: 1 }, 'death:en': { score: 1.5, date: 1 } },
      missed: [1, 1, 2, 999999, 'x'],
      history: [{ date: 1, mode: 'clock', dir: 'fr', score: 5, correct: 2, total: 1 }, { date: 1, mode: 'death', dir: 'en', score: 5, correct: 1, total: 2 }],
      prefs: { sound: false, haptics: 'yes', mode: 'death', dir: 'zz', pool: 'missed' },
    });
    expect(sp.best).toEqual({ 'clock:fr': { score: 10, date: 1 } });
    expect(sp.missed).toEqual([1, 2]);
    expect(sp.history).toEqual([{ date: 1, mode: 'death', dir: 'en', score: 5, correct: 1, total: 2 }]);
    expect(sp.prefs).toEqual({ sound: false, haptics: true, mode: 'death', dir: 'fr', pool: 'missed' });
  });

  it('defaults: sound and vibration on, Beat the Clock, French → English, Learning + Mastered', () => {
    expect(sanitizeSpeed(undefined)).toEqual(defaultSpeed());
    expect(defaultSpeed().prefs).toEqual({ sound: true, haptics: true, mode: 'clock', dir: 'fr', pool: 'learning' });
  });
});
