import { describe, expect, it } from 'vitest';
import words from '../../src/data/words.json';
import {
  Deck,
  MIN_POOL,
  formOf,
  glosses,
  makeQuestion,
  pickDistractors,
  sharesGloss,
  speedPool,
  type SpeedDir,
} from '../../src/speed/questions';
import type { Word } from '../../src/types';

const W = words as Word[];
const byFr = (fr: string) => W.find((w) => w.fr === fr)!;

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

describe('glosses and shared translations', () => {
  it('splits on " / ", lowercases and drops (notes)', () => {
    expect(glosses('hi / bye (informal)')).toEqual(['hi', 'bye']);
    expect(glosses('To leave / to depart')).toEqual(['to leave', 'to depart']);
  });

  it('flags equal glosses and whole-word containment', () => {
    const w = (en: string) => ({ ...W[0], en });
    expect(sharesGloss(w('to leave / to depart'), w('to leave'))).toBe(true);
    expect(sharesGloss(w('to leave / to depart'), w('to depart early'))).toBe(true);
    expect(sharesGloss(w('to leave'), w('to believe'))).toBe(false); // not a whole-word match
    expect(sharesGloss(w('cat'), w('dog'))).toBe(false);
    expect(sharesGloss(byFr('pardon'), byFr('excusez-moi'))).toBe(true); // both "excuse me"
  });

  it('works out the form from the data', () => {
    expect(formOf(byFr('bonjour'), 'en')).toBe('other');
    const leWord = W.find((w) => w.fr.startsWith('le '))!;
    const laWord = W.find((w) => w.fr.startsWith('la '))!;
    expect(formOf(leWord, 'en')).toBe('le');
    expect(formOf(laWord, 'en')).toBe('la');
    expect(formOf(laWord, 'fr')).toBe('f');
    const verb = W.find((w) => w.en.startsWith('to '))!;
    expect(formOf(verb, 'en')).toBe('verb');
    expect(formOf(verb, 'fr')).toBe('verb');
  });
});

describe('makeQuestion', () => {
  const dirs: SpeedDir[] = ['fr', 'en'];

  it('every word, both directions: 4 unique options, exactly one correct, no shared translation', () => {
    const rng = seeded(1);
    for (const dir of dirs) {
      for (const w of W) {
        const q = makeQuestion(w, W, dir, rng);
        expect(q.options).toHaveLength(4);
        const texts = q.options.map((o) => o.text.toLowerCase());
        expect(new Set(texts).size, `${w.fr} ${dir}`).toBe(4);
        expect(q.options.filter((o) => o.wordId === w.id)).toHaveLength(1);
        expect(q.options[q.correct].wordId).toBe(w.id);
        const others = q.options.filter((o) => o.wordId !== w.id).map((o) => W.find((x) => x.id === o.wordId)!);
        for (const d of others) expect(sharesGloss(w, d), `${w.fr} vs ${d.fr}`).toBe(false);
        // and no two distractors share a translation either, so the prompt has one right answer
        for (const a of others) for (const b of others) if (a !== b) expect(sharesGloss(a, b)).toBe(false);
      }
    }
  });

  it('FR → EN shows French prompt with gender and English options', () => {
    const w = W.find((x) => x.gender === 'f')!;
    const q = makeQuestion(w, W, 'fr', seeded(2));
    expect(q.prompt).toBe(w.fr);
    expect(q.promptGender).toBe('f');
    expect(q.options[q.correct].text).toBe(w.en);
    expect(q.options.every((o) => o.gender === null)).toBe(true);
  });

  it('EN → FR shows English prompt, French options in full', () => {
    const w = byFr('désolé / désolée');
    const q = makeQuestion(w, W, 'en', seeded(3));
    expect(q.prompt).toBe('sorry');
    expect(q.promptGender).toBeNull();
    expect(q.options[q.correct].text).toBe('désolé / désolée'); // never truncated
  });

  it('prefers distractors from the same topic', () => {
    const rng = seeded(4);
    let sameTopic = 0;
    let total = 0;
    for (const w of W.filter((x) => x.topicId === 'food-drink')) {
      for (const d of pickDistractors(w, W, 'fr', rng)) {
        total++;
        if (d.topicId === w.topicId) sameTopic++;
      }
    }
    expect(sameTopic / total).toBeGreaterThan(0.95);
  });

  it('EN → FR prefers the same article type, so the form gives nothing away', () => {
    const rng = seeded(5);
    for (const w of W.filter((x) => x.fr.startsWith('la ') && x.topicId === 'home-objects')) {
      const ds = pickDistractors(w, W, 'en', rng);
      expect(ds.every((d) => d.fr.startsWith('la ')), w.fr).toBe(true);
    }
  });

  it('a small topic still gets distractors, from elsewhere', () => {
    const clothing = W.filter((w) => w.topicId === 'clothing');
    expect(clothing.length).toBe(15);
    const ds = pickDistractors(clothing[0], [...clothing.slice(0, 2), ...W.filter((w) => w.topicId === 'numbers')], 'fr', seeded(6));
    expect(ds).toHaveLength(3);
  });

  it('is deterministic with a seeded RNG', () => {
    const a = W.slice(0, 30).map((w) => makeQuestion(w, W, 'fr', seeded(7)));
    const b = W.slice(0, 30).map((w) => makeQuestion(w, W, 'fr', seeded(7)));
    expect(a).toEqual(b);
  });
});

