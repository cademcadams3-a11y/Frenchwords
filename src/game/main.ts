/**
 * French 1000 Speed: a voice-only game. One tap starts it; then English words appear and you say
 * each one in French. The microphone stays on for the whole game, and a word only moves on when
 * the Whisper voice check (the same one the main app uses) hears it right.
 * No options: every word, every topic, English → French. Audio never leaves the phone.
 */
import { logWarn, reportError } from './sentry'; // first, so it catches errors from the start
import './game.css';
import { createStore, get, set } from 'idb-keyval';
import { WORDS, WORD_BY_ID, loadWords } from '../data';
import type { Word } from '../types';
import { buzz, play, unlockAudio } from '../speed/sfx';
import { Mic, type Utterance } from '../voice/mic';
import { matchesLoose, rivalsFor, spokenForms } from '../voice/match';
import { cleanTranscript, loadVoice, MODEL_MB, onVoiceStatus, setVoiceBase, voiceLoadPct, voiceStatus, voiceSupported, type Checker } from '../voice/whisper';
import { AVATAR_SVG, ICON, popShield, setEffect, setPose } from './avatar';
import { KEY_PREFIX, bestScore, cleanCode, cleanEmail, parseSignInKey, parseSignInLink, readLanding, type GameRecord } from './merge';
import { cloudConfigured, deleteAccount, initSync, localGames, onSyncError, onSyncStatus, onSyncedData, recordGame, sendCode, signOut, syncNow, verifyCode, type SyncStatus } from './sync';
import {
  CLOCK_MS,
  FLAME_WORDS,
  FREEZE_MS,
  TRIES,
  averageMs,
  buildDeck,
  correct,
  miss,
  multiplier,
  newGame,
  nextMissed,
  nextPowerUp,
  tick,
  type Game,
  type GameEvent,
} from './rules';

// The game lives in speed/; the voice model and runtime are at the app's root.
setVoiceBase(new URL('../', document.baseURI).href);

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const store = createStore('french1000-speed', 'kv');

/* ---------- Saved between games (on this device only) ---------- */
let best = 0;
let lastMissed: number[] = [];

/* ---------- Avatars ---------- */
function mountAvatar(slot: string): SVGSVGElement {
  $(slot).innerHTML = AVATAR_SVG;
  return $(slot).querySelector('svg')!;
}
const avWelcome = mountAvatar('welcomeAvatar');
const avCount = mountAvatar('countAvatar');
const avPlay = mountAvatar('playAvatar');
const avOver = mountAvatar('overAvatar');
setPose(avWelcome, 'cheer');
setEffect(avWelcome, 'flame', true);
setPose(avCount, 'ready');
document.querySelector('.b-flame')!.innerHTML = ICON.flame;
document.querySelector('.b-freeze')!.innerHTML = ICON.freeze;
document.querySelector('.b-shield')!.innerHTML = ICON.shield;
$('streakIco').innerHTML = ICON.flame;
$('micNote').innerHTML = `${ICON.mic}Mic stays on`;

/* ---------- Screens ---------- */
type ScreenId = 'welcome' | 'count' | 'play' | 'over';
let screen: ScreenId = 'welcome';
function show(id: ScreenId): void {
  screen = id;
  for (const s of ['welcome', 'count', 'play', 'over'] as const) $(s).hidden = s !== id;
  window.scrollTo(0, 0);
}

/* ---------- Voice readiness ---------- */
let checker: Checker | null = null;
const startSub = $('startSub');

function voiceLine(): void {
  if (screen !== 'welcome') return;
  const welcome = $('welcome');
  startSub.classList.remove('warn');
  if (!voiceSupported()) {
    welcome.classList.add('loading');
    startSub.classList.add('warn');
    startSub.textContent = "This browser can't use the microphone here. Try Safari or Chrome.";
    return;
  }
  const s = voiceStatus();
  welcome.classList.toggle('loading', s !== 'ready');
  if (s === 'ready') startSub.textContent = micError ?? 'Mic on. Say each word in French.';
  else if (s === 'loading')
    startSub.textContent = `Getting the voice ready… ${voiceLoadPct()}%${voiceLoadPct() < 100 && !cachedModel ? ` (first time only, ${MODEL_MB} MB)` : ''}`;
  else if (s === 'error') {
    startSub.classList.add('warn');
    startSub.textContent = navigator.onLine
      ? "Couldn't load the voice. Tap to try again."
      : 'Connect to the internet once to download the voice, then it works offline.';
  } else startSub.textContent = 'Tap to get the voice ready.';
  if (micError) startSub.classList.add('warn');
}
onVoiceStatus(() => {
  voiceLine();
  if (screen === 'count') countWaitLine();
});

