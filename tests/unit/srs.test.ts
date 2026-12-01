import { describe, expect, it } from 'vitest';
import {
  AGAIN_OFFSET,
  DAY,
  HOUR,
  INTERVALS,
  MAX_BOX,
  buildSession,
  canRequeue,
  MAX_REQUEUES,
  countProgress,
  isDue,
  levelLabel,
  rate,
  requeueAgain,
  selectSession,
  shuffle,
  statusOf,
} from '../../src/srs';
import type { Progress, ProgressMap, Rating, Word } from '../../src/types';
import words from '../../src/data/words.json';

const NOW = Date.UTC(2026, 0, 15, 12);

/** Deterministic RNG (mulberry32) so shuffles are repeatable. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mkWords(n: number): Word[] {
  return Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    fr: `fr${i + 1}`,
    en: `en${i + 1}`,
    topic: 'T',
    topicId: 't',
    gender: null,
  }));
}

const due = (days: number) => NOW + days * DAY - HOUR;

describe('constants', () => {
  it('matches the reference intervals', () => {
    expect([...INTERVALS]).toEqual([0, 0, 1, 3, 7, 16, 35]);
    expect(MAX_BOX).toBe(6);
  });
});

describe('rate: every transition', () => {
  // [from box, rating, expected box]
  const table: [number, Rating, number][] = [
    // Again → box 1 from anywhere
    ...[0, 1, 2, 3, 4, 5, 6].map((b) => [b, 1, 1] as [number, Rating, number]),
    // Hard → stays (min 1); box 1 → 2
    [0, 2, 2],
    [1, 2, 2],
    [2, 2, 2],
    [3, 2, 3],
    [4, 2, 4],
    [5, 2, 5],
    [6, 2, 6],
    // Easy → +1; new jumps to 3; capped at 6
    [0, 3, 3],
    [1, 3, 2],
    [2, 3, 3],
    [3, 3, 4],
    [4, 3, 5],
    [5, 3, 6],
    [6, 3, 6],
  ];

  it.each(table)('box %i rated %i → box %i', (from, r, to) => {
    const p: Progress = { b: from, d: from === 0 ? 0 : NOW - DAY };
    const out = rate(p, r, NOW);
    expect(out.b).toBe(to);
    if (r === 1) expect(out.d).toBe(NOW); // due now
    else expect(out.d).toBe(due(INTERVALS[to]));
  });

  it('does not mutate its input', () => {
    const p = { b: 2, d: 5 };
    rate(p, 3, NOW);
    expect(p).toEqual({ b: 2, d: 5 });
  });

  it('a box-1 card rated Hard moves to box 2 and is due tomorrow', () => {
    // box 2 interval is 1 day, minus an hour so it is due at the same time tomorrow
    expect(rate({ b: 1, d: NOW }, 2, NOW)).toEqual({ b: 2, d: NOW + DAY - HOUR });
  });

  it('only Again lands in box 1, and it is due immediately', () => {
    expect(rate({ b: 3, d: NOW }, 1, NOW)).toEqual({ b: 1, d: NOW });
  });
});

describe('status helpers', () => {
  it('classifies boxes', () => {
    expect(statusOf({ b: 0, d: 0 })).toBe('new');
    expect(statusOf({ b: 1, d: 0 })).toBe('learning');
    expect(statusOf({ b: 3, d: 0 })).toBe('learning');
    expect(statusOf({ b: 4, d: 0 })).toBe('mastered');
    expect(statusOf({ b: 6, d: 0 })).toBe('mastered');
  });

  it('labels levels like the reference', () => {
    expect(levelLabel({ b: 0, d: 0 })).toBe('new');
    expect(levelLabel({ b: 2, d: 0 })).toBe('level 2');
    expect(levelLabel({ b: 5, d: 0 })).toBe('★ mastered');
  });

  it('new cards are never due', () => {
    expect(isDue({ b: 0, d: 0 }, NOW)).toBe(false);
    expect(isDue({ b: 2, d: NOW }, NOW)).toBe(true);
    expect(isDue({ b: 2, d: NOW + 1 }, NOW)).toBe(false);
  });

  it('counts new / learning / mastered / due', () => {
    const ws = mkWords(6);
    const p: ProgressMap = { 1: { b: 1, d: NOW }, 2: { b: 4, d: NOW + DAY }, 3: { b: 5, d: NOW - 1 } };
    expect(countProgress(ws, p, NOW)).toEqual({ newCount: 3, learning: 1, mastered: 2, known: 0, due: 2 });
  });

  it('Known overrides every other status', () => {
    expect(statusOf({ b: 0, d: 0 }, true)).toBe('known');
    expect(statusOf({ b: 2, d: 0 }, true)).toBe('known');
    expect(statusOf({ b: 6, d: 0 }, true)).toBe('known');
  });

  it('counts Known separately, never as due, and the four counts add up', () => {
    const ws = mkWords(6);
    const p: ProgressMap = { 1: { b: 1, d: NOW }, 2: { b: 4, d: NOW + DAY }, 3: { b: 5, d: NOW - 1 } };
    const known = new Set([1, 3, 6]); // a learning card, a due mastered card, a new card
    const c = countProgress(ws, p, NOW, known);
    expect(c).toEqual({ newCount: 2, learning: 0, mastered: 1, known: 3, due: 0 });
    expect(c.newCount + c.learning + c.mastered + c.known).toBe(6);
  });
});

describe('selectSession: smart', () => {
  const ws = mkWords(30);

  it('puts due cards first, lowest box first', () => {
    const p: ProgressMap = {
      5: { b: 3, d: NOW - 10 },
      9: { b: 1, d: NOW },
      12: { b: 5, d: NOW - 1 },
      20: { b: 2, d: NOW - 5 },
      25: { b: 4, d: NOW + DAY }, // not due
    };
    const s = selectSession(ws, p, { size: 10, order: 'smart' }, NOW, seeded(1));
    expect(s).toHaveLength(10);
    expect(s.slice(0, 4).map((w) => w.id)).toEqual([9, 20, 5, 12]);
    // then new cards in words.json order, skipping anything already studied
    expect(s.slice(4).map((w) => w.id)).toEqual([1, 2, 3, 4, 6, 7]);
  });

  it('caps due cards at the session size', () => {
    const p: ProgressMap = {};
    for (let i = 1; i <= 15; i++) p[i] = { b: (i % 3) + 1, d: NOW - i };
    const s = selectSession(ws, p, { size: 10, order: 'smart' }, NOW, seeded(2));
    expect(s).toHaveLength(10);
    expect(s.every((w) => isDue(p[w.id], NOW))).toBe(true);
    const boxes = s.map((w) => p[w.id].b);
    expect(boxes).toEqual([...boxes].sort((a, b) => a - b));
  });

  it('fills with least-known cards when nothing is due and nothing is new', () => {
    const small = mkWords(6);
    const p: ProgressMap = {
      1: { b: 6, d: NOW + 30 * DAY },
      2: { b: 2, d: NOW + 3 * DAY },
      3: { b: 4, d: NOW + 7 * DAY },
      4: { b: 2, d: NOW + 1 * DAY },
      5: { b: 5, d: NOW + 16 * DAY },
      6: { b: 3, d: NOW + 2 * DAY },
    };
    const s = selectSession(small, p, { size: 4, order: 'smart' }, NOW, seeded(3));
    // box ascending, then soonest due
    expect(s.map((w) => w.id)).toEqual([4, 2, 6, 3]);
  });

  it('mixes due, new and filler when each runs short', () => {
    const small = mkWords(5);
    const p: ProgressMap = {
      1: { b: 2, d: NOW - 1 }, // due
      2: { b: 5, d: NOW + DAY }, // filler candidate
      3: { b: 3, d: NOW + DAY }, // filler candidate, less known
    };
    const s = selectSession(small, p, { size: 5, order: 'smart' }, NOW, seeded(4));
    expect(s.map((w) => w.id)).toEqual([1, 4, 5, 3, 2]);
  });

  it('never repeats a card and returns everything when the pool is small', () => {
    const small = mkWords(3);
    const s = selectSession(small, {}, { size: 10, order: 'smart' }, NOW, seeded(5));
    expect(s.map((w) => w.id)).toEqual([1, 2, 3]);
  });
});

describe('selectSession: shuffle all', () => {
  it('returns a random sample of the pool, without duplicates', () => {
    const ws = mkWords(50);
    const s = selectSession(ws, {}, { size: 10, order: 'shuffle' }, NOW, seeded(6));
    expect(s).toHaveLength(10);
    expect(new Set(s).size).toBe(10);
    expect(s.map((w) => w.id)).not.toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('ignores progress', () => {
    const ws = mkWords(5);
    const p: ProgressMap = { 1: { b: 6, d: NOW + 99 * DAY } };
    const s = selectSession(ws, p, { size: 5, order: 'shuffle' }, NOW, seeded(7));
    expect(s.map((w) => w.id).sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('buildSession', () => {
  it('shuffles the smart selection but keeps the same cards', () => {
    const ws = mkWords(40);
    const sel = selectSession(ws, {}, { size: 20, order: 'smart' }, NOW, seeded(8));
    const built = buildSession(ws, {}, { size: 20, order: 'smart' }, NOW, seeded(8));
    expect(built.map((w) => w.id).sort((a, b) => a - b)).toEqual(sel.map((w) => w.id).sort((a, b) => a - b));
    expect(built.map((w) => w.id)).not.toEqual(sel.map((w) => w.id));
  });

  it('works on the real word list: a fresh 20-card session is the first 20 words', () => {
    const real = words as Word[];
    const s = buildSession(real, {}, { size: 20, order: 'smart' }, NOW, seeded(9));
    expect(s.map((w) => w.id).sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });
});

describe('requeueAgain', () => {
  it(`re-inserts ${AGAIN_OFFSET} positions later`, () => {
    const q = ['b', 'c', 'd', 'e', 'f'];
    requeueAgain(q, 'a');
    expect(q).toEqual(['b', 'c', 'd', 'a', 'e', 'f']);
  });

  it('appends when fewer cards remain', () => {
    const q = ['b'];
    requeueAgain(q, 'a');
    expect(q).toEqual(['b', 'a']);
    const empty: string[] = [];
    requeueAgain(empty, 'a');
    expect(empty).toEqual(['a']);
  });
});

describe('shuffle', () => {
  it('is a permutation', () => {
    const a = [1, 2, 3, 4, 5, 6, 7];
    expect(shuffle(a.slice(), seeded(10)).sort()).toEqual(a);
  });
});

describe('Known exclusion', () => {
  const ws = mkWords(30);
  const known = new Set([1, 2, 3, 5, 8]);

  it('smart: known words never appear, even when due or new', () => {
    const p: ProgressMap = { 5: { b: 1, d: NOW - 1 }, 8: { b: 2, d: NOW - 1 }, 9: { b: 2, d: NOW - 1 } };
    const s = selectSession(ws, p, { size: 10, order: 'smart', known }, NOW, seeded(11));
    expect(s.map((w) => w.id)).toEqual([9, 4, 6, 7, 10, 11, 12, 13, 14, 15]);
  });

  it('smart filler: known words are not used as filler', () => {
    const small = mkWords(4);
    const p: ProgressMap = {
      1: { b: 2, d: NOW + DAY },
      2: { b: 3, d: NOW + DAY },
      3: { b: 4, d: NOW + DAY },
      4: { b: 5, d: NOW + DAY },
    };
    const s = selectSession(small, p, { size: 4, order: 'smart', known: new Set([1, 2]) }, NOW, seeded(12));
    expect(s.map((w) => w.id)).toEqual([3, 4]);
  });

  it('shuffle all: known words never appear, across many seeds', () => {
    for (let seed = 0; seed < 200; seed++) {
      const s = buildSession(ws, {}, { size: 20, order: 'shuffle', known }, NOW, seeded(seed));
      expect(s).toHaveLength(20);
      expect(s.some((w) => known.has(w.id))).toBe(false);
    }
  });

  it('returns an empty session when every word is known', () => {
    const small = mkWords(3);
    const all = new Set([1, 2, 3]);
    expect(buildSession(small, {}, { size: 10, order: 'smart', known: all }, NOW)).toEqual([]);
    expect(buildSession(small, {}, { size: 10, order: 'shuffle', known: all }, NOW)).toEqual([]);
  });
});

describe('selectSession: daily new-word limit (Smart review)', () => {
  const ws = mkWords(30);
  const p: ProgressMap = {
    1: { b: 2, d: NOW - 1 }, // due
    2: { b: 3, d: NOW + DAY }, // learned, not due: filler
    3: { b: 5, d: NOW + DAY }, // learned, not due: filler
  };

  it('adds at most newLimit new words, after the due cards', () => {
    const s = selectSession(ws, p, { size: 10, order: 'smart', newLimit: 4 }, NOW, seeded(11));
    expect(s.map((w) => w.id)).toEqual([1, 4, 5, 6, 7, 2, 3]);
  });

  it('with the limit used up, only due and learned cards come up, never new ones', () => {
    const s = selectSession(ws, p, { size: 10, order: 'smart', newLimit: 0 }, NOW, seeded(12));
    expect(s.map((w) => w.id)).toEqual([1, 2, 3]);
  });

  it('a fresh learner with the limit used up gets an empty session', () => {
    expect(selectSession(ws, {}, { size: 10, order: 'smart', newLimit: 0 }, NOW, seeded(13))).toEqual([]);
  });

  it('no limit behaves exactly as before', () => {
    const a = selectSession(ws, p, { size: 10, order: 'smart' }, NOW, seeded(14));
    const b = selectSession(ws, p, { size: 10, order: 'smart', newLimit: Infinity }, NOW, seeded(14));
    expect(b).toEqual(a);
    expect(a).toHaveLength(10);
  });

  it('Shuffle all ignores the limit', () => {
    const s = selectSession(ws, {}, { size: 10, order: 'shuffle', newLimit: 0 }, NOW, seeded(15));
    expect(s).toHaveLength(10);
  });
});

describe('"Again" re-queue cap', () => {
  it('lets a card come back MAX_REQUEUES times, then stops', () => {
    expect(MAX_REQUEUES).toBe(3);
    expect([0, 1, 2, 3, 4].map(canRequeue)).toEqual([true, true, true, false, false]);
  });

  it('a session where every answer is "Again" still finishes', () => {
    // Simulate the study loop: rate Again forever and count turns until the queue is empty.
    const queue = mkWords(10);
    const times = new Map<number, number>();
    let turns = 0;
    while (queue.length && turns < 1000) {
      const w = queue.shift()!;
      const t = times.get(w.id) ?? 0;
      if (canRequeue(t)) {
        times.set(w.id, t + 1);
        requeueAgain(queue, w);
      }
      turns++;
    }
    expect(queue).toHaveLength(0);
    expect(turns).toBe(10 * (MAX_REQUEUES + 1));
  });
});
