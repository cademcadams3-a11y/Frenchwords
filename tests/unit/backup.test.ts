import { describe, expect, it } from 'vitest';
import { BackupError, defaultOptions, defaultSettings, defaultSpeed, makeBackup, migrateLegacy, parseBackup } from '../../src/store';
import { TOPICS } from '../../src/data';
import type { AppState } from '../../src/types';

const sample = (): AppState => ({
  p: { 1: { b: 3, d: 1_700_000_000_000 }, 42: { b: 1, d: 1_700_000_000_001 } },
  k: [5, 7],
  o: { ...defaultOptions(), dir: 'mix', size: '50', cats: ['essentials-phrases'] },
  s: { autoplay: true, newLimit: '30', theme: 'dark', voice: false },
  n: { day: '2026-12-01', count: 7 },
  sp: {
    best: { 'clock:fr': { score: 2450, date: 1_765_000_000_000 }, 'death:mix': { score: 900, date: 1_765_000_000_001 } },
    missed: [3, 9],
    history: [{ date: 1_765_000_000_000, mode: 'clock', dir: 'fr', score: 2450, correct: 18, total: 21 }],
    prefs: { sound: false, haptics: true, mode: 'death', dir: 'mix', pool: 'missed' },
  },
});

describe('backup', () => {
  it('round-trips through makeBackup → JSON → parseBackup', () => {
    const s = sample();
    const text = JSON.stringify(makeBackup(s, new Date('2026-12-01T00:00:00Z')));
    expect(parseBackup(text)).toEqual(s);
  });

  it('records app, version and export time', () => {
    const b = makeBackup(sample(), new Date('2026-12-01T00:00:00Z'));
    expect(b).toMatchObject({ app: 'french-1000', version: 1, exportedAt: '2026-12-01T00:00:00.000Z' });
  });

  const bad: [string, string, string][] = [
    ['not JSON', 'hello', "isn't a French 1000 backup"],
    ['another app', JSON.stringify({ app: 'other', version: 1, p: {}, k: [] }), "isn't a French 1000 backup"],
    ['a newer version', JSON.stringify({ app: 'french-1000', version: 99, p: {}, k: [] }), 'newer version'],
    ['missing progress', JSON.stringify({ app: 'french-1000', version: 1, k: [] }), 'damaged'],
    ['progress as an array', JSON.stringify({ app: 'french-1000', version: 1, p: [], k: [] }), 'damaged'],
    ['a bad box', JSON.stringify({ app: 'french-1000', version: 1, p: { 1: { b: 9, d: 0 } }, k: [] }), 'damaged'],
    ['an unknown word id', JSON.stringify({ app: 'french-1000', version: 1, p: {}, k: [5000] }), 'damaged'],
  ];
  for (const [name, text, msg] of bad) {
    it(`rejects ${name}`, () => {
      expect(() => parseBackup(text)).toThrow(BackupError);
      expect(() => parseBackup(text)).toThrow(msg);
    });
  }

  it('falls back to default options if they are missing or odd', () => {
    const s = parseBackup(JSON.stringify({ app: 'french-1000', version: 1, p: {}, k: [], o: { dir: 'xx' } }));
    expect(s.o).toEqual(defaultOptions());
  });

  it('accepts a Phase 3 backup without settings, using the defaults', () => {
    const s = parseBackup(JSON.stringify({ app: 'french-1000', version: 1, p: {}, k: [] }));
    expect(s.s).toEqual(defaultSettings());
    expect(s.n).toEqual({ day: '', count: 0 });
    expect(s.sp).toEqual(defaultSpeed());
  });

  it('rejects damaged Speed Round data', () => {
    const base = { app: 'french-1000', version: 1, p: {}, k: [] };
    expect(() => parseBackup(JSON.stringify({ ...base, sp: { missed: [99999] } }))).toThrow('damaged');
    expect(() => parseBackup(JSON.stringify({ ...base, sp: { best: { 'clock:fr': { score: -5, date: 0 } } } }))).toThrow('damaged');
    expect(() => parseBackup(JSON.stringify({ ...base, sp: 'nope' }))).toThrow('damaged');
  });
});

describe('migrateLegacy (prototype localStorage fr1000.v1)', () => {
  it('returns null when there is nothing usable', () => {
    expect(migrateLegacy(null)).toBeNull();
    expect(migrateLegacy('not json')).toBeNull();
    expect(migrateLegacy('42')).toBeNull();
  });

  it('shifts 0-based prototype ids to words.json ids and maps topic names to ids', () => {
    const old = {
      p: { 0: { b: 2, d: 100 }, 999: { b: 6, d: 200 }, 1000: { b: 1, d: 0 }, 5: { b: 'x', d: 0 } },
      o: { dir: 'en', size: '10', order: 'shuffle', cats: [TOPICS[0].name, TOPICS[2].name, 'Nope'] },
    };
    const m = migrateLegacy(JSON.stringify(old))!;
    expect(m.p).toEqual({ 1: { b: 2, d: 100 }, 1000: { b: 6, d: 200 } });
    expect(m.o).toEqual({ dir: 'en', size: '10', order: 'shuffle', cats: [TOPICS[0].id, TOPICS[2].id] });
    expect(m.k).toEqual([]);
  });

  it('treats the prototype default (cats: null) as all topics', () => {
    const m = migrateLegacy(JSON.stringify({ p: {}, o: { dir: 'fr', size: '20', order: 'smart', cats: null } }))!;
    expect(m.o.cats).toEqual(defaultOptions().cats);
  });
});
