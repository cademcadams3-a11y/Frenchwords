/**
 * Word data. words.json ships as its own file (so the service worker precaches it as-is)
 * and is loaded once at boot with loadWords(). Everything below is a live binding that is
 * filled in by setWords(); read it only after loading.
 */
import wordsUrl from './data/words.json?url';
import type { Word } from './types';

export interface Topic {
  id: string;
  name: string;
}

export let WORDS: readonly Word[] = [];
/** Topics in the order they first appear in words.json. */
export let TOPICS: readonly Topic[] = [];
export let TOPIC_IDS: readonly string[] = [];
export let WORD_BY_ID: ReadonlyMap<number, Word> = new Map();

export function setWords(raw: readonly Word[]): void {
  WORDS = raw;
  const seen = new Map<string, Topic>();
  for (const w of WORDS) if (!seen.has(w.topicId)) seen.set(w.topicId, { id: w.topicId, name: w.topic });
  TOPICS = [...seen.values()];
  TOPIC_IDS = TOPICS.map((t) => t.id);
  WORD_BY_ID = new Map(WORDS.map((w) => [w.id, w]));
}

export async function loadWords(): Promise<void> {
  const res = await fetch(wordsUrl);
  if (!res.ok) throw new Error(`words.json: ${res.status}`);
  setWords((await res.json()) as Word[]);
}
