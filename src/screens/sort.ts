/**
 * Quick Sort: go through a topic's new words one at a time, French side only.
 * Swipe right / "Know it" marks the word Known; swipe left / "Learn it" leaves it as New.
 */
import { TOPICS, WORDS } from '../data';
import { progressOf } from '../srs';
import { speak } from '../speech';
import { isKnown, save, setKnown, state } from '../store';
import type { Word } from '../types';
import { $, currentScreen, esc, go } from '../ui';

type Action = 'know' | 'learn';

/** Swipe further than this (px) to count it. */
const SWIPE_THRESHOLD = 80;
const FLY_MS = 180;

let deck: Word[] = [];
let idx = 0;
let history: Action[] = [];
let busy = false;

/** Words still to sort in a topic: new (never studied) and not already Known. */
export function sortableWords(topicId: string): Word[] {
  return WORDS.filter((w) => w.topicId === topicId && progressOf(state.p, w.id).b === 0 && !isKnown(w.id));
}

type View = 'pick' | 'deck' | 'done';
function view(v: View): void {
  $('sortPick').style.display = v === 'pick' ? 'block' : 'none';
  $('sortDeck').style.display = v === 'deck' ? 'block' : 'none';
  $('sortDone').style.display = v === 'done' ? 'block' : 'none';
}

function currentView(): View {
  if ($('sortDeck').style.display === 'block') return 'deck';
  if ($('sortDone').style.display === 'block') return 'done';
  return 'pick';
}

function renderPicker(): void {
  const box = $('sortCats');
  box.innerHTML = '';
  for (const t of TOPICS) {
    const left = sortableWords(t.id).length;
    const b = document.createElement('button');
    b.className = 'chip';
    b.dataset.topic = t.id;
    b.innerHTML = `${esc(t.name)} <em>${left ? `${left} left` : '✓ done'}</em>`;
    b.onclick = () => startTopic(t.id);
    box.appendChild(b);
  }
}

export function openSortPicker(): void {
  view('pick');
  renderPicker();
}

/** Called by refresh(): only the picker shows data that can go stale. */
export function renderSort(): void {
  if (currentView() === 'pick') renderPicker();
}

function startTopic(topicId: string): void {
  deck = sortableWords(topicId);
  idx = 0;
  history = [];
  busy = false;
  view('deck');
  window.scrollTo(0, 0);
  showCard();
}

function resetCard(): void {
  const card = $('sortCard');
  card.classList.remove('to-know', 'to-learn', 'dragging');
  card.style.transition = 'none';
  card.style.transform = '';
  void card.offsetWidth;
  card.style.transition = '';
}

function showCard(): void {
  const n = deck.length;
  $('sortBar').style.width = n ? (idx / n) * 100 + '%' : '100%';
  $('sortTxt').textContent = `${idx}/${n}`;
  $<HTMLButtonElement>('btnSortUndo').disabled = history.length === 0;
  if (idx >= n) {
    finishTopic();
    return;
  }
  view('deck');
  const w = deck[idx];
  $('sortTag').textContent = w.topic;
  const el = $('sortWord');
  el.lang = 'fr';
  el.className = 'word';
  el.textContent = w.fr;
  if (w.gender) el.classList.add(w.gender);
  resetCard();
}

function finishTopic(): void {
  const known = history.filter((a) => a === 'know').length;
  const learn = history.length - known;
  $('sortDoneTxt').textContent = deck.length
    ? `${known} marked known · ${learn} to learn`
    : 'Nothing left to sort in this topic.';
  $('btnSortUndoDone').style.display = history.length ? 'block' : 'none';
  view('done');
}

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function act(a: Action): void {
  if (busy || idx >= deck.length) return;
  const w = deck[idx];
  if (a === 'know') {
    setKnown(w.id, true);
    void save();
  }
  history.push(a);
  idx++;
  if (reducedMotion()) {
    showCard();
    return;
  }
  busy = true;
  const card = $('sortCard');
  card.classList.remove('dragging');
  card.style.transform = `translateX(${a === 'know' ? 130 : -130}%) rotate(${a === 'know' ? 14 : -14}deg)`;
  setTimeout(() => {
    busy = false;
    showCard();
  }, FLY_MS);
}

function undo(): void {
  if (busy) return;
  const a = history.pop();
  if (!a) return;
  idx--;
  if (a === 'know') {
    setKnown(deck[idx].id, false);
    void save();
  }
  showCard();
}

function initSwipe(): void {
  const card = $('sortCard');
  let startX = 0;
  let dx = 0;
  let dragging = false;
  let pointerId: number | null = null;

  card.addEventListener('pointerdown', (e) => {
    if (busy) return;
    dragging = true;
    pointerId = e.pointerId;
    startX = e.clientX;
    dx = 0;
    card.setPointerCapture(e.pointerId);
    card.classList.add('dragging');
  });
  card.addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerId !== pointerId) return;
    dx = e.clientX - startX;
    card.style.transform = `translateX(${dx}px) rotate(${dx / 20}deg)`;
    card.classList.toggle('to-know', dx > SWIPE_THRESHOLD);
    card.classList.toggle('to-learn', dx < -SWIPE_THRESHOLD);
  });
  const end = (e: PointerEvent) => {
    if (!dragging || e.pointerId !== pointerId) return;
    dragging = false;
    pointerId = null;
    if (dx > SWIPE_THRESHOLD) act('know');
    else if (dx < -SWIPE_THRESHOLD) act('learn');
    else {
      if (Math.abs(dx) < 6 && idx < deck.length) speak(deck[idx].fr); // a tap: hear the word
      card.classList.remove('dragging', 'to-know', 'to-learn');
      card.style.transform = '';
    }
  };
  card.addEventListener('pointerup', end);
  card.addEventListener('pointercancel', end);
}

export function initSort(): void {
  $('btnSort').onclick = () => {
    go('sort');
    openSortPicker();
  };
  $('btnSortBack').onclick = () => go('home');
  $('btnSortQuit').onclick = openSortPicker;
  $('btnSortMore').onclick = openSortPicker;
  $('btnSortHome').onclick = () => go('home');
  $('btnKnowIt').onclick = () => act('know');
  $('btnLearnIt').onclick = () => act('learn');
  $('btnSortUndo').onclick = undo;
  $('btnSortUndoDone').onclick = undo;
  initSwipe();
  document.addEventListener('keydown', (e) => {
    if (currentScreen() !== 'sort' || currentView() !== 'deck') return;
    if (e.key === 'ArrowRight') act('know');
    else if (e.key === 'ArrowLeft') act('learn');
    else if (e.key === 'Backspace' || e.key === 'z' || e.key === 'u') undo();
  });
}
