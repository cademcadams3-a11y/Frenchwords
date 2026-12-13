import { describe, expect, it } from 'vitest';
import { WORDS } from '../../src/data';
import { matchesLoose, numberWords, rivalsFor, soundKey, spokenForms } from '../../src/voice/match';
import { repeatAt, spellings } from '../../src/voice/whisper-check';
import { cleanTranscript, resample } from '../../src/voice/whisper';

const w = (fr: string) => ({ fr });

describe('matchesLoose (Whisper transcripts)', () => {
  it('accepts plain answers, with Whisper punctuation and capitals', () => {
    expect(matchesLoose('Chien.', w('le chien (m)'))).toBe(true);
    expect(matchesLoose('Le chien !', w('le chien (m)'))).toBe(true);
    expect(matchesLoose("L'homme.", w("l'homme (m)"))).toBe(true);
  });
  it('accepts words that sound the same', () => {
    expect(matchesLoose('parlé', w('parler'))).toBe(true);
    expect(matchesLoose('Parlez.', w('parler'))).toBe(true);
    expect(matchesLoose('les amis', w("l'ami (m) / l'amie (f)"))).toBe(true);
    expect(matchesLoose('Des chiens.', w('le chien (m)'))).toBe(true);
  });
  it('accepts digits for numbers', () => {
    expect(matchesLoose('2', w('deux'))).toBe(true);
    expect(matchesLoose('17.', w('dix-sept'))).toBe(true);
    expect(matchesLoose('80', w('quatre-vingts'))).toBe(true);
    expect(matchesLoose('1000', w('mille'))).toBe(true);
  });
  it('accepts the answer with a filler or hedge', () => {
    expect(matchesLoose("C'est le chien.", w('le chien (m)'))).toBe(true);
    expect(matchesLoose('Euh, maison.', w('la maison (f)'))).toBe(true);
    expect(matchesLoose('Chien, je crois.', w('le chien (m)'))).toBe(true);
  });
  it('rejects other words and empty text', () => {
    expect(matchesLoose('', w('le chien (m)'))).toBe(false);
    expect(matchesLoose('Chat.', w('le chien (m)'))).toBe(false);
    expect(matchesLoose('maison', w('la main (f)'))).toBe(false);
    expect(matchesLoose('le chien est dans la maison', w('le chien (m)'))).toBe(false);
  });
  it('rarely confuses one list word for another', () => {
    let pairs = 0;
    for (const a of WORDS) {
      const said = spokenForms(a.fr)[0];
      for (const b of WORDS) if (a !== b && matchesLoose(said, b)) pairs++;
    }
    // Mostly real homophones and little words (il/ils, le/les, mer/mère): a few hundred of the
    // million pairs. Each card only checks its own answer, so this is an upper bound on leniency.
    expect(pairs).toBeLessThan(400);
  }, 30000);
});

describe('Whisper check inputs', () => {
  const find = (fr: string) => WORDS.find((x) => x.fr.startsWith(fr))!;
  it('rivals are similar-sounding other words, never the word itself', () => {
    const r = rivalsFor(find('le chat'), WORDS);
    expect(r).toHaveLength(6);
    expect(r).toContain('chaise');
    expect(r).not.toContain('chat');
    expect(rivalsFor(find('la chaise'), WORDS)).not.toContain('chaise');
  });
  it('every word gets rivals without its own forms', () => {
    for (const x of WORDS) {
      const own = spokenForms(x.fr);
      expect(rivalsFor(x, WORDS).some((r) => own.includes(r))).toBe(false);
    }
  }, 30000); // 1,000 words × 1,000 comparisons
  it('repeatAt finds a guess starting to loop', () => {
    expect(repeatAt([5, 6, 5, 6])).toBe(2);
    expect(repeatAt([1, 2, 3, 3])).toBe(1);
    expect(repeatAt([1, 2, 3])).toBe(0);
    expect(repeatAt([])).toBe(0);
  });
  it('spellings: with and without a capital, after a space', () => {
    expect(spellings(['la chaise', 'chaise'])).toEqual([' la chaise', ' La chaise', ' chaise', ' Chaise']);
  });
});

describe('helpers', () => {
  it('numberWords', () => {
    expect([0, 16, 17, 21, 70, 71, 79, 80, 81, 91, 99, 100].map(numberWords)).toEqual([
      'zéro', 'seize', 'dix-sept', 'vingt et un', 'soixante-dix', 'soixante et onze',
      'soixante-dix-neuf', 'quatre-vingts', 'quatre-vingt-un', 'quatre-vingt-onze',
      'quatre-vingt-dix-neuf', 'cent',
    ]);
  });
  it('soundKey merges silent endings', () => {
    expect(soundKey('parler')).toBe(soundKey('parlez'));
    expect(soundKey('beau')).toBe(soundKey('beaux'));
    expect(soundKey('chien')).not.toBe(soundKey('chat'));
  });
  it('cleanTranscript drops subtitle hallucinations and punctuation', () => {
    expect(cleanTranscript(' Bonjour.')).toBe('Bonjour');
    expect(cleanTranscript('Sous-titrage ST\' 501')).toBe('');
    expect(cleanTranscript('[Musique]')).toBe('');
    expect(cleanTranscript('- Merci !')).toBe('Merci');
  });
  it('resample to 16 kHz', () => {
    expect(resample(new Float32Array(48000), 48000).length).toBe(16000);
    const s = new Float32Array(16);
    expect(resample(s, 16000)).toBe(s);
  });
});