let cachedModel = false;
async function prepareVoice(): Promise<Checker | null> {
  if (!voiceSupported()) return null;
  try {
    checker = await loadVoice();
    return checker;
  } catch (e) {
    logWarn('Voice failed to load', { online: navigator.onLine, reason: e instanceof Error ? e.message.slice(0, 120) : 'unknown' });
    return null;
  }
}

/* ---------- Mic ---------- */
let micError: string | null = null;
const levels = [...$('levels').children] as HTMLElement[];
const mic = new Mic({
  onSpeechStart: () => {
    if (phase === 'listen') setMic('hearing');
  },
  onUtterance: (u) => onUtterance(u),
  onLevel: (l) => {
    if (screen !== 'play') return;
    levels.forEach((bar, i) => {
      const shape = [0.35, 0.7, 1, 0.55, 0.85, 0.45, 0.25][i]!;
      bar.style.height = `${6 + Math.round(34 * l * shape)}px`;
    });
  },
});

async function openMic(): Promise<boolean> {
  try {
    await mic.start();
    micError = null;
    return true;
  } catch (e) {
    const name = (e as { name?: string }).name;
    logWarn('Microphone unavailable', { reason: name ?? 'unknown' });
    micError =
      name === 'NotAllowedError' || name === 'SecurityError'
        ? 'The microphone is blocked. Allow it for this site in Settings, then tap to try again.'
        : "Couldn't start the microphone. Tap to try again.";
    return false;
  }
}

/* ---------- Welcome → countdown ---------- */
let starting = false;
async function begin(): Promise<void> {
  if (starting) return;
  starting = true;
  try {
    unlockAudio();
    if (!voiceSupported()) return;
    // Start the voice load (if it isn't already) and the mic together, inside the tap.
    const ready = prepareVoice();
    if (!(await openMic())) {
      show('welcome');
      voiceLine();
      return;
    }
    show('count');
    countWaitLine();
    const c = await ready;
    if (!c) {
      mic.stop();
      show('welcome');
      voiceLine();
      return;
    }
    await countdown();
    startGame();
  } finally {
    starting = false;
  }
}

function countWaitLine(): void {
  if (voiceStatus() === 'ready') return;
  $('countNum').textContent = '…';
  $('countTitle').textContent = 'Getting the voice ready';
  $('countSub').textContent = `${voiceLoadPct()}%${cachedModel ? '' : ` · first time only (${MODEL_MB} MB)`}`;
}

