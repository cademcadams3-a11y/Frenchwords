import { describe, expect, it } from 'vitest';
import { sanitizeKnown, sanitizeOptions, sanitizeProgress } from '../../src/store';

describe('stored data validation', () => {
  it('keeps only real word ids in Known, without duplicates', () => {
    expect(sanitizeKnown([1, 2, 2, 0, 1001, -3, 1.5, '4', null, 1000])).toEqual([1, 2, 1000]);
    expect(sanitizeKnown('nope')).toEqual([]);
    expect(sanitizeKnown(undefined)).toEqual([]);
  });

  it('drops malformed progress entries', () => {
    expect(sanitizeProgress({ 1: { b: 2, d: 5 }, 2: { b: 9, d: 5 }, x: { b: 1, d: 1 }, 3: { b: 1 } })).toEqual({
      1: { b: 2, d: 5 },
    });
  });

  it('falls back to defaults for unknown options', () => {
    const o = sanitizeOptions({ dir: 'xx', size: '50', order: 'shuffle', cats: ['verbs', 'nope'] });
    expect(o.dir).toBe('fr');
    expect(o.size).toBe('50');
    expect(o.order).toBe('shuffle');
    expect(o.cats).toEqual(['verbs']);
  });
});
