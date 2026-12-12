import { WORDS } from '../data';
import { buildSession, canRequeue, levelLabel, progressOf, rate, requeueAgain, shuffle } from '../srs';
import { speak } from '../speech';
import { clearSpeedMiss, countNewWord, knownSet, newLeftToday, save, setKnown, state } from '../store';
import type { Rating, Word } from '../types';
import { $, currentScreen, go, refresh, showUndoToast } from '../ui';

let queue: Word[] = [];
let total = 0;
let doneCount = 0;
let cur: Word | null = null;
let flipped = false;
let curDir: 'fr' | 'en' = 'fr';
let stats: Record<Rating, number> = { 1: 0, 2: 0, 3: 0 };
let knownCount = 0;
/** How many times each card has come back after "Again" this session. */
let requeues = new Map<number, number>();
/** Bumped on every new session, so an Undo from an old session doesn't touch the current one. */
let sessionId = 0;

export function startSession(): void {
  if (!state.o.cats.length) {
    alert('Pick at least one topic.');
    return;
  }
  const pool = WORDS.filter((w) => state.o.cats.includes(w.topicId));
  const now = Date.now();
  const known = knownSet();
  const newLimit = newLeftToday(now);
  queue = buildSession(pool, state.p, { size: +state.o.size, order: state.o.order, known, newLimit }, now);
  if (!queue.length) {
    const hasNew = pool.some((w) => !known.has(w.id) && progressOf(state.p, w.id).b === 0);
    alert(
      hasNew && newLimit === 0
        ? `That's your ${state.s.newLimit} new words for today. Come back tomorrow, or change the daily limit in Settings.`
        : 'You already know every word in these topics.',
    );
    return;
  }
  begin();
}

/** A normal study session made of just these words (Speed Round's "Study missed words"). Known words are left out. */
export function startCustomSession(words: readonly Word[]): void {
  const known = knownSet();
  queue = shuffle(words.filter((w) => !known.has(w.id)));
  if (!queue.length) return;
  begin();
}

function begin(): void {
  total = queue.length;
  doneCount = 0;
  stats = { 1: 0, 2: 0, 3: 0 };
  knownCount = 0;
  requeues = new Map();
  sessionId++;
  $('doneBox').style.display = 'none';
  $('cardArea').style.display = 'block';
  go('study');
  next();
}

function next(): void {
  $('progBar').style.width = (doneCount / total) * 100 + '%';
  $('progTxt').textContent = `${doneCount}/${total}`;
  const w = queue.shift();
  if (!w) {
    finish();
    return;
  }
  cur = w;
  flipped = false;
  const card = $('card');
  card.style.transition = 'none';
  card.classList.remove('flip');
  void card.offsetWidth; // jump back to the front without animating
  card.style.transition = '';
  $('answers').classList.remove('show');

  curDir = state.o.dir === 'mix' ? (Math.random() < 0.5 ? 'fr' : 'en') : state.o.dir;
  const p = progressOf(state.p, w.id);
  $('fTag').textContent = $('bTag').textContent = w.topic;
  $('fLvl').textContent = levelLabel(p);
  const fw = $('fWord');
  const bw = $('bWord');
  fw.className = 'word';
  bw.className = 'word';
  // Mark which text is French, so screen readers pronounce it in French.
  fw.lang = curDir === 'fr' ? 'fr' : 'en';
  bw.lang = curDir === 'fr' ? 'en' : 'fr';
  $('bSub').lang = curDir === 'fr' ? 'fr' : 'en';
  if (curDir === 'fr') {
    fw.textContent = w.fr;
    if (w.gender) fw.classList.add(w.gender);
    bw.textContent = w.en;
    $('bSub').textContent = w.fr;
    speak(w.fr, true);
  } else {
    fw.textContent = w.en;
    bw.textContent = w.fr;
    if (w.gender) bw.classList.add(w.gender);
    $('bSub').textContent = w.en;
  }
}

function flip(): void {
  if (flipped || !cur) return;
  flipped = true;
  $('card').classList.add('flip');
  $('answers').classList.add('show');
  if (curDir === 'en') speak(cur.fr, true);
}

function answer(r: Rating): void {
  if (!flipped || !cur) return;
  stats[r]++;
  const now = Date.now();
  const before = progressOf(state.p, cur.id);
  if (before.b === 0) countNewWord(now); // first time this word is studied: counts toward today's limit
  state.p[cur.id] = rate(before, r, now);
  if (r === 3) clearSpeedMiss(cur.id); // rated Easy: it leaves Speed Round's Missed pool
  const times = requeues.get(cur.id) ?? 0;
  if (r === 1 && canRequeue(times)) {
    requeues.set(cur.id, times + 1);
    requeueAgain(queue, cur); // see again soon this session
  } else doneCount++;
  void save();
  next();
}

/** "I know this — don't show again": works on either side of the card. */
function markKnown(): void {
  const w = cur;
  if (!w || !isStudying()) return;
  setKnown(w.id, true);
  void save();
  knownCount++;
  doneCount++;
  const sid = sessionId;
  next();
  showUndoToast(`“${w.fr}” won't come up again`, () => undoKnown(w, sid));
}

function undoKnown(w: Word, sid: number): void {
  setKnown(w.id, false);
  void save();
  if (sid !== sessionId || currentScreen() !== 'study') {
    refresh(); // the session is over: just redraw whatever screen is showing
    return;
  }
  knownCount--;
  doneCount--;
  if ($('cardArea').style.display === 'none') {
    // undone from the completion screen: reopen the session on that card
    $('doneBox').style.display = 'none';
    $('cardArea').style.display = 'block';
  } else if (cur) {
    queue.unshift(cur); // keep the card that was showing, right after the restored one
  }
  queue.unshift(w);
  next();
}

function finish(): void {
  cur = null;
  $('progBar').style.width = '100%';
  $('cardArea').style.display = 'none';
  $('doneBox').style.display = 'block';
  const known = knownCount ? ` · ${knownCount} marked known` : '';
  $('doneTxt').textContent = `${total} words reviewed · ${stats[3]} easy · ${stats[2]} hard · ${stats[1]} repeated${known}`;
}

function isStudying(): boolean {
  return currentScreen() === 'study' && $('cardArea').style.display !== 'none';
}

export function initStudy(): void {
  $('card').onclick = flip;
  $('answers').onclick = (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (b) answer(+b.dataset.r! as Rating);
  };
  $('btnKnow').onclick = markKnown;
  $('btnStart').onclick = startSession;
  $('btnAgain').onclick = startSession;
  $('btnQuit').onclick = $('btnHome').onclick = () => go('home');
  $('btnSay').onclick = (e) => {
    e.stopPropagation();
    if (cur) speak(cur.fr);
  };
  document.addEventListener('keydown', (e) => {
    if (!isStudying()) return;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      flip();
    }
    if (e.key === '1' || e.key === '2' || e.key === '3') answer(+e.key as Rating);
    if (e.key === 'k' || e.key === 'K') markKnown();
  });
}