async function countdown(): Promise<void> {
  $('countTitle').textContent = 'Get your voice ready';
  $('countSub').textContent = "You'll see English. Say it in French.";
  mic.paused = true;
  const sweep = $('countSweep');
  for (const n of [3, 2, 1]) {
    const num = $('countNum');
    num.textContent = String(n);
    num.classList.remove('bump');
    void num.offsetWidth;
    num.classList.add('bump');
    sweep.classList.remove('run');
    void sweep.getBoundingClientRect();
    sweep.classList.add('run');
    play('countdown');
    await wait(800);
  }
  play('go');
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/* ---------- The game ---------- */
type Phase = 'off' | 'listen' | 'check' | 'right' | 'paused';
let phase: Phase = 'off';
let g: Game = newGame();
let deck: number[] = [];
let pos = 0;
let word: Word | null = null;
let shownAt = 0;
let rivals: string[] = [];
/** Bumped for every new word, so a slow check for an old word is ignored. */
let wordGen = 0;
let queued: Utterance | null = null;
let firstTry = new Set<number>();
let lastFrame = 0;
let raf = 0;

function startGame(): void {
  g = newGame();
  firstTry = new Set();
  deck = buildDeck(WORDS.map((w) => w.id), lastMissed);
  pos = 0;
  show('play');
  setEffect(avPlay, 'flame', false);
  setEffect(avPlay, 'freeze', false);
  setEffect(avPlay, 'shield', false);
  renderTop();
  renderBanners();
  nextWord();
  lastFrame = performance.now();
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(frame);
}

function nextWord(): void {
  if (pos >= deck.length) {
    deck = buildDeck(WORDS.map((w) => w.id), []);
    pos = 0;
  }
  word = WORD_BY_ID.get(deck[pos++]!)!;
  wordGen++;
  queued = null;
  rivals = rivalsFor(word, WORDS);
  shownAt = performance.now();
  const card = $('card');
  card.className = 'card enter';
  if (g.freezeMs > 0) card.classList.add('freeze');
  $('wordNo').textContent = `Word ${pos}`;
  $('topic').textContent = word.topic;
  const en = englishFor(word);
  $('en').textContent = en;
  $('en').classList.toggle('long', en.length > 16);
  $('fr').hidden = true;
  $('sub').textContent = 'Say it in French';
  renderTries();
  phase = 'listen';
  mic.paused = false;
  setMic('listen');
  setPose(avPlay, 'run');
}

/** English prompt: nouns get "the", so "window" reads "the window". */
function englishFor(w: Pick<Word, 'en' | 'gender'>): string {
  if (!w.gender || /^(the|a|an) /i.test(w.en)) return w.en;
  return `the ${w.en}`;
}

/** French as shown: without the list's (m)/(f) markers. */
function frenchShown(fr: string): string {
  return fr.replace(/\s*\((m|f|m\/f)\)/g, '').replace(/\s+/g, ' ').trim();
}

function setMic(state: 'listen' | 'hearing' | 'check' | 'off'): void {
  const orb = $('orb');
  orb.className = `orb ${state === 'listen' ? '' : state === 'hearing' ? 'hearing' : state === 'check' ? 'checking' : 'off'}`;
  $('micTxt').textContent =
    state === 'check' ? 'Checking…' : state === 'hearing' ? 'Hearing you…' : state === 'off' ? '' : 'Listening…';
}

function onUtterance(u: Utterance): void {
  if (screen !== 'play') return;
  if (phase === 'check') {
    queued = u; // keep the latest; it's checked when the current check ends
    return;
  }
  if (phase !== 'listen') return;
  void checkUtterance(u);
}

async function checkUtterance(u: Utterance): Promise<void> {
  if (!checker || !word) return;
  const w = word;
  const gen = wordGen;
  phase = 'check';
  setMic('check');
  let heard = '';
  let ok = false;
  try {
    const r = await checker(u.audio, spokenForms(w.fr), rivals, w.fr);
    heard = r.accepted ?? cleanTranscript(r.text);
    ok = !!r.accepted || matchesLoose(heard, w);
    console.info('[voice]', JSON.stringify({ word: w.fr, heard: r.text, accepted: ok, ms: r.ms }));
  } catch (e) {
    console.error('[voice]', e);
    reportError(e, 'voice-check');
  }
  // (Phase may have changed while the check ran.)
  const now = phase as Phase;
  if (gen !== wordGen || screen !== 'play' || now === 'paused' || now === 'off') return;
  if (ok) return onRight(w, u);
  phase = 'listen';
  setMic('listen');
  if (!heard.trim()) {
    $('sub').textContent = "Didn't catch that. Say it again";
  } else onWrong(w, heard);
  const q = queued;
  queued = null;
  if (q && q.startedAt > u.startedAt) void checkUtterance(q);
}

function onRight(w: Word, u: Utterance): void {
  phase = 'right';
  mic.paused = true;
  queued = null;
  const wasShown = g.revealed;
  const answerMs = Math.max(0, u.startedAt - shownAt);
  if (!wasShown && g.tries === 0) firstTry.add(w.id);
  const r = correct(g, answerMs);
  const card = $('card');
  card.className = 'card right';
  $('fr').hidden = false;
  $('fr').textContent = frenchShown(w.fr);
  $('fr').className = `fr${w.gender ? ` g-${w.gender}` : ''}`;
  $('sub').textContent = wasShown ? 'Got it. Keep going' : `Correct · ${(answerMs / 1000).toFixed(1)} s`;
  setMic('off');
  setPose(avPlay, 'cheer');
  play('correct');
  buzz(30);
  if (r.points) {
    const parts = [`${r.fast ? '+50 fast' : ''}`, multiplier(g.streak) > 1 ? `×${multiplier(g.streak)} streak` : '', flameWasOn ? '×2 flame' : '']
      .filter(Boolean)
      .join(' · ');
    showPop(`+${r.points.toLocaleString()}`, `${parts ? `${parts} · ` : ''}+1 s`);
    plusSecond();
  }
  handleEvents(r.events);
  renderTop();
  renderBanners();
  setTimeout(() => {
    if (phase === 'right' && screen === 'play') nextWord();
  }, r.events.length ? 1300 : 900);
}
/** Whether Streak Flame was doubling the word just scored (for the points note). */
let flameWasOn = false;

function onWrong(w: Word, heard: string): void {
  const events = miss(g, w.id);
  const card = $('card');
  card.className = 'card';
  void card.offsetWidth;
  card.classList.add(g.revealed ? 'shown' : 'wrong');
  if (g.freezeMs > 0) card.classList.add('freeze');
  renderTries();
  play('wrong');
  buzz([40, 40, 40]);
  setPose(avPlay, 'stumble');
  setTimeout(() => {
    if (phase === 'listen' || phase === 'check') setPose(avPlay, 'run');
  }, 650);
  if (g.revealed) {
    $('fr').hidden = false;
    $('fr').textContent = frenchShown(w.fr);
    $('fr').className = `fr${w.gender ? ` g-${w.gender}` : ''}`;
    $('sub').textContent = 'Say it to keep going. No points.';
  } else {
    $('sub').textContent = `Heard “${heard}”. ${events.includes('shieldUsed') ? 'Shield saved your streak!' : 'Try again'}`;
  }
  handleEvents(events);
  renderTop();
  renderBanners();
}

function handleEvents(events: GameEvent[]): void {
  for (const e of events) {
    if (e === 'flame' || e === 'freeze' || e === 'shield' || e === 'multiplier') {
      play('multiplier');
      buzz([20, 30, 20]);
    }
    if (e === 'multiplier') {
      const m = $('mult');
      m.classList.remove('bump');
      void m.offsetWidth;
      m.classList.add('bump');
    }
    if (e === 'shieldUsed') popShield(avPlay);
  }
}

function showPop(big: string, small: string): void {
  const p = $('pop');
  p.innerHTML = `${big}<small>${small}</small>`;
  p.classList.remove('show');
  void p.offsetWidth;
  p.classList.add('show');
}

function plusSecond(): void {
  const c = $('clock');
  c.classList.remove('plus');
  void c.offsetWidth;
  c.classList.add('plus');
}

function renderTries(): void {
  const dots = [...$('tries').children];
  dots.forEach((d, i) => d.classList.toggle('used', i < g.tries));
  $('tries').setAttribute('aria-label', `Try ${Math.min(g.tries + 1, TRIES)} of ${TRIES}`);
}

function renderTop(): void {
  $('score').textContent = g.score.toLocaleString();
  $('streak').textContent = String(g.streak);
  const m = multiplier(g.streak);
  $('mult').hidden = m === 1;
  $('mult').textContent = `×${m}`;
  $('streak').parentElement!.classList.toggle('hot', g.flameLeft > 0 || g.streak >= 3);
  flameWasOn = g.flameLeft > 0;
}

let bannerKey = '';
function renderBanners(): void {
  const flame = g.flameLeft > 0;
  const freeze = g.freezeMs > 0;
  const key = `${flame}|${freeze}|${g.shield}|${g.flameLeft}|${g.streak}`;
  // Runner effects.
  setEffect(avPlay, 'flame', flame && !freeze);
  setEffect(avPlay, 'freeze', freeze);
  setEffect(avPlay, 'shield', g.shield);
  avPlay.style.setProperty('--flame', String(0.55 + 0.45 * (g.flameLeft / FLAME_WORDS)));
  const wrap = $('playAvatarWrap');
  wrap.classList.toggle('flame', flame && !freeze);
  wrap.classList.toggle('freeze', freeze);
  $('play').classList.toggle('freezing', freeze);
  $('clock').classList.toggle('frozen', freeze);
  if (key === bannerKey) return;
  bannerKey = key;
  const out: string[] = [];
  if (freeze)
    out.push(`<div class="banner bn-freeze">${ICON.freeze}<div class="grow">TIME FREEZE · clock stopped<div class="bar"><i id="freezeBar"></i></div></div></div>`);
  if (flame)
    out.push(`<div class="banner bn-flame">${ICON.flame}<span class="grow">STREAK FLAME · double points</span><small>${g.flameLeft} left</small></div>`);
  if (g.shield) out.push(`<div class="banner bn-shield">${ICON.shield}<span class="grow">SHIELD · your next miss is free</span></div>`);
  if (!out.length) {
    const n = nextPowerUp(g.streak);
    const name = n.kind === 'freeze' ? 'Time Freeze' : 'Streak Flame';
    const pct = ((5 - n.left) / 5) * 100;
    out.push(`<div class="next k-${n.kind}"><div class="grow">${n.left} more in a row for ${name}<div class="bar"><i style="width:${pct}%"></i></div></div></div>`);
  }
  $('banners').innerHTML = out.join('');
}

function frame(now: number): void {
  const dt = Math.min(250, now - lastFrame);
  lastFrame = now;
  if (screen !== 'play') return;
  if (phase !== 'paused') {
    const wasFrozen = g.freezeMs > 0;
    const over = tick(g, dt);
    if (wasFrozen !== g.freezeMs > 0) {
      renderBanners();
      if (g.freezeMs <= 0) $('card').classList.remove('freeze');
    }
    const bar = document.getElementById('freezeBar');
    if (bar) bar.style.width = `${(g.freezeMs / FREEZE_MS) * 100}%`;
    renderClock();
    if (over) {
      void endGame();
      return;
    }
  }
  raf = requestAnimationFrame(frame);
}

function renderClock(): void {
  const s = Math.ceil(g.clockMs / 1000);
  $('clockTxt').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const frac = Math.min(1, g.clockMs / CLOCK_MS);
  $('clockSweep').style.strokeDashoffset = String(207.3 * (1 - frac));
  $('clock').classList.toggle('low', g.clockMs <= 10_000 && g.freezeMs <= 0);
}

/* ---------- Time's up ---------- */
let overAt = 0;
async function endGame(): Promise<void> {
  phase = 'off';
  mic.stop();
  cancelAnimationFrame(raf);
  play('gameover');
  buzz([60, 60, 120]);
  const newBest = g.score > best && g.score > 0;
  if (newBest) best = g.score;
  lastMissed = nextMissed(lastMissed, g, firstTry);
  void set('best', best, store).catch(() => {});
  const rec: GameRecord = {
    id: crypto.randomUUID(),
    played_at: new Date().toISOString(),
    score: g.score,
    said: g.said,
    best_streak: g.bestStreak,
    avg_ms: Math.round(averageMs(g)),
    powerups: { ...g.earned },
    missed: [...g.missed],
    app_version: __APP_VERSION__,
  };
  // Saved on the phone first; sent to the account (if signed in) once that's done.
  void set('missed', lastMissed, store)
    .then(() => recordGame(rec))
    .then(() => syncNow())
    .catch((e) => reportError(e, 'save-game'));
  $('best').textContent = best.toLocaleString();

  $('final').textContent = g.score.toLocaleString();
  $('newBest').hidden = !newBest;
  setPose(avOver, newBest ? 'cheer' : 'idle');
  setEffect(avOver, 'flame', newBest);
  $('stSaid').textContent = String(g.said);
  $('stStreak').textContent = String(g.bestStreak);
  $('stAvg').textContent = g.said ? `${(averageMs(g) / 1000).toFixed(1)} s` : '–';
  const pw = (['flame', 'shield', 'freeze'] as const)
    .filter((k) => g.earned[k])
    .map((k) => `<span class="c-${k}">${ICON[k]}${g.earned[k] > 1 ? `×${g.earned[k]}` : ''}</span>`)
    .join('');
  $('stPower').innerHTML = pw || '<span class="none">0</span>';
  const missed = g.missed.map((id) => WORD_BY_ID.get(id)).filter((w): w is Word => !!w).slice(0, 5);
  $('practise').hidden = !missed.length;
  $('practiseList').innerHTML = missed
    .map((w) => `<li><span class="${w.gender ? `g-${w.gender}` : ''}">${esc(frenchShown(w.fr))}</span><span>${esc(w.en)}</span></li>`)
    .join('');
  show('over');
  overAt = performance.now();
  const again = $('over').querySelector('.again')!;
  again.classList.add('wait');
  setTimeout(() => again.classList.remove('wait'), 1200);
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

/* ---------- Account: back up and sync ---------- */
const acct = $('acct');
let acctEmail = '';
let lastStatus: SyncStatus | null = null;
let acctOpener: HTMLElement | null = null;

function ago(at: number): string {
  const s = Math.round((Date.now() - at) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

function statusText(st: SyncStatus): string {
  const wait = st.pending ? ` ${st.pending} game${st.pending > 1 ? 's' : ''} waiting.` : '';
  switch (st.state) {
    case 'syncing': return 'Syncing…';
    case 'ok': return `Synced ${ago(st.at)}.${wait}`;
    case 'offline': return `Offline. Games are saved here and sync when you're back online.${wait}`;
    case 'error': return `Couldn't sync just now. Your games are safe here; it'll try again.${wait}`;
    default: return wait.trim() || 'Ready.';
  }
}

function renderAccount(st: SyncStatus): void {
  lastStatus = st;
  const on = st.state !== 'off';
  const btn = $('acctBtn');
  btn.classList.toggle('on', on && (st.state === 'ok' || st.state === 'idle' || st.state === 'syncing'));
  btn.classList.toggle('wait', on && st.state === 'offline');
  btn.classList.toggle('bad', on && st.state === 'error');
  $('acctBtnTxt').textContent = !on ? 'Back up' : st.state === 'syncing' ? 'Syncing…' : st.state === 'ok' ? 'Synced' : 'Account';
  btn.setAttribute('aria-label', on ? `Account: ${statusText(st)}` : 'Back up and sync your games');
  const deleting = on && !$('acctDel').hidden;
  $('acctOut').hidden = on;
  $('acctIn').hidden = !on || deleting;
  if (!on) $('acctDel').hidden = true;
  $('acctWho').textContent = st.email || 'your account';
  $('acctState').textContent = statusText(st);
  ($('syncNow') as HTMLButtonElement).disabled = st.state === 'syncing';
  const line = $('syncLine');
  line.hidden = !on;
  line.classList.toggle('ok', st.state === 'ok' && !st.pending);
  line.textContent = st.state === 'ok' && !st.pending ? 'Saved to your account' : statusText(st);
}

function openAccount(e: Event): void {
  e.stopPropagation();
  acctOpener = e.currentTarget as HTMLElement;
  $('acctErr').textContent = '';
  acct.hidden = false;
  const first = lastStatus?.state === 'off' ? ($('codeNote').textContent ? $('acctCode') : $('acctEmail')) : $('acctClose');
  first.focus();
}
function closeAccount(): void {
  acct.hidden = true;
  acctOpener?.focus();
}

function signInError(e: unknown, step: string): string {
  const err = e as { message?: string; status?: number; code?: string; name?: string };
  const msg = err?.message ?? '';
  const code = err?.code ?? '';
  // For crash reports: the kind of failure only, never the email or the key.
  if (navigator.onLine) logWarn('Sign-in failed', { step, status: err?.status ?? 0, code, name: err?.name ?? '', message: msg.slice(0, 120) });
  if (!navigator.onLine) return "You're offline. Connect to the internet to sign in.";
  if (err?.status === 429 || /rate.?limit|too many|seconds/i.test(msg + code)) return 'Too many tries. Wait a few minutes, then try again.';
  if (/refresh_token|session_not_found|already used|not found/i.test(msg + code)) return 'That key was already used or has expired. Ask for a new email.';
  if (/expired|invalid|otp/i.test(msg + code)) return "That didn't work: it may be used up or expired. Ask for a new email.";
  return `Something went wrong (${code || err?.status || err?.name || 'unknown'}). Check your connection and try again.`;
}

async function busy(btn: HTMLButtonElement, label: string, work: () => Promise<void>): Promise<void> {
  const was = btn.textContent;
  btn.disabled = true;
  btn.textContent = label;
  try {
    await work();
  } finally {
    btn.disabled = false;
    btn.textContent = was;
  }
}

if (cloudConfigured) {
  $('acctBtn').hidden = false;
  $('acctBtn').addEventListener('click', openAccount);
  $('acctBtn').addEventListener('keydown', (e) => e.stopPropagation()); // Enter/Space opens this, not a game
  // Taps inside the sheet must not start a game underneath.
  acct.addEventListener('click', (e) => {
    e.stopPropagation();
    if (e.target === acct) closeAccount();
  });
  acct.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') closeAccount();
  });
  $('acctClose').addEventListener('click', closeAccount);

  $('emailForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const email = cleanEmail(($('acctEmail') as HTMLInputElement).value);
    if (!email) {
      $('acctErr').textContent = 'Type your email address.';
      return;
    }
    $('acctErr').textContent = '';
    void busy($('emailForm').querySelector('button')!, 'Sending…', async () => {
      try {
        await sendCode(email);
        acctEmail = email;
        $('codeNote').textContent = `Sent to ${email}. Tap the link in that email.`;
        ($('acctCode') as HTMLInputElement).value = '';
      } catch (err) {
        $('acctErr').textContent = signInError(err, 'send');
      }
    });
  });

  $('codeForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const typed = ($('acctCode') as HTMLInputElement).value;
    const key = parseSignInKey(typed);
    const link = key ? null : parseSignInLink(typed, import.meta.env.VITE_SUPABASE_URL!);
    const code = key || link ? null : cleanCode(typed);
    const proof = key ? { key } : (link ?? (code ? { code } : null));
    if (!proof) {
      $('acctErr').textContent = /https?:/.test(typed)
        ? "That's a link. Tap it in the email instead: it opens a page with the sign-in key to paste here."
        : 'Paste the sign-in key (it starts with F1000-).';
      return;
    }
    $('acctErr').textContent = '';
    void busy($('codeForm').querySelector('button')!, 'Signing in…', async () => {
      try {
        await verifyCode(acctEmail || cleanEmail(($('acctEmail') as HTMLInputElement).value) || '', proof);
        $('codeNote').textContent = '';
        ($('acctCode') as HTMLInputElement).value = '';
        $('acctClose').focus();
      } catch (err) {
        $('acctErr').textContent = signInError(err, key ? 'key' : link ? 'link' : 'code');
      }
    });
  });

  $('syncNow').addEventListener('click', () => void syncNow());
  $('signOut').addEventListener('click', () => {
    void signOut().then(() => {
      $('acctErr').textContent = '';
      $('acctEmail').focus();
    });
  });

  $('delAsk').addEventListener('click', () => {
    $('acctErr').textContent = '';
    $('acctIn').hidden = true;
    $('acctDel').hidden = false;
    $('delNo').focus();
  });
  $('delNo').addEventListener('click', () => {
    $('acctDel').hidden = true;
    $('acctIn').hidden = false;
    $('delAsk').focus();
  });
  $('delYes').addEventListener('click', () => {
    void busy($('delYes') as HTMLButtonElement, 'Deleting…', async () => {
      try {
        await deleteAccount();
        $('acctDel').hidden = true;
        $('acctDone').textContent = 'Your account and its saved games were deleted.';
        $('acctEmail').focus();
      } catch (err) {
        $('acctErr').textContent = (err as { code?: string }).code === 'offline'
          ? "You're offline. Connect to the internet to delete your account."
          : `Couldn't delete your account (${(err as { code?: string; message?: string }).code || 'error'}). Try again.`;
        if (navigator.onLine) logWarn('Account delete failed', { code: (err as { code?: string }).code ?? '' });
      }
    });
  });
  $('emailForm').addEventListener('submit', () => ($('acctDone').textContent = ''));

  onSyncStatus(renderAccount);
  onSyncedData((games, missed) => {
    best = bestScore(games, best);
    lastMissed = missed;
    $('best').textContent = best.toLocaleString();
    void set('best', best, store).catch(() => {});
  });
  onSyncError((e) => {
    if (navigator.onLine) logWarn('Sync failed', { reason: String((e as { message?: string })?.message ?? e).slice(0, 120) });
  });

  // Opened from the email's link: Safari has the sign-in after "#". On iPhone the Home Screen app
  // is separate from Safari, so show a key to copy into it (or sign in right here).
  const landing = readLanding(location.hash);
  if (landing) {
    history.replaceState(null, '', location.pathname + location.search); // don't leave it in the address
    const handoff = $('handoff');
    handoff.addEventListener('click', (e) => e.stopPropagation());
    handoff.addEventListener('keydown', (e) => e.stopPropagation());
    const close = () => {
      handoff.hidden = true;
      $('welcome').focus();
    };
    const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
    if (landing.ok && standalone) {
      // Already in the app (e.g. Android opened it here): just sign in.
      void verifyCode('', { accessToken: landing.accessToken, refreshToken: landing.refreshToken }).catch((err) => {
        $('acctErr').textContent = signInError(err, 'landing');
        acct.hidden = false;
      });
    } else if (landing.ok) {
      const key = KEY_PREFIX + landing.refreshToken;
      $('handoffKey').textContent = key;
      $('handoffCopy').addEventListener('click', () => {
        void navigator.clipboard?.writeText(key).then(
          () => ($('handoffCopy').textContent = 'Copied. Now open the app from your Home Screen'),
          () => ($('handoffCopy').textContent = 'Press and hold the key above to copy it'),
        );
      });
      $('handoffHere').addEventListener('click', () => {
        void busy($('handoffHere') as HTMLButtonElement, 'Signing in…', async () => {
          try {
            await verifyCode('', { accessToken: landing.accessToken, refreshToken: landing.refreshToken });
            close();
          } catch (err) {
            $('handoffKey').textContent = signInError(err, 'landing');
          }
        });
      });
      handoff.hidden = false;
      $('handoffCopy').focus();
    } else {
      logWarn('Sign-in link failed', { code: landing.code });
      $('handoffOk').hidden = true;
      $('handoffBad').hidden = false;
      if (landing.code !== 'otp_expired' && landing.message) $('handoffWhy').textContent = landing.message.replace(/\+/g, ' ');
      $('handoffClose').addEventListener('click', close);
      handoff.hidden = false;
      $('handoffClose').focus();
    }
  }
}

