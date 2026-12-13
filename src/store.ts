/**
 * Persistence: progress and options live in IndexedDB (via idb-keyval).
 * If IndexedDB is blocked, the app keeps working from memory and shows a warning.
 */
import { VOICE_TEST, WHISPER } from './variant';
import { createStore, get, set, type UseStore } from 'idb-keyval';
import { TOPICS, TOPIC_IDS, WORD_BY_ID } from './data';
import type {
  AppState,
  DailyNew,
  Direction,
  NewLimit,
  Options,
  Order,
  Progress,
  ProgressMap,
  SessionSize,
  Settings,
  SpeedBestKey,
  SpeedHistoryEntry,
  SpeedMode,
  SpeedPool,
  SpeedState,
  Theme,
} from './types';
import { MAX_BOX } from './srs';

const STATE_KEY = 'state.v1';

const DIRS: readonly Direction[] = ['fr', 'en', 'mix'];
const SIZES: readonly SessionSize[] = ['10', '20', '50', '100'];
const ORDERS: readonly Order[] = ['smart', 'shuffle'];
export const NEW_LIMITS: readonly NewLimit[] = ['10', '20', '30', '50', 'none'];
const THEMES: readonly Theme[] = ['system', 'light', 'dark'];

// ---------- Speed Round ----------

const SPEED_MODES: readonly SpeedMode[] = ['clock', 'death'];
const SPEED_POOLS: readonly SpeedPool[] = ['learning', 'all', 'missed'];
export const SPEED_HISTORY_MAX = 50;

export function defaultSpeed(): SpeedState {
  return { best: {}, missed: [], history: [], prefs: { sound: true, haptics: true, mode: 'clock', dir: 'fr', pool: 'learning' } };
}

const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** Keep only well-formed Speed Round data; anything odd falls back to the defaults. */
export function sanitizeSpeed(raw: unknown): SpeedState {
  const sp = defaultSpeed();
  if (!raw || typeof raw !== 'object') return sp;
  const r = raw as Record<string, unknown>;
  if (r.best && typeof r.best === 'object') {
    for (const [k, v] of Object.entries(r.best as Record<string, unknown>)) {
      const [mode, dir] = k.split(':');
      const e = v as Record<string, unknown> | null;
      if (SPEED_MODES.includes(mode as SpeedMode) && DIRS.includes(dir as Direction) && e && isCount(e.score) && isTime(e.date)) {
        sp.best[k as SpeedBestKey] = { score: e.score, date: e.date };
      }
    }
  }
  sp.missed = sanitizeKnown(r.missed);
  if (Array.isArray(r.history)) {
    sp.history = r.history
      .filter((h): h is SpeedHistoryEntry => {
        const e = h as Record<string, unknown> | null;
        return (
          !!e &&
          isTime(e.date) &&
          SPEED_MODES.includes(e.mode as SpeedMode) &&
          DIRS.includes(e.dir as Direction) &&
          isCount(e.score) &&
          isCount(e.correct) &&
          isCount(e.total) &&
          (e.correct as number) <= (e.total as number)
        );
      })
      .map(({ date, mode, dir, score, correct, total }) => ({ date, mode, dir, score, correct, total }))
      .slice(-SPEED_HISTORY_MAX);
  }
  const pr = (r.prefs ?? {}) as Record<string, unknown>;
  if (typeof pr.sound === 'boolean') sp.prefs.sound = pr.sound;
  if (typeof pr.haptics === 'boolean') sp.prefs.haptics = pr.haptics;
  if (SPEED_MODES.includes(pr.mode as SpeedMode)) sp.prefs.mode = pr.mode as SpeedMode;
  if (DIRS.includes(pr.dir as Direction)) sp.prefs.dir = pr.dir as Direction;
  if (SPEED_POOLS.includes(pr.pool as SpeedPool)) sp.prefs.pool = pr.pool as SpeedPool;
  return sp;
}

/**
 * A word answered wrong in a Speed Round: it joins the Missed pool, and if it was Mastered
 * it drops to box 2, due now. New and Learning words keep their schedule. Does not save.
 */
