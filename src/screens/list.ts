import { WORDS, WORD_BY_ID } from '../data';
import { progressOf, statusOf } from '../srs';
import { speak } from '../speech';
import { state } from '../store';
import { $, esc, go, norm } from '../ui';

const DOT_COLOR = { new: 'var(--line)', learning: 'var(--warn)', mastered: 'var(--good)' } as const;

export function renderList(): void {
  const nq = norm($<HTMLInputElement>('q').value.trim());
  let html = '';
  let last = '';
  for (const w of WORDS) {
    if (nq && !norm(w.fr).includes(nq) && !norm(w.en).includes(nq)) continue;
    if (w.topic !== last) {
      html += `<h2>${esc(w.topic)}</h2>`;
      last = w.topic;
    }
    const c = DOT_COLOR[statusOf(progressOf(state.p, w.id))];
    html += `<div class="item" data-id="${w.id}"><div class="fr ${w.gender ?? ''}"><span class="dot" style="background:${c}"></span>${esc(w.fr)}</div><div class="en">${esc(w.en)}</div></div>`;
  }
  $('items').innerHTML = html || '<p style="color:var(--muted)">No matches.</p>';
}

export function initList(): void {
  $('q').oninput = renderList;
  $('items').onclick = (e) => {
    const it = (e.target as HTMLElement).closest<HTMLElement>('.item');
    const w = it && WORD_BY_ID.get(+it.dataset.id!);
    if (w) speak(w.fr);
  };
  $('btnBack').onclick = () => go('home');
}
