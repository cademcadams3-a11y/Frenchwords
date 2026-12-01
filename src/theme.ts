/** Theme override: 'system' follows the phone; 'light'/'dark' force one. */
import type { Theme } from './types';

/** Mirrored outside IndexedDB so index.html can apply it before first paint (no flash). */
const THEME_KEY = 'fr1000.theme';

export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  if (theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = theme;
  try {
    if (theme === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* storage blocked: the theme still applies for this visit */
  }
}