describe('Deck', () => {
  it('uses every word once before repeating, then reshuffles', () => {
    const ws = W.slice(0, 10);
    const d = new Deck(ws, seeded(8));
    const first = Array.from({ length: 10 }, () => d.next().id);
    expect(new Set(first).size).toBe(10);
    const second = Array.from({ length: 10 }, () => d.next().id);
    expect(new Set(second).size).toBe(10);
    expect(second[0]).not.toBe(first[9]); // no back-to-back repeat across the reshuffle
  });
});

describe('speedPool', () => {
  const allCats = [...new Set(W.map((w) => w.topicId))];
  const progress = Object.fromEntries(W.slice(0, 30).map((w) => [w.id, { b: 2, d: 0 }]));

  it('Learning + Mastered: only studied words', () => {
    const r = speedPool({ words: W, pool: 'learning', cats: allCats, known: new Set(), progress, missed: [] });
    expect(r).toMatchObject({ pool: 'learning', fellBack: false });
    expect(r.words.map((w) => w.id)).toEqual(W.slice(0, 30).map((w) => w.id));
  });

  it('falls back to Everything not Known below 20 words', () => {
    const few = Object.fromEntries(W.slice(0, MIN_POOL - 1).map((w) => [w.id, { b: 3, d: 0 }]));
    const r = speedPool({ words: W, pool: 'learning', cats: allCats, known: new Set([5]), progress: few, missed: [] });
    expect(r).toMatchObject({ pool: 'all', fellBack: true });
    expect(r.words).toHaveLength(999);
  });

  it('never includes Known words, in any pool, including a missed word later marked Known', () => {
    const known = new Set(W.slice(0, 25).map((w) => w.id));
    const missed = W.slice(0, 40).map((w) => w.id);
    for (const pool of ['learning', 'all', 'missed'] as const) {
      const r = speedPool({ words: W, pool, cats: allCats, known, progress, missed });
      expect(r.words.some((w) => known.has(w.id)), pool).toBe(false);
    }
    // 40 missed − 25 known = 15: Missed words still plays just those 15
    const r = speedPool({ words: W, pool: 'missed', cats: allCats, known, progress, missed });
    expect(r).toMatchObject({ pool: 'missed', fellBack: false });
    expect(r.words.map((w) => w.id)).toEqual(W.slice(25, 40).map((w) => w.id));
  });

  it('Missed words plays even a handful of words, and only an empty Missed pool falls back', () => {
    const one = speedPool({ words: W, pool: 'missed', cats: allCats, known: new Set(), progress: {}, missed: [W[7].id] });
    expect(one).toMatchObject({ pool: 'missed', fellBack: false });
    expect(one.words).toEqual([W[7]]);
    const none = speedPool({ words: W, pool: 'missed', cats: allCats, known: new Set(), progress: {}, missed: [] });
    expect(none).toMatchObject({ pool: 'all', fellBack: true });
    // missed words outside the selected topics don't count
    const elsewhere = speedPool({ words: W, pool: 'missed', cats: ['numbers'], known: new Set(), progress: {}, missed: [W[0].id] });
    expect(elsewhere.fellBack).toBe(true);
  });

  it('respects the selected topics', () => {
    const r = speedPool({ words: W, pool: 'all', cats: ['clothing', 'numbers'], known: new Set(), progress: {}, missed: [] });
    expect(new Set(r.words.map((w) => w.topicId))).toEqual(new Set(['clothing', 'numbers']));
  });
});
