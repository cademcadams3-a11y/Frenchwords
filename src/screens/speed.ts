/**
 * Speed Round screens: setup, game and results (SPEED_ROUND.md).
 * The rules live in ../speed/engine.ts; this file only draws them and saves the outcome.
 */
import { TOPICS, TOPIC_IDS, WORDS } from '../data';
import { SpeedGame, type SpeedEvent, type Summary } from '../speed/engine';
import { speedPool, type Question } from '../speed/questions';
import { buzz, play, setHapticsOn, setSoundOn, unlockAudio } from '../speed/sfx';
import { speak } from '../speech';
import {
  bestForMode,
  clearSpeedMiss,
  knownSet,
  recordSpeedMiss,
  recordSpeedResult,
  save,
  state,
} from '../store';
import type { Direction, SpeedMode, SpeedPool, Word } from '../types';
import { $, esc, go } from '../ui';
import { setSeg } from './home';
import { startCustomSession } from './study';

const MODE_NAME: Record<SpeedMode, string> = { clock: 'Beat the Clock', death: 'Sudden Death' };
const DIR_NAME: Record<Direction, string> = { fr: 'French → English', en: 'English → French', mix: 'Mixed' };
const POOL_NAME: Record<SpeedPool, string> = { learning: 'Learning + Mastered', all: 'Everything not Known', missed: 'Missed words' };
const MODE_HINT: Record<SpeedMode, string> = {
  clock: '60 seconds. Right answers add a second; wrong ones cost three.',
  death: '3 lives. Each card gets less time as you go.',
};

const fmt = (n: number) => n.toLocaleString('en-US');
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

let game: SpeedGame | null = null;
let raf = 0;
let lastSummary: Summary | null = null;
/** Words answered wrong in the current round: a right answer later in the same round doesn't clear them. */
let missedThisRound = new Set<number>();

function view(v: 'setup' | 'game' | 'results'): void {
  $('spSetup').style.display = v === 'setup' ? 'block' : 'none';
  $('spGame').style.display = v === 'game' ? 'block' : 'none';
  $('spResults').style.display = v === 'results' ? 'block' : 'none';
}

// ---------- Home card ----------

/** "Best: 2,450 (Beat the Clock)" or "Not played yet", for the mode currently chosen in setup. */
export function speedCardText(): string {
  const mode = state.sp.prefs.mode;
  const best = bestForMode(mode);
  return best === null ? 'Not played yet' : `Best: ${fmt(best)} (${MODE_NAME[mode]})`;
}

function missedCount(): number {
  const known = knownSet();
  return state.sp.missed.filter((id) => !known.has(id)).length;
}

export function renderSpeedCard(): void {
  $('speedBest').textContent = speedCardText();
  const n = missedCount();
  const line = $('btnSpeedMissed');
  line.hidden = n === 0;
  line.textContent = `${n} missed word${n === 1 ? '' : 's'} ready to practise`;
}

// ---------- Setup ----------

function currentPool() {
  return speedPool({
    words: WORDS,
    pool: state.sp.prefs.pool,
    cats: state.o.cats,
    known: knownSet(),
    progress: state.p,
    missed: state.sp.missed,
  });
}

/** Distractors can be any word that isn't Known. */
function distractorWords(): Word[] {
  const known = knownSet();
  return WORDS.filter((w) => !known.has(w.id));
}

export function openSpeedSetup(pool?: SpeedPool): void {
  if (pool) {
    state.sp.prefs.pool = pool;
    void save();
  }
  view('setup');
  go('speed');
}

