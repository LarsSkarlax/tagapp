// Hell / Dunkel. Gespeichert pro Gerät. "auto" = so wie das Gerät eingestellt ist.

const KEY = 'technik-inventar:theme';
const media = globalThis.matchMedia?.('(prefers-color-scheme: dark)');

export function getTheme() {
  try { return localStorage.getItem(KEY) ?? 'auto'; } catch { return 'auto'; }
}

export const isDark = () => {
  const t = getTheme();
  return t === 'dark' || (t === 'auto' && Boolean(media?.matches));
};

export function applyTheme() {
  const t = getTheme();
  if (t === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', isDark() ? '#000000' : '#14162e');
  const btn = document.getElementById('theme-button');
  if (btn) {
    btn.innerHTML = `<svg class="ico" aria-hidden="true"><use href="#i-${isDark() ? 'sun' : 'moon'}"/></svg>`;
    btn.title = isDark() ? 'Hell anzeigen' : 'Dunkel anzeigen';
    btn.setAttribute('aria-label', btn.title);
  }
}

export function setTheme(theme) {
  try {
    if (theme === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, theme);
  } catch { /* egal */ }
  applyTheme();
}

export function toggleTheme() { setTheme(isDark() ? 'light' : 'dark'); }

media?.addEventListener?.('change', applyTheme);