export function recordSpeedMiss(id: number, now: number): void {
  if (!state.sp.missed.includes(id)) state.sp.missed.push(id);
  const p = state.p[id];
  if (p && p.b >= 4) state.p[id] = { b: 2, d: now };
}

/** A word leaves the Missed pool (answered right in a later round, or rated Easy). Does not save. */
export function clearSpeedMiss(id: number): void {
  const i = state.sp.missed.indexOf(id);
  if (i >= 0) state.sp.missed.splice(i, 1);
}

/** Store a finished round. Returns true if it is a new best for that mode + direction. Does not save. */
export function recordSpeedResult(r: Omit<SpeedHistoryEntry, 'date'>, now: number): boolean {
  state.sp.history.push({ date: now, ...r });
  if (state.sp.history.length > SPEED_HISTORY_MAX) state.sp.history.splice(0, state.sp.history.length - SPEED_HISTORY_MAX);
  const key: SpeedBestKey = `${r.mode}:${r.dir}`;
  const prev = state.sp.best[key];
  if (r.score > 0 && (!prev || r.score > prev.score)) {
    state.sp.best[key] = { score: r.score, date: now };
    return true;
  }
  return false;
}

/** The best score for a mode across all directions, or null if never played. */
export function bestForMode(mode: SpeedMode): number | null {
  const scores = DIRS.map((d) => state.sp.best[`${mode}:${d}`]?.score).filter((v): v is number => v !== undefined);
  return scores.length ? Math.max(...scores) : null;
}

export function defaultSettings(): Settings {
  return { autoplay: false, newLimit: '20', theme: 'system', voice: VOICE_TEST };
}

/** Local calendar date as YYYY-MM-DD (the daily limit resets at local midnight). */
export function localDay(now: number): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function sanitizeSettings(raw: unknown): Settings {
  const s = defaultSettings();
  if (!raw || typeof raw !== 'object') return s;
  const r = raw as Record<string, unknown>;
  if (typeof r.autoplay === 'boolean') s.autoplay = r.autoplay;
  if (NEW_LIMITS.includes(r.newLimit as NewLimit)) s.newLimit = r.newLimit as NewLimit;
  if (THEMES.includes(r.theme as Theme)) s.theme = r.theme as Theme;
  if (typeof r.voice === 'boolean') s.voice = r.voice;
  return s;
}

export function sanitizeDaily(raw: unknown): DailyNew {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const ok = typeof r.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.day) && Number.isInteger(r.count) && (r.count as number) >= 0;
  return ok ? { day: r.day as string, count: r.count as number } : { day: '', count: 0 };
}

/** How many new words were started today. */
export function newToday(now: number): number {
  return state.n.day === localDay(now) ? state.n.count : 0;
}

/** Count one more new word started today. Does not save. */
export function countNewWord(now: number): void {
  const day = localDay(now);
  state.n = { day, count: (state.n.day === day ? state.n.count : 0) + 1 };
}

/** New words Smart review may still add today (Infinity with no limit). */
export function newLeftToday(now: number): number {
  const lim = state.s.newLimit;
  return lim === 'none' ? Infinity : Math.max(0, +lim - newToday(now));
}

export function defaultOptions(): Options {
  return { dir: 'fr', size: '20', order: 'smart', cats: TOPIC_IDS.slice() };
}

/** The live app state. Screens read and mutate this, then call save(). */
export const state: AppState = {
  p: {},
  o: defaultOptions(),
  k: [],
  s: defaultSettings(),
  n: { day: '', count: 0 },
  sp: defaultSpeed(),
};

// ---------- Known words ----------

export function knownSet(): Set<number> {
  return new Set(state.k);
}

export function isKnown(id: number): boolean {
  return state.k.includes(id);
}

/** Mark or unmark a word as Known. Does not save; call save() after. */
export function setKnown(id: number, on: boolean): void {
  const i = state.k.indexOf(id);
  if (on && i < 0) state.k.push(id);
  if (!on && i >= 0) state.k.splice(i, 1);
}

