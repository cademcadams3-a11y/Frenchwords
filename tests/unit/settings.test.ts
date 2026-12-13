import { beforeEach, describe, expect, it } from 'vitest';
import {
  countNewWord,
  defaultSettings,
  localDay,
  newLeftToday,
  newToday,
  sanitizeDaily,
  sanitizeSettings,
  state,
} from '../../src/store';

describe('settings', () => {
  it('defaults: auto-play off, 20 new words a day, follow the system theme', () => {
    expect(defaultSettings()).toEqual({ autoplay: false, newLimit: '20', theme: 'system', voice: true }); // voice answers on (owner's choice)
  });

  it('keeps valid values and drops anything odd', () => {
    expect(sanitizeSettings({ autoplay: true, newLimit: 'none', theme: 'dark', voice: true })).toEqual({ autoplay: true, newLimit: 'none', theme: 'dark', voice: true });
    expect(sanitizeSettings({ autoplay: true, newLimit: 'none', theme: 'dark' }).voice).toBe(true); // older saves: on
    expect(sanitizeSettings({ voice: false }).voice).toBe(false); // turned off stays off
    expect(sanitizeSettings({ autoplay: 'yes', newLimit: '15', theme: 'blue' })).toEqual(defaultSettings());
    expect(sanitizeSettings(null)).toEqual(defaultSettings());
  });

  it('sanitizeDaily rejects malformed counters', () => {
    expect(sanitizeDaily({ day: '2026-12-01', count: 3 })).toEqual({ day: '2026-12-01', count: 3 });
    expect(sanitizeDaily({ day: 'today', count: 3 })).toEqual({ day: '', count: 0 });
    expect(sanitizeDaily({ day: '2026-12-01', count: -1 })).toEqual({ day: '', count: 0 });
    expect(sanitizeDaily(undefined)).toEqual({ day: '', count: 0 });
  });
});

describe('daily new-word counter', () => {
  const NOON = new Date(2026, 11, 1, 12).getTime();
  const TOMORROW = new Date(2026, 11, 2, 0, 1).getTime();

  beforeEach(() => {
    state.s = defaultSettings();
    state.n = { day: '', count: 0 };
  });

  it('uses the local date', () => {
    expect(localDay(NOON)).toBe('2026-12-01');
  });

  it('counts up within a day and starts again after local midnight', () => {
    countNewWord(NOON);
    countNewWord(NOON);
    expect(newToday(NOON)).toBe(2);
    expect(newLeftToday(NOON)).toBe(18);
    expect(newToday(TOMORROW)).toBe(0);
    expect(newLeftToday(TOMORROW)).toBe(20);
    countNewWord(TOMORROW);
    expect(state.n).toEqual({ day: '2026-12-02', count: 1 });
  });

  it('never goes below zero, and "no limit" is unlimited', () => {
    for (let i = 0; i < 25; i++) countNewWord(NOON);
    expect(newLeftToday(NOON)).toBe(0);
    state.s.newLimit = 'none';
    expect(newLeftToday(NOON)).toBe(Infinity);
    state.s.newLimit = '50';
    expect(newLeftToday(NOON)).toBe(25);
  });
});