function renderSetup(): void {
  const pr = state.sp.prefs;
  setSeg('segSpMode', pr.mode);
  setSeg('segSpDir', pr.dir);
  setSeg('segSpPool', pr.pool);
  $('spModeHint').textContent = MODE_HINT[pr.mode];

  const box = $('spCats');
  box.innerHTML = '';
  for (const t of TOPICS) {
    const on = state.o.cats.includes(t.id);
    const b = document.createElement('button');
    b.className = 'chip' + (on ? ' on' : '');
    b.setAttribute('aria-pressed', String(on));
    b.textContent = t.name;
    b.onclick = () => {
      const i = state.o.cats.indexOf(t.id);
      if (i >= 0) state.o.cats.splice(i, 1);
      else state.o.cats.push(t.id);
      void save();
      renderSetup();
    };
    box.appendChild(b);
  }
  $('btnSpAll').textContent = state.o.cats.length === TOPIC_IDS.length ? 'Clear all' : 'Select all';

  const pool = currentPool();
  let note = '';
  let ok = true;
  if (!state.o.cats.length) {
    note = 'Pick at least one topic.';
    ok = false;
  } else if (!pool.words.length) {
    note = 'You know every word in these topics. Pick other topics.';
    ok = false;
  } else if (distractorWords().length < 4) {
    note = 'Too few words left that you don’t already know.';
    ok = false;
  } else if (pool.fellBack) {
    note =
      pr.pool === 'missed'
        ? `No missed words in these topics yet, so this round uses everything not Known (${pool.words.length} words).`
        : `Fewer than 20 words in “${POOL_NAME[pr.pool]}” for these topics, so this round uses everything not Known (${pool.words.length} words).`;
  } else if (pr.pool === 'missed') {
    note = `${pool.words.length} missed word${pool.words.length === 1 ? '' : 's'}. They repeat until the round ends.`;
  } else {
    note = `${pool.words.length} word${pool.words.length === 1 ? '' : 's'} in this round's pool.`;
  }
  $('spPoolNote').textContent = note;
  $<HTMLButtonElement>('btnSpStart').disabled = !ok;

  const sound = $('btnSpSound');
  sound.textContent = pr.sound ? '🔊 Sound on' : '🔇 Sound off';
  sound.setAttribute('aria-pressed', String(pr.sound));
  const hap = $('btnSpHaptics');
  hap.textContent = pr.haptics ? '📳 Vibration on' : '📴 Vibration off';
  hap.setAttribute('aria-pressed', String(pr.haptics));

  const best = state.sp.best[`${pr.mode}:${pr.dir}`];
  $('spBestLine').textContent = best
    ? `Best for ${MODE_NAME[pr.mode]} · ${DIR_NAME[pr.dir]}: ${fmt(best.score)}`
    : `No best yet for ${MODE_NAME[pr.mode]} · ${DIR_NAME[pr.dir]}.`;
}

export function renderSpeed(): void {
  if ($('spSetup').style.display !== 'none') renderSetup();
}

// ---------- Game ----------

function startGame(): void {
  const pool = currentPool();
  if (!pool.words.length) return;
  unlockAudio(); // a tap just happened: audio may start now
  stopLoop();
  missedThisRound = new Set();
  game = new SpeedGame({
    mode: state.sp.prefs.mode,
    dir: state.sp.prefs.dir,
    words: pool.words,
    candidates: distractorWords(),
    now: () => performance.now(),
    rng: Math.random,
    onEvent,
  });
  $('spScore').textContent = '0';
  renderMultiplier(false);
  renderSide();
  $('spTag').textContent = '';
  $('spOpts').classList.add('wait');
  view('game');
  go('speed');
  game.start();
  loop();
}

function loop(): void {
  const g = game;
  if (!g) return;
  g.update(); // may end the round, which clears `game`
  if (game !== g || g.phase === 'finished') return;
  renderTimer();
  raf = requestAnimationFrame(loop);
}

function stopLoop(): void {
  cancelAnimationFrame(raf);
  raf = 0;
}

function renderTimer(): void {
  if (!game) return;
  const left = game.timeLeft();
  const scale = game.timeScale();
  const bar = $('spBar');
  bar.style.width = Math.min(100, (left / scale) * 100) + '%';
  const s = left / 1000;
  let level: 'teal' | 'amber' | 'red' = 'teal';
  let pulse = false;
  if (game.mode === 'clock') {
    if (s < 10) level = 'red';
    else if (s <= 20) level = 'amber';
    pulse = s < 5;
  } else {
    const f = left / scale;
    if (f < 0.25) level = 'red';
    else if (f <= 0.5) level = 'amber';
    pulse = level === 'red';
  }
  bar.className = (level === 'teal' ? '' : level) + (pulse && !reducedMotion() && game.phase === 'question' ? ' pulse' : '');
  $('spTime').textContent = s.toFixed(1);
}

function renderMultiplier(pop: boolean): void {
  const m = game ? game.multiplier() : 1;
  const el = $('spMult');
  el.textContent = `×${m}`;
  el.classList.toggle('hot', m > 1);
  if (pop && !reducedMotion()) {
    el.classList.remove('pop');
    void el.offsetWidth;
    el.classList.add('pop');
  }
}