/** "Reset study progress": clears scheduling, keeps Known words. */
export function resetStudyProgress(): Promise<void> {
  state.p = {};
  state.n = { day: '', count: 0 };
  return save();
}

/** "Reset everything": clears scheduling, Known words and Speed Round scores and missed words. Options and settings are kept. */
export function resetEverything(): Promise<void> {
  state.p = {};
  state.k = [];
  state.n = { day: '', count: 0 };
  state.sp = { ...defaultSpeed(), prefs: state.sp.prefs };
  return save();
}

let db: UseStore | null = null;
let storageOk = true;
const warnListeners = new Set<() => void>();

export function isStorageOk(): boolean {
  return storageOk;
}

export function onStorageWarning(fn: () => void): void {
  warnListeners.add(fn);
}

function markStorageBroken(): void {
  if (!storageOk) return;
  storageOk = false;
  warnListeners.forEach((fn) => fn());
}

function isProgress(v: unknown): v is Progress {
  if (!v || typeof v !== 'object') return false;
  const { b, d } = v as Record<string, unknown>;
  return Number.isInteger(b) && (b as number) >= 0 && (b as number) <= MAX_BOX && typeof d === 'number' && Number.isFinite(d);
}

/** Keep only well-formed progress entries. */
export function sanitizeProgress(raw: unknown): ProgressMap {
  const out: ProgressMap = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const id = Number(k);
    if (Number.isInteger(id) && isProgress(v)) out[id] = { b: v.b, d: v.d };
  }
  return out;
}

/** Keep only ids of real words, without duplicates. */
export function sanitizeKnown(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw)].filter((id): id is number => Number.isInteger(id) && WORD_BY_ID.has(id as number));
}

/** Merge stored options over defaults, dropping anything unrecognised. */
export function sanitizeOptions(raw: unknown): Options {
  const o = defaultOptions();
  if (!raw || typeof raw !== 'object') return o;
  const r = raw as Record<string, unknown>;
  if (DIRS.includes(r.dir as Direction)) o.dir = r.dir as Direction;
  if (SIZES.includes(r.size as SessionSize)) o.size = r.size as SessionSize;
  if (ORDERS.includes(r.order as Order)) o.order = r.order as Order;
  if (Array.isArray(r.cats)) o.cats = TOPIC_IDS.filter((id) => (r.cats as unknown[]).includes(id));
  return o;
}

/** The prototype's localStorage key. Read once as a migration source, never written. */
export const LEGACY_KEY = 'fr1000.v1';

/**
 * Convert the prototype's saved state (localStorage `fr1000.v1`) to the app's format.
 * The prototype numbered words 0..999 in words.json order (id = index + 1 here) and
 * stored topics by name. Returns null if there is nothing usable.
 */
export function migrateLegacy(raw: string | null): AppState | null {
  if (!raw) return null;
  let old: unknown;
  try {
    old = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!old || typeof old !== 'object') return null;
  const { p, o } = old as { p?: unknown; o?: unknown };
  const shifted: Record<string, unknown> = {};
  if (p && typeof p === 'object') {
    for (const [k, v] of Object.entries(p as Record<string, unknown>)) {
      const i = Number(k);
      if (Number.isInteger(i) && WORD_BY_ID.has(i + 1)) shifted[i + 1] = v;
    }
  }
  const opts = o && typeof o === 'object' ? { ...(o as Record<string, unknown>) } : {};
  if (Array.isArray(opts.cats)) {
    const names = opts.cats as unknown[];
    opts.cats = TOPICS.filter((t) => names.includes(t.name)).map((t) => t.id);
  }
  return { p: sanitizeProgress(shifted), o: sanitizeOptions(opts), k: [], s: defaultSettings(), n: { day: '', count: 0 }, sp: defaultSpeed() };
}

function readLegacy(): string | null {
  if (VOICE_TEST) return null; // the test copy starts fresh
  try {
    return localStorage.getItem(LEGACY_KEY);
  } catch {
    return null;
  }
}

