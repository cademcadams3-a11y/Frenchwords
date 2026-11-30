/**
 * Persistence: progress and options live in IndexedDB (via idb-keyval).
 * If IndexedDB is blocked, the app keeps working from memory and shows a warning.
 */
import { createStore, get, set, type UseStore } from 'idb-keyval';
import { TOPIC_IDS, WORD_BY_ID } from './data';
import type { AppState, Direction, Options, Order, Progress, ProgressMap, SessionSize } from './types';
import { MAX_BOX } from './srs';

const STATE_KEY = 'state.v1';

const DIRS: readonly Direction[] = ['fr', 'en', 'mix'];
const SIZES: readonly SessionSize[] = ['10', '20', '50', '100'];
const ORDERS: readonly Order[] = ['smart', 'shuffle'];

export function defaultOptions(): Options {
  return { dir: 'fr', size: '20', order: 'smart', cats: TOPIC_IDS.slice() };
}

/** The live app state. Screens read and mutate this, then call save(). */
export const state: AppState = { p: {}, o: defaultOptions(), k: [] };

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
  return save();
}

/** "Reset everything": clears scheduling and Known words. Session options are kept. */
export function resetEverything(): Promise<void> {
  state.p = {};
  state.k = [];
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

export async function loadState(): Promise<void> {
  try {
    db = createStore('french1000', 'kv');
    const saved = await get<Partial<AppState>>(STATE_KEY, db);
    if (saved) {
      state.p = sanitizeProgress(saved.p);
      state.o = sanitizeOptions(saved.o);
      state.k = sanitizeKnown(saved.k);
    }
  } catch {
    db = null;
    markStorageBroken();
  }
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
