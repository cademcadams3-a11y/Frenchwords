export type Gender = 'm' | 'f' | null;

/** One entry of src/data/words.json (read-only content). */
export interface Word {
  id: number;
  fr: string;
  en: string;
  topic: string;
  topicId: string;
  gender: Gender;
}

/** Per-word scheduling state. b = Leitner box (0 = new), d = due timestamp (ms). */
export interface Progress {
  b: number;
  d: number;
}

export type ProgressMap = Record<number, Progress>;

/** 1 = Again, 2 = Hard, 3 = Easy */
export type Rating = 1 | 2 | 3;

export type Direction = 'fr' | 'en' | 'mix';
export type Order = 'smart' | 'shuffle';
export type SessionSize = '10' | '20' | '50' | '100';

export interface Options {
  dir: Direction;
  size: SessionSize;
  order: Order;
  /** Selected topic ids. */
  cats: string[];
}

export type Theme = 'system' | 'light' | 'dark';
/** Most new words Smart review introduces per day. 'none' = no limit. */
export type NewLimit = '10' | '20' | '30' | '50' | 'none';

export interface Settings {
  /** Speak the French word automatically when it appears. */
  autoplay: boolean;
  newLimit: NewLimit;
  theme: Theme;
}

/** New words started today (first rating of a box-0 card), for the daily limit. */
export interface DailyNew {
  /** Local date, YYYY-MM-DD. */
  day: string;
  count: number;
}

export interface AppState {
  p: ProgressMap;
  o: Options;
  /** Ids of words marked "I already know this". Never shown in any session. Kept separate from `p`. */
  k: number[];
  s: Settings;
  n: DailyNew;
}
