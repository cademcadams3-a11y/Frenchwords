/** Small DOM helpers and screen switching. */

export function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

export type ScreenId = 'home' | 'study' | 'list' | 'sort' | 'settings' | 'install' | 'speed';
const SCREENS: readonly ScreenId[] = ['home', 'study', 'list', 'sort', 'settings', 'install', 'speed'];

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
  if (current === 'study' && id !== 'study') hideToast(); // its Undo belongs to the session
  current = id;
  SCREENS.forEach((s) => ($(s).style.display = s === id ? 'block' : 'none'));
  window.scrollTo(0, 0);
  renderers.get(id)?.();
}

// ---------- Undo toast ----------

export const TOAST_MS = 5000;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
let toastAction: (() => void) | null = null;

/** Show a toast with an Undo button for 5 seconds. A new toast replaces the old one. */
export function showUndoToast(message: string, onUndo: () => void): void {
  $('toastMsg').textContent = message;
  toastAction = onUndo;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, TOAST_MS);
}

export function hideToast(): void {
  clearTimeout(toastTimer);
  toastAction = null;
  $('toast').classList.remove('show');
}

export function initToast(): void {
  $('toastUndo').onclick = () => {
    const fn = toastAction;
    hideToast();
    fn?.();
  };
}

/** Re-render the current screen in place (no scroll), e.g. after an Undo. */
export function refresh(): void {
  renderers.get(current)?.();
}

export function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

/** Lowercase and strip accents, for accent-insensitive search. */
export function norm(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}
