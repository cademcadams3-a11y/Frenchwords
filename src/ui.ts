/** Small DOM helpers and screen switching. */

export function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

export type ScreenId = 'home' | 'study' | 'list';
const SCREENS: readonly ScreenId[] = ['home', 'study', 'list'];

let current: ScreenId = 'home';
const renderers = new Map<ScreenId, () => void>();

/** Register what runs when a screen is opened. */
export function onShow(id: ScreenId, fn: () => void): void {
  renderers.set(id, fn);
}

export function currentScreen(): ScreenId {
  return current;
}

/** Show one screen, hide the others, scroll to top, then render it. */
export function go(id: ScreenId): void {
  current = id;
  SCREENS.forEach((s) => ($(s).style.display = s === id ? 'block' : 'none'));
  window.scrollTo(0, 0);
  renderers.get(id)?.();
}

export function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

/** Lowercase and strip accents, for accent-insensitive search. */
export function norm(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}