/* ---------- Pause when the app is in the background ---------- */
let pausedFrom: Phase = 'off';
document.addEventListener('visibilitychange', () => {
  if (document.hidden && screen === 'play' && phase !== 'paused') {
    pausedFrom = phase;
    phase = 'paused';
    mic.stop();
    $('paused').hidden = false;
  }
});
$('paused').addEventListener('click', async () => {
  unlockAudio();
  if (!(await openMic())) {
    $('paused').querySelector('.start-sub')!.textContent = micError ?? '';
    return;
  }
  $('paused').hidden = true;
  wordGen++; // drop any check that was running
  phase = pausedFrom === 'right' ? 'right' : 'listen';
  if (phase === 'right') nextWord();
  else {
    phase = 'listen';
    mic.paused = false;
    setMic('listen');
  }
  lastFrame = performance.now();
  raf = requestAnimationFrame(frame);
});

/* ---------- Taps ---------- */
$('welcome').addEventListener('click', () => void begin());
$('over').addEventListener('click', () => {
  if (performance.now() - overAt < 1200) return;
  void begin();
});
for (const id of ['welcome', 'over']) {
  const el = $(id);
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      el.click();
    }
  });
}

/* ---------- Snow for Time Freeze ---------- */
$('snow').innerHTML = [30, 110, 200, 290, 350, 160, 250]
  .map((x, i) => `<span style="position:absolute;left:${x}px">${ICON.freeze.replace('<svg', `<svg style="width:${10 + (i % 3) * 3}px;height:${10 + (i % 3) * 3}px;animation-duration:${7 + (i % 4)}s;animation-delay:-${i * 1.3}s"`)}</span>`)
  .join('');

