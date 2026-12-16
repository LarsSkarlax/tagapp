// Kleine Helfer für Einstellungen › Systemstatus:
//   - merkt sich unerwartete Fehler seit dem Start (für den Fehlerbericht),
//   - fragt Speicherplatz, Service Worker und Server-Verbindung ab,
//   - merkt sich, wann auf diesem Gerät zuletzt eine Sicherung gespeichert wurde.
// Alles bleibt auf dem Gerät, nichts wird irgendwohin geschickt.

const MAX_ERRORS = 20;
const errors = [];
const BACKUP_KEY = 'technik-inventar:last-backup';

/** Unerwarteten Fehler merken (z. B. aus window.onerror oder beim Zeichnen einer Seite). */
export function noteError(message, where = '') {
  const text = String(message ?? 'Unbekannter Fehler').slice(0, 300);
  const last = errors.at(-1);
  if (last && last.text === text && last.where === where) { last.count += 1; last.at = new Date(); return; }
  errors.push({ text, where, at: new Date(), count: 1 });
  if (errors.length > MAX_ERRORS) errors.shift();
}

export const recentErrors = () => errors.slice().reverse();

export function initDiagnostics() {
  window.addEventListener('error', (e) => {
    const file = e.filename ? `${e.filename.split('/').slice(-2).join('/')}:${e.lineno}` : '';
    noteError(e.message, file);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    if (r?.name === 'AbortError') return;
    noteError(r?.message ?? String(r), 'Promise');
  });
}

export function noteBackup() {
  try { localStorage.setItem(BACKUP_KEY, new Date().toISOString()); } catch { /* egal */ }
}
export function lastBackup() {
  try { return localStorage.getItem(BACKUP_KEY); } catch { return null; }
}

/** Mit Zeitlimit, damit der Systemstatus nicht hängt, wenn etwas klemmt. */
export const withTimeout = (promise, ms, fallback = null) =>
  Promise.race([Promise.resolve(promise).catch(() => fallback), new Promise((r) => setTimeout(() => r(fallback), ms))]);

/** Antwortet der Server? → { ok, ms } */
export async function pingServer() {
  const t0 = performance.now();
  try {
    const res = await withTimeout(fetch('/api/health', { cache: 'no-store' }), 4000);
    return { ok: Boolean(res?.ok), ms: Math.round(performance.now() - t0) };
  } catch { return { ok: false, ms: null }; }
}

/** Speicher dieses Browsers: { usage, quota, persisted } (Bytes) oder null. */
export async function storageInfo() {
  if (!navigator.storage?.estimate) return null;
  const [est, persisted] = await Promise.all([
    withTimeout(navigator.storage.estimate(), 3000),
    withTimeout(navigator.storage.persisted?.(), 3000, null),
  ]);
  return est ? { usage: est.usage ?? 0, quota: est.quota ?? 0, persisted } : null;
}

/** Offline-Speicher der App (Service Worker): { active, cache } */
export async function offlineInfo() {
  if (!('serviceWorker' in navigator)) return { supported: false };
  const reg = await withTimeout(navigator.serviceWorker.getRegistration(), 3000);
  const keys = 'caches' in window ? await withTimeout(caches.keys(), 3000, []) : [];
  const cache = keys.filter((k) => k.startsWith('technik-inventar-')).sort().at(-1) ?? null;
  return { supported: true, active: Boolean(reg?.active), cache: cache?.replace('technik-inventar-', '') ?? null };
}

/** Welche Version liegt auf dem Server bzw. im Netz? (Zahl oder null) */
export async function latestVersion() {
  const res = await withTimeout(fetch('shared/releases.js', { cache: 'no-store' }), 5000);
  if (!res?.ok) return null;
  const m = /APP_VERSION\s*=\s*(\d+)/.exec(await res.text());
  return m ? Number(m[1]) : null;
}

export const isInstalled = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

/** „Safari 18 · iPad“ – grob, für Menschen. */
export function deviceText() {
  const ua = navigator.userAgent;
  const ipad = /iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const os = ipad ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'unbekannt';
  const pick = (re, name) => { const m = re.exec(ua); return m ? `${name} ${m[1]}` : null; };
  const browser = pick(/Edg\/(\d+)/, 'Edge') ?? pick(/OPR\/(\d+)/, 'Opera') ?? pick(/SamsungBrowser\/(\d+)/, 'Samsung Internet')
    ?? pick(/Firefox\/(\d+)/, 'Firefox') ?? pick(/CriOS\/(\d+)/, 'Chrome') ?? pick(/Chrome\/(\d+)/, 'Chrome')
    ?? pick(/Version\/(\d+(?:\.\d+)?).*Safari/, 'Safari') ?? 'Browser';
  return `${browser} · ${os}`;
}

/** 1234567 → „1,2 MB“ */
export function bytesText(n) {
  if (n == null) return '–';
  const units = ['Byte', 'KB', 'MB', 'GB'];
  let i = 0; let v = n;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toLocaleString('de-DE', { maximumFractionDigits: i ? 1 : 0 })} ${units[i]}`;
}

/** 93784 s → „1 Tag 2 Std“ */
export function durationText(sec) {
  if (sec == null) return '–';
  const d = Math.floor(sec / 86400); const h = Math.floor((sec % 86400) / 3600); const m = Math.floor((sec % 3600) / 60);
  if (d) return `${d} ${d === 1 ? 'Tag' : 'Tage'}${h ? ` ${h} Std` : ''}`;
  if (h) return `${h} Std${m ? ` ${m} Min` : ''}`;
  return m ? `${m} Min` : `${sec} Sek`;
}
