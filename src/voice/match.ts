/**
 * Voice-answer prototype: which spoken phrases count as the answer to a card, and the grammar
 * (phrase list) the offline recogniser is limited to. Pure, so it is unit-tested.
 */
import type { Word } from '../types';

const ARTICLES = new Set(['le', 'la', 'les', "l'", 'un', 'une']);
const LEADING_ARTICLE = /^(le |la |les |l'|un |une )/;

/**
 * The phrases a learner may say for a word, in the word list's own spelling (lowercase).
 * "le / la collègue" → le collègue, la collègue, collègue. "l'ami (m) / l'amie (f)" → l'ami, ami,
 * l'amie, amie. "ne ... pas" → ne pas. "falloir (il faut)" → falloir, il faut.
 * The article is optional: speech recognisers often drop or blur le/la.
 */
export function spokenForms(fr: string): string[] {
  let s = fr.toLowerCase().replace(/’/g, "'");
  const extra: string[] = [];
  s = s.replace(/\(([^)]*)\)/g, (_, inner: string) => {
    if (!/^(m|f|m\/f)$/.test(inner.trim())) extra.push(inner.trim());
    return ' ';
  });
  s = s.replace(/\.\.\./g, ' ').replace(/[?!.,;:]/g, ' ');
  const parts = s
    .split('/')
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  // A lone article ("le / la collègue") borrows the noun of the next full part.
  const alts = parts.map((p, i) => {
    if (!ARTICLES.has(p)) return p;
    const noun = parts.slice(i + 1).find((q) => !ARTICLES.has(q));
    if (!noun) return p;
    const bare = noun.replace(LEADING_ARTICLE, '');
    return p === "l'" ? `l'${bare}` : `${p} ${bare}`;
  });
  const out = new Set<string>();
  for (const a of [...alts, ...extra]) {
    out.add(a);
    const bare = a.replace(LEADING_ARTICLE, '').trim();
    if (bare && bare !== a) out.add(bare);
  }
  return [...out].filter(Boolean);
}

/** For comparing: no accents, no punctuation, apostrophes and hyphens as spaces. */
export function norm(text: string): string {
  return text
    .toLowerCase()
    .replace(/\[unk\]/g, ' ')
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’'-]/g, ' ')
    .replace(/[^a-z ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function dropArticle(n: string): string {
  return n.replace(/^(le|la|les|l|un|une) /, '');
}

/**
 * Did the recogniser hear this word? The whole utterance must be the answer (article optional),
 * so a stray "le" or a different word never counts.
 */
export function matches(heard: string, w: Pick<Word, 'fr'>): boolean {
  const h = norm(heard);
  if (!h) return false;
  return spokenForms(w.fr).some((f) => {
    const n = norm(f);
    return n === h || dropArticle(n) === dropArticle(h);
  });
}

/** Every phrase for every word: the recogniser picks only among these, which keeps it accurate. */
export function grammarFor(words: readonly Pick<Word, 'fr'>[]): string[] {
  const all = new Set<string>();
  for (const w of words) for (const f of spokenForms(w.fr)) all.add(f);
  return [...all];
}
