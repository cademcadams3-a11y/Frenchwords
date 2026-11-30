import { TOPICS, TOPIC_IDS, WORDS } from '../data';
import { countProgress, isMastered, progressOf } from '../srs';
import { isStorageOk, save, state } from '../store';
import type { Options } from '../types';
import { $, esc, go } from '../ui';

const WARN_TEXT = '⚠️ This browser is blocking storage, so progress will reset when you close the page.';

export function showStorageWarning(): void {
  if (!isStorageOk()) $('storeWarn').textContent = WARN_TEXT;
}

export function dueLineText(due: number, newCount: number, total: number): string {
  if (due) return `${due} card${due > 1 ? 's' : ''} due for review today`;
  if (newCount === total) return 'Start with a small session — 20 cards is a good daily habit.';
  return 'Nothing due — learn some new words!';
}

function setSeg(id: string, v: string): void {
  [...$(id).children].forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.v === v));
}

export function renderHome(): void {
  const c = countProgress(WORDS, state.p, Date.now());
  const total = WORDS.length;
  $('sNew').textContent = String(c.newCount);
  $('sLearn').textContent = String(c.learning);
  $('sMaster').textContent = String(c.mastered);
  $('bMaster').style.width = (c.mastered / total) * 100 + '%';
  $('bLearn').style.width = (c.learning / total) * 100 + '%';
  $('dueLine').textContent = dueLineText(c.due, c.newCount, total);

  setSeg('segDir', state.o.dir);
  setSeg('segSize', state.o.size);
  setSeg('segOrder', state.o.order);

  const box = $('cats');
  box.innerHTML = '';
  for (const t of TOPICS) {
    const ws = WORDS.filter((w) => w.topicId === t.id);
    const mm = ws.filter((w) => isMastered(progressOf(state.p, w.id))).length;
    const b = document.createElement('button');
    b.className = 'chip' + (state.o.cats.includes(t.id) ? ' on' : '');
    b.innerHTML = `${esc(t.name)} <em>${mm}/${ws.length}</em>`;
    b.onclick = () => {
      const i = state.o.cats.indexOf(t.id);
      if (i >= 0) state.o.cats.splice(i, 1);
      else state.o.cats.push(t.id);
      void save();
      renderHome();
    };
    box.appendChild(b);
  }
  $('btnAll').textContent = state.o.cats.length === TOPIC_IDS.length ? 'Clear all' : 'Select all';
  showStorageWarning();
}

export function initHome(): void {
  const segs: [string, keyof Omit<Options, 'cats'>][] = [
    ['segDir', 'dir'],
    ['segSize', 'size'],
    ['segOrder', 'order'],
  ];
  for (const [id, key] of segs) {
    $(id).onclick = (e) => {
      const v = (e.target as HTMLElement).closest('button')?.dataset.v;
      if (!v) return;
      (state.o as unknown as Record<string, string>)[key] = v;
      void save();
      setSeg(id, v);
    };
  }
  $('btnAll').onclick = () => {
    state.o.cats = state.o.cats.length === TOPIC_IDS.length ? [] : TOPIC_IDS.slice();
    void save();
    renderHome();
  };
  $('btnReset').onclick = () => {
    if (confirm('Reset all progress? This cannot be undone.')) {
      state.p = {};
      void save();
      renderHome();
    }
  };
  $('btnList').onclick = () => go('list');
}