/** Right of the top bar: lives in Sudden Death; the clock bonus or penalty in Beat the Clock. */
function renderSide(flash?: '+1s' | '−3s'): void {
  const el = $('spSide');
  el.className = 'spside';
  if (!game) return;
  if (game.mode === 'death') {
    el.textContent = '❤️'.repeat(Math.max(0, game.lives)) + '🖤'.repeat(Math.max(0, 3 - game.lives));
    el.setAttribute('aria-label', `${game.lives} lives left`);
  } else {
    el.textContent = flash ?? '';
    el.removeAttribute('aria-label');
    if (flash) el.classList.add(flash === '+1s' ? 'plus' : 'minus');
  }
}

function showQuestion(q: Question): void {
  $('spTag').textContent = q.word.topic;
  const w = $('spWord');
  w.className = 'word' + (q.promptGender ? ' ' + q.promptGender : '');
  w.lang = q.dir;
  w.textContent = q.prompt;
  const buttons = [...$('spOpts').children] as HTMLButtonElement[];
  q.options.forEach((o, i) => {
    const b = buttons[i];
    b.className = o.gender ?? '';
    b.lang = q.dir === 'fr' ? 'en' : 'fr';
    b.disabled = false;
    b.textContent = o.text;
    b.setAttribute('aria-label', `${i + 1}: ${o.text}`);
  });
  $('spOpts').classList.remove('wait');
  renderSide();
}

function mark(i: number, cls: 'ok' | 'bad'): void {
  const b = $('spOpts').children[i] as HTMLButtonElement;
  b.className = cls;
  b.innerHTML = `<span class="mark" aria-hidden="true">${cls === 'ok' ? '✓' : '✗'}</span>${esc(b.textContent ?? '')}`;
}

function lockOptions(): void {
  for (const b of $('spOpts').children) (b as HTMLButtonElement).disabled = true;
}

function floatPoints(points: number): void {
  if (reducedMotion()) return;
  const f = $('spFloat');
  f.textContent = `+${points}`;
  f.classList.remove('go');
  void f.offsetWidth;
  f.classList.add('go');
}

function onEvent(e: SpeedEvent): void {
  switch (e.type) {
    case 'countdown': {
      $('spOpts').classList.add('wait');
      $('spTag').textContent = '';
      const w = $('spWord');
      w.className = 'count';
      w.textContent = String(e.n);
      play('countdown');
      break;
    }
    case 'question':
      if (game && game.correct + game.wrong + game.timeouts === 0) play('go');
      showQuestion(e.q);
      break;
    case 'correct':
      lockOptions();
      mark(e.q.correct, 'ok');
      $('spScore').textContent = fmt(game!.score);
      floatPoints(e.points);
      renderMultiplier(e.multiplierUp);
      renderSide(game!.mode === 'clock' ? '+1s' : undefined);
      play(e.multiplierUp ? 'multiplier' : 'correct');
      if (!missedThisRound.has(e.q.word.id)) clearSpeedMiss(e.q.word.id);
      speak(e.q.word.fr, true); // only if auto-play is on in Settings
      void save();
      break;
    case 'wrong':
    case 'timeout':
      lockOptions();
      if (e.type === 'wrong') mark(e.chosen, 'bad');
      mark(e.q.correct, 'ok');
      renderMultiplier(false);
      renderSide(game!.mode === 'clock' ? '−3s' : undefined);
      play('wrong');
      buzz(60);
      missedThisRound.add(e.q.word.id);
      recordSpeedMiss(e.q.word.id, Date.now());
      void save();
      break;
    case 'end':
      endGame();
      break;
  }
}

function answer(i: number): void {
  game?.answer(i);
  renderTimer();
}

function pauseGame(): void {
  if (!game || game.phase === 'finished' || game.phase === 'paused' || game.phase === 'idle') return;
  game.pause();
  stopLoop();
  renderTimer();
  const dlg = $<HTMLDialogElement>('spPauseDlg');
  if (!dlg.open) dlg.showModal();
}

function resumeGame(): void {
  const dlg = $<HTMLDialogElement>('spPauseDlg');
  if (dlg.open) dlg.close();
  if (!game || game.phase !== 'paused') return;
  game.resume();
  loop();
}

function quitGame(): void {
  const dlg = $<HTMLDialogElement>('spPauseDlg');
  if (dlg.open) dlg.close();
  game?.quit();
  stopLoop();
  game = null;
  view('setup');
  renderSetup();
}

function endGame(): void {
  if (!game) return;
  stopLoop();
  const s = game.summary();
  lastSummary = s;
  const newBest = recordSpeedResult({ mode: s.mode, dir: s.dir, score: s.score, correct: s.correct, total: s.total }, Date.now());
  void save();
  play('gameover');
  buzz([80, 60, 160]);
  game = null;
  showResults(s, newBest);
}

