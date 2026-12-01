import { setSeg } from './home';
import { WORDS, WORD_BY_ID } from '../data';
import { progressOf, statusOf, type Status } from '../srs';
import { speak } from '../speech';
import { knownSet, save, setKnown, state } from '../store';
import { $, esc, go, norm } from '../ui';

const DOT_COLOR: Record<Status, string> = {
  new: 'var(--line)',
  learning: 'var(--warn)',
  mastered: 'var(--good)',
  known: 'var(--muted)',
};

type Filter = 'all' | Status;
let filter: Filter = 'all';

export function renderList(): void {
  const nq = norm($<HTMLInputElement>('q').value.trim());
  const known = knownSet();
  let html = '';
  let last = '';
  for (const w of WORDS) {
    if (nq && !norm(w.fr).includes(nq) && !norm(w.en).includes(nq)) continue;
    const isK = known.has(w.id);
    const st = statusOf(progressOf(state.p, w.id), isK);
    if (filter !== 'all' && st !== filter) continue;
    if (w.topic !== last) {
      html += `<h2>${esc(w.topic)}</h2>`;
      last = w.topic;
    }
    const toggle = `<button class="kchip${isK ? ' on' : ''}" data-k="${w.id}" aria-pressed="${isK}" aria-label="${isK ? 'Unmark' : 'Mark'} ${esc(w.fr)} as known">${isK ? '✓ Known' : 'Mark known'}</button>`;
    html += `<div class="item" data-id="${w.id}"><div class="fr ${w.gender ?? ''}" lang="fr"><span class="dot" style="background:${DOT_COLOR[st]}" aria-hidden="true"></span>${esc(w.fr)}</div><span class="sr">${st}</span><div class="right"><div class="en">${esc(w.en)}</div>${toggle}</div></div>`;
  }
  $('items').innerHTML = html || '<p style="color:var(--muted)">No matches.</p>';
}

export function initList(): void {
  $('q').oninput = renderList;
  $('segFilter').onclick = (e) => {
    const v = (e.target as HTMLElement).closest('button')?.dataset.v as Filter | undefined;
    if (!v) return;
    filter = v;
    setSeg('segFilter', v);
    renderList();
  };
  $('items').onclick = (e) => {
    const target = e.target as HTMLElement;
    const k = target.closest<HTMLElement>('[data-k]');
    if (k) {
      const id = +k.dataset.k!;
      setKnown(id, !knownSet().has(id));
      void save();
      renderList();
      return;
    }
    const it = target.closest<HTMLElement>('.item');
    const w = it && WORD_BY_ID.get(+it.dataset.id!);
    if (w) speak(w.fr);
  };
  $('btnBack').onclick = () => go('home');
}