/* ---------- Boot ---------- */
async function boot(): Promise<void> {
  [best, lastMissed] = await Promise.all([
    get<number>('best', store).then((v) => v ?? 0).catch(() => 0),
    get<number[]>('missed', store).then((v) => v ?? []).catch(() => []),
  ]);
  best = bestScore(await localGames(), best);
  $('best').textContent = best.toLocaleString();
  if (cloudConfigured) void initSync();
  await loadWords();
  voiceLine();
  if (!voiceSupported()) return;
  // Get the voice ready right away when that needs no failing download.
  const probe = new URL('models/local/whisper-base-short/onnx/decoder_model_merged_quantized.onnx', new URL('../', document.baseURI)).href;
  cachedModel = typeof caches !== 'undefined' && !!(await caches.match(probe).catch(() => undefined));
  if (navigator.onLine || cachedModel) void prepareVoice().then(voiceLine);
  voiceLine();
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    // The app's service worker (one for the whole site) makes this page work offline.
    navigator.serviceWorker.register('../sw.js', { scope: '../' }).catch(() => {});
  }
}
void boot();

// For tests and tuning.
declare global {
  interface Window {
    __speed?: { game: () => Game; word: () => Word | null; phase: () => string };
  }
}
window.__speed = { game: () => g, word: () => word, phase: () => phase };
