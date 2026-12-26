// Hell / Dunkel und hoher Kontrast. Gespeichert pro Gerät.
// Theme "auto" = so wie das Gerät eingestellt ist.
// Kontrast "high" = <html data-contrast="high">: Schwarz/Weiß, kräftige Linien,
// gut lesbar bei Sonne auf dem Schulhof oder auf einem dunklen Pult-Platz.

const KEY = 'technik-inventar:theme';
const CONTRAST_KEY = 'technik-inventar:contrast';
const media = globalThis.matchMedia?.('(prefers-color-scheme: dark)');

export function getTheme() {
  try { return localStorage.getItem(KEY) ?? 'auto'; } catch { return 'auto'; }
}

export const isDark = () => {
  const t = getTheme();
  return t === 'dark' || (t === 'auto' && Boolean(media?.matches));
};

export function getContrast() {
  try { return localStorage.getItem(CONTRAST_KEY) === 'high' ? 'high' : 'normal'; } catch { return 'normal'; }
}

export const isHighContrast = () => getContrast() === 'high';

export function applyTheme() {
  const root = document.documentElement;
  // Immer das Ergebnis („auto“ schon aufgelöst), damit style.css nur zwei Fälle kennt.
  root.dataset.theme = isDark() ? 'dark' : 'light';
  if (isHighContrast()) root.dataset.contrast = 'high'; else delete root.dataset.contrast;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', isDark() ? (isHighContrast() ? '#000000' : '#0d1110') : (isHighContrast() ? '#ffffff' : '#eff3f1'));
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

export function setContrast(contrast) {
  try {
    if (contrast === 'high') localStorage.setItem(CONTRAST_KEY, 'high'); else localStorage.removeItem(CONTRAST_KEY);
  } catch { /* egal */ }
  applyTheme();
}

export function toggleContrast() { setContrast(isHighContrast() ? 'normal' : 'high'); }

export function toggleTheme() { setTheme(isDark() ? 'light' : 'dark'); }

media?.addEventListener?.('change', applyTheme);
