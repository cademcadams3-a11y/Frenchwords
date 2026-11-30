import raw from './data/words.json';
import type { Word } from './types';

export const WORDS: readonly Word[] = raw as Word[];

export interface Topic {
  id: string;
  name: string;
}

/** Topics in the order they first appear in words.json. */
export const TOPICS: readonly Topic[] = (() => {
  const seen = new Map<string, Topic>();
  for (const w of WORDS) if (!seen.has(w.topicId)) seen.set(w.topicId, { id: w.topicId, name: w.topic });
  return [...seen.values()];
})();

export const TOPIC_IDS: readonly string[] = TOPICS.map((t) => t.id);

export const WORD_BY_ID: ReadonlyMap<number, Word> = new Map(WORDS.map((w) => [w.id, w]));
