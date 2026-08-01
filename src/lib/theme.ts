export type Theme = 'system' | 'light' | 'dark';

const KEY = 'expense-tracker.theme';

/**
 * Applied synchronously before React mounts so there is no light-mode flash on
 * a dark device. localStorage rather than IndexedDB because this needs to be
 * readable without awaiting anything.
 */
export function applyStoredTheme(): void {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(KEY);
  } catch {
    // Private mode can throw on access; falling back to the OS setting is fine.
  }
  applyTheme((stored as Theme) ?? 'system');
}

export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  if (theme === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', theme);

  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // Non-fatal: the theme just will not persist across reloads.
  }
}

export function currentTheme(): Theme {
  try {
    return (localStorage.getItem(KEY) as Theme) ?? 'system';
  } catch {
    return 'system';
  }
}
