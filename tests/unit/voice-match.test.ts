import { describe, expect, it } from 'vitest';
import { WORDS } from '../../src/data';
import { grammarFor, matches, norm, spokenForms } from '../../src/voice/match';

describe('spokenForms', () => {
  it('makes the article optional', () => {
    expect(spokenForms('la chaise')).toEqual(['la chaise', 'chaise']);
    expect(spokenForms("l'homme (m)")).toEqual(["l'homme", 'homme']);
  });
  it('splits alternatives, and lends a lone article the next noun', () => {
    expect(spokenForms('désolé / désolée')).toEqual(['désolé', 'désolée']);
    expect(spokenForms('le / la collègue')).toEqual(['le collègue', 'collègue', 'la collègue']);
    expect(spokenForms("l'ami (m) / l'amie (f)")).toEqual(["l'ami", 'ami', "l'amie", 'amie']);
  });
  it('handles "ne ... pas" and extra forms in brackets', () => {
    expect(spokenForms('ne ... pas')).toEqual(['ne pas']);
    expect(spokenForms('falloir (il faut)')).toEqual(['falloir', 'il faut']);
    expect(spokenForms('ça va ?')).toEqual(['ça va']);
  });
  it('gives every one of the 1,000 words at least one form', () => {
    for (const w of WORDS) expect(spokenForms(w.fr).length, w.fr).toBeGreaterThan(0);
  });
});

describe('matches', () => {
  it('ignores accents, case, the article and recogniser filler', () => {
    expect(matches('chaise', { fr: 'la chaise' })).toBe(true);
    expect(matches('la chaise', { fr: 'la chaise' })).toBe(true);
    expect(matches('le chaise', { fr: 'la chaise' })).toBe(true); // article blurred: still the word
    expect(matches('[unk] désolée', { fr: 'désolé / désolée' })).toBe(true);
    expect(matches('desole', { fr: 'désolé / désolée' })).toBe(true);
    expect(matches("l' homme", { fr: "l'homme (m)" })).toBe(true);
    expect(matches('dix huit', { fr: 'dix-huit' })).toBe(true);
  });
  it('needs the whole answer, and nothing else', () => {
    expect(matches('', { fr: 'la chaise' })).toBe(false);
    expect(matches('[unk]', { fr: 'la chaise' })).toBe(false);
    expect(matches('la', { fr: 'la chaise' })).toBe(false);
    expect(matches('table', { fr: 'la chaise' })).toBe(false);
    expect(matches('chaise table', { fr: 'la chaise' })).toBe(false);
    expect(matches('pas', { fr: 'ne ... pas' })).toBe(false);
    expect(matches('ne pas', { fr: 'ne ... pas' })).toBe(true);
  });
  it('accepts every form of every word', () => {
    for (const w of WORDS) for (const f of spokenForms(w.fr)) expect(matches(f, w), `${f} → ${w.fr}`).toBe(true);
  });
});

describe('grammar', () => {
  it('lists each phrase once and covers all words', () => {
    const g = grammarFor(WORDS);
    expect(new Set(g).size).toBe(g.length);
    for (const w of WORDS) expect(spokenForms(w.fr).some((f) => g.includes(f))).toBe(true);
  });
  it('norm keeps letters only', () => {
    expect(norm("  L’Œuf, s'il-vous ")).toBe('l oeuf s il vous');
  });
});