export async function loadState(): Promise<void> {
  state.o = defaultOptions(); // topics are known only once words have loaded
  try {
    db = createStore(WHISPER ? 'french1000-whispertest' : VOICE_TEST ? 'french1000-voicetest' : 'french1000', 'kv');
    const saved = await get<Partial<AppState>>(STATE_KEY, db);
    if (saved) {
      state.p = sanitizeProgress(saved.p);
      state.o = sanitizeOptions(saved.o);
      state.k = sanitizeKnown(saved.k);
      state.s = sanitizeSettings(saved.s);
      state.n = sanitizeDaily(saved.n);
      state.sp = sanitizeSpeed(saved.sp);
    } else {
      const migrated = migrateLegacy(readLegacy());
      if (migrated) {
        Object.assign(state, migrated);
        await save();
      }
    }
  } catch {
    db = null;
    markStorageBroken();
  }
}

/** Ask the browser not to evict our data under storage pressure. Safe to call every launch. */
export async function requestPersistence(): Promise<void> {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    /* not supported: nothing to do */
  }
}

// ---------- Backup (export / import) ----------

export const BACKUP_APP = 'french-1000';
export const BACKUP_VERSION = 1;

export interface Backup {
  app: typeof BACKUP_APP;
  version: number;
  exportedAt: string;
  p: ProgressMap;
  k: number[];
  o: Options;
  s: Settings;
  n: DailyNew;
  sp: SpeedState;
}

export function makeBackup(s: AppState, now = new Date()): Backup {
  return { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: now.toISOString(), p: s.p, k: s.k, o: s.o, s: s.s, n: s.n, sp: s.sp };
}

export class BackupError extends Error {}

/**
 * Read a backup file's text and check it. Throws BackupError with a short, friendly message
 * if it isn't a French 1000 backup or contains anything malformed.
 */
export function parseBackup(text: string): AppState {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BackupError("This file isn't a French 1000 backup.");
  }
  if (!data || typeof data !== 'object' || (data as { app?: unknown }).app !== BACKUP_APP) {
    throw new BackupError("This file isn't a French 1000 backup.");
  }
  const d = data as Record<string, unknown>;
  if (typeof d.version !== 'number' || d.version > BACKUP_VERSION) {
    throw new BackupError('This backup is from a newer version of the app.');
  }
  if (!d.p || typeof d.p !== 'object' || Array.isArray(d.p) || !Array.isArray(d.k)) {
    throw new BackupError('This backup is damaged.');
  }
  const p = sanitizeProgress(d.p);
  const k = sanitizeKnown(d.k);
  if (Object.keys(p).length !== Object.keys(d.p).length || k.length !== d.k.length) {
    throw new BackupError('This backup is damaged.');
  }
  // Speed Round data is optional (older backups don't have it), but if present it must be well formed.
  let sp = defaultSpeed();
  if (d.sp !== undefined) {
    const raw = d.sp as Record<string, unknown> | null;
    sp = sanitizeSpeed(raw);
    const missedOk = !raw || raw.missed === undefined || (Array.isArray(raw.missed) && raw.missed.length === sp.missed.length);
    const bestOk = !raw?.best || Object.keys(raw.best as object).length === Object.keys(sp.best).length;
    if (!raw || typeof raw !== 'object' || !missedOk || !bestOk) throw new BackupError('This backup is damaged.');
  }
  // Settings and the daily count are optional: backups from before Phase 4 don't have them.
  return { p, k, o: sanitizeOptions(d.o), s: sanitizeSettings(d.s), n: sanitizeDaily(d.n), sp };
}

/** Replace all progress with a parsed backup and save it. */
export function restoreBackup(s: AppState): Promise<void> {
  state.p = s.p;
  state.k = s.k;
  state.o = s.o;
  state.s = s.s;
  state.n = s.n;
  state.sp = s.sp;
  return save();
}

let writeChain: Promise<void> = Promise.resolve();

/** Persist a snapshot of the current state. Writes are serialised so the latest always wins. */
export function save(): Promise<void> {
  if (!db) return writeChain;
  const snapshot: AppState = structuredClone(state);
  const store = db;
  writeChain = writeChain.then(() => set(STATE_KEY, snapshot, store)).catch(() => markStorageBroken());
  return writeChain;
}