// ---------- Results ----------

function showResults(s: Summary, newBest: boolean): void {
  $('spFinal').textContent = fmt(s.score);
  $('spNewBest').hidden = !newBest;
  $('spResMode').textContent = `${MODE_NAME[s.mode]} · ${DIR_NAME[s.dir]}`;
  $('spResCorrect').textContent = String(s.correct);
  $('spResAcc').textContent = `${s.accuracy}%`;
  $('spResStreak').textContent = String(s.bestStreak);
  $('spResAvg').textContent = s.avgAnswerMs ? `${(s.avgAnswerMs / 1000).toFixed(1)}s` : '–';
  const list = $('spMissed');
  if (s.missed.length) {
    $('spMissedH').textContent = `Missed words (${s.missed.length})`;
    list.innerHTML = s.missed
      .map(
        (m) =>
          `<div class="item miss" data-id="${m.word.id}"><div class="fr ${m.word.gender ?? ''}" lang="fr">${esc(m.word.fr)}</div>` +
          `<div class="en">${esc(m.word.en)}<span class="given">${m.given === null ? 'Time ran out' : `You chose: ${esc(m.given)}`}</span></div></div>`,
      )
      .join('');
  } else {
    $('spMissedH').textContent = 'Missed words';
    list.innerHTML = '<p style="color:var(--muted)">None. A clean round!</p>';
  }
  $('btnSpStudy').hidden = !s.missed.length;
  view('results');
  go('speed');
  window.scrollTo(0, 0);
}

// ---------- Wiring ----------

function onSeg(id: string, apply: (v: string) => void): void {
  $(id).onclick = (e) => {
    const v = (e.target as HTMLElement).closest('button')?.dataset.v;
    if (!v) return;
    apply(v);
    void save();
    renderSetup();
  };
}

export function applySpeedPrefs(): void {
  setSoundOn(state.sp.prefs.sound);
  setHapticsOn(state.sp.prefs.haptics);
}

export function initSpeed(): void {
  applySpeedPrefs();
  $('btnSpeed').onclick = () => openSpeedSetup();
  $('btnSpeedMissed').onclick = () => openSpeedSetup('missed');
  $('btnSpBack').onclick = () => go('home');
  onSeg('segSpMode', (v) => (state.sp.prefs.mode = v as SpeedMode));
  onSeg('segSpDir', (v) => (state.sp.prefs.dir = v as Direction));
  onSeg('segSpPool', (v) => (state.sp.prefs.pool = v as SpeedPool));
  $('btnSpAll').onclick = () => {
    state.o.cats = state.o.cats.length === TOPIC_IDS.length ? [] : TOPIC_IDS.slice();
    void save();
    renderSetup();
  };
  $('btnSpSound').onclick = () => {
    state.sp.prefs.sound = !state.sp.prefs.sound;
    applySpeedPrefs();
    void save();
    renderSetup();
  };
  $('btnSpHaptics').onclick = () => {
    state.sp.prefs.haptics = !state.sp.prefs.haptics;
    applySpeedPrefs();
    void save();
    renderSetup();
  };
  $('btnSpStart').onclick = startGame;

  $('spOpts').onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (b && !b.disabled) answer(+b.dataset.i!);
  };
  $('btnSpPause').onclick = pauseGame;
  $('btnSpResume').onclick = resumeGame;
  $('btnSpQuit').onclick = quitGame;
  // Escape closes the dialog: treat it as Resume.
  $('spPauseDlg').addEventListener('cancel', (e) => {
    e.preventDefault();
    resumeGame();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') pauseGame();
  });
  document.addEventListener('keydown', (e) => {
    if (!game || $('spGame').style.display === 'none') return;
    if (game.phase === 'paused') return;
    if (e.key >= '1' && e.key <= '4') {
      e.preventDefault();
      answer(+e.key - 1);
    } else if (e.key === 'Escape') pauseGame();
  });

  $('btnSpAgain').onclick = startGame;
  $('btnSpSetup').onclick = () => openSpeedSetup();
  $('btnSpHome').onclick = () => go('home');
  $('btnSpStudy').onclick = () => {
    if (lastSummary) startCustomSession(lastSummary.missed.map((m) => m.word));
  };
  $('spMissed').onclick = (e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('.item.miss');
    const w = row && WORDS.find((x) => x.id === +row.dataset.id!);
    if (w) speak(w.fr);
  };
}
