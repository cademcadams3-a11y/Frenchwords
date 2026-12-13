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

/* ---------- Looser matching, for engines that write what they hear (Whisper) ---------- */

const UNITS = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix',
  'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize'];
const TENS: Record<number, string> = { 20: 'vingt', 30: 'trente', 40: 'quarante', 50: 'cinquante', 60: 'soixante' };

/** French words for 0–100 and 1000: Whisper often writes numbers as digits. */
export function numberWords(n: number): string {
  if (n < 17) return UNITS[n];
  if (n < 20) return `dix-${UNITS[n - 10]}`;
  if (n === 100) return 'cent';
  if (n === 1000) return 'mille';
  if (n === 80) return 'quatre-vingts';
  if (n > 100) return String(n);
  const base = n < 70 ? Math.floor(n / 10) * 10 : n < 80 ? 60 : 80;
  const rest = n - base;
  const head = base === 80 ? 'quatre-vingt' : TENS[base];
  if (!rest) return head;
  if (rest === 1 && base < 80) return `${head} et un`;
  if (rest === 11 && base === 60) return `${head} et onze`;
  return `${head}-${numberWords(rest)}`;
}

function digitsToWords(text: string): string {
  return text.replace(/\d+/g, (d) => numberWords(Number(d)));
}

const HEDGES = new Set(['je', 'crois', 'pense', 'oui', 'non', 'ah', 'oh', 'voila', 'donc']);
const FILLERS = /\b(euh|heu|hum|hmm|ben|bah|alors)\b/g;

function stripLead(n: string): string {
  let prev = '';
  let s = n;
  while (s !== prev) {
    prev = s;
    s = s.replace(/^(le|la|les|l|un|une|des|du|de|d|c est|c|ce|cest) /, '');
  }
  return s;
}

/**
 * A rough "how it sounds" key for French: silent endings dropped, common spellings of the same
 * sound merged. "parler", "parlé", "parlez" → "parl"; "ami", "amie", "amis" → "ami".
 */
export function soundKey(text: string): string {
  return norm(text)
    .split(' ')
    .filter(Boolean)
    .map((w) => {
      let s = w
        .replace(/eaux?$|aux$/, 'o')
        .replace(/(er|ez|ai|ais|ait|aient|et)$/, 'e')
        .replace(/ent$/, '');
      while (s.length > 2 && /[esxtdzp]$/.test(s)) s = s.slice(0, -1);
      s = s
        .replace(/ch/g, '§')
        .replace(/ph/g, 'f')
        .replace(/qu|ck|c(?=[aou])|k/g, 'k')
        .replace(/h/g, '')
        .replace(/y/g, 'i')
        .replace(/ai|ei/g, 'e')
        .replace(/eau|au/g, 'o')
        .replace(/(.)\1+/g, '$1');
      return s || w;
    })
    .join('');
}

function editDistance(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = t;
    }
  }
  return d[b.length];
}

/**
 * Did a free-text transcript say this word? Accepts what matches() accepts, plus: numbers written
 * as digits, a filler or "c'est" around it, words that sound the same (plurals, silent endings,
 * -er/-é/-ez), and one letter off for long words.
 */
export function matchesLoose(heard: string, w: Pick<Word, 'fr'>): boolean {
  if (matches(heard, w)) return true;
  const h = stripLead(norm(digitsToWords(heard)).replace(FILLERS, ' ').replace(/\s+/g, ' ').trim());
  if (!h) return false;
  const hk = soundKey(h);
  const hw = h.split(' ');
  return spokenForms(w.fr).some((f) => {
    const n = stripLead(norm(f));
    if (!n) return false;
    if (n === h) return true;
    const fk = soundKey(n);
    if (fk === hk) return true;
    // The answer with a word of hedging around it: "chien je crois", "oui maison".
    const fw = n.split(' ');
    for (let i = 0; i + fw.length <= hw.length; i++) {
      const extra = [...hw.slice(0, i), ...hw.slice(i + fw.length)];
      if (extra.length && extra.every((x) => HEDGES.has(x)) && soundKey(hw.slice(i, i + fw.length).join(' ')) === fk)
        return true;
    }
    return fk.length >= 6 && editDistance(fk, hk) <= 1;
  });
}

/**
 * Other list words that sound most like this one (by soundKey), as rivals for the Whisper check:
 * the expected word must be more likely than all of them. Returns their spoken forms.
 */
export function rivalsFor(w: Pick<Word, 'fr'>, words: readonly Pick<Word, 'fr'>[], n = 6): string[] {
  const own = new Set(spokenForms(w.fr).map((f) => stripLead(norm(f))));
  const key = soundKey(stripLead(norm(spokenForms(w.fr).at(-1) ?? w.fr)));
  const seen = new Set<string>();
  const ranked: [number, string][] = [];
  for (const o of words) {
    if (o.fr === w.fr) continue;
    for (const f of spokenForms(o.fr)) {
      const bare = stripLead(norm(f));
      if (!bare || own.has(bare) || seen.has(bare)) continue;
      seen.add(bare);
      const k = soundKey(bare);
      // Distance relative to length, so short words get short rivals; the same first sound counts most.
      const d = editDistance(k, key) / Math.max(k.length, key.length, 1) - (k[0] === key[0] ? 0.3 : 0);
      ranked.push([d, f.replace(LEADING_ARTICLE, '')]);
    }
  }
  ranked.sort((a, b) => a[0] - b[0]);
  return ranked.slice(0, n).map((r) => r[1]);
}
