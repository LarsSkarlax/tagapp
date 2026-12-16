// „Was ist neu“: Nach einem Update erscheint einmal ein Hinweis mit den
// Neuigkeiten seit der Version, die auf diesem Gerät zuletzt gezeigt wurde.
// Die Texte stehen in shared/releases.js.
//
// Gemerkt wird pro Gerät in localStorage (technik-inventar:seen-version).
// Wer die App zum ersten Mal öffnet, bekommt keinen Hinweis – für den ist ja alles neu.
// Während einer Show (Live/Regie) und auf der Druckseite wartet der Hinweis,
// bis man eine andere Seite öffnet.

import { APP_VERSION, RELEASES, releasesSince, releaseDate } from '../shared/releases.js';
import { renderInline } from './markdown.js';
import { $, esc, registerActions } from './ui.js';

const KEY = 'technik-inventar:seen-version';
const PREFIX = 'technik-inventar:';
const QUIET_PAGES = new Set(['live', 'mappe', 'anmelden']);
const MAX_SHOWN = 3;

const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const write = (v) => { try { localStorage.setItem(KEY, String(v)); } catch { /* egal */ } };

let seen = APP_VERSION;

/** Beim Start aufrufen, bevor die App selbst etwas in localStorage schreibt. */
export function initWhatsNew() {
  const stored = Number(read());
  if (stored) { seen = stored; return; }
  // Noch nie gemerkt: Wurde die App hier schon benutzt (Anmeldung, Dunkel-Modus …)?
  // Dann war es eine Version vor diesem Hinweis – die aktuelle Neuigkeit zeigen.
  let usedBefore = false;
  try {
    for (let i = 0; i < localStorage.length; i++) if (localStorage.key(i)?.startsWith(PREFIX)) usedBefore = true;
  } catch { /* privates Fenster o. Ä. */ }
  seen = usedBefore ? APP_VERSION - 1 : APP_VERSION;
  if (!usedBefore) write(APP_VERSION);
}

/** HTML für eine Version (Dialog und Systemstatus). */
export function releaseHtml(r) {
  return `
    <article class="release">
      <h3>${esc(r.title)} <span class="muted small">Version ${r.version} · ${esc(releaseDate(r))}</span></h3>
      <ul>${r.items.map((i) => `<li>${renderInline(i)}</li>`).join('')}</ul>
    </article>`;
}

/** Hinweis öffnen. Ohne Liste: die letzten drei Versionen. */
export function openWhatsNew(list = RELEASES.slice(0, MAX_SHOWN), { afterUpdate = false } = {}) {
  const dlg = $('#whatsnew-dialog');
  if (!dlg || !list.length) return;
  $('#whatsnew-title', dlg).textContent = afterUpdate ? 'Neu in der App' : 'Was ist neu?';
  $('#whatsnew-intro', dlg).textContent = afterUpdate
    ? `Die App wurde auf Version ${APP_VERSION} aktualisiert.`
    : `Du nutzt Version ${APP_VERSION}.`;
  $('#whatsnew-body', dlg).innerHTML = list.map(releaseHtml).join('');
  if (!dlg.open) dlg.showModal();
  dlg.querySelector('button[value=ok]')?.focus();
  seen = APP_VERSION;
  write(APP_VERSION);
}

/** Nach jedem Seitenwechsel: gibt es Ungesehenes und passt es gerade? */
export function maybeShowWhatsNew(page) {
  if (seen >= APP_VERSION || QUIET_PAGES.has(page) || document.querySelector('dialog[open]')) return;
  if (document.documentElement.classList.contains('ss-open')) return;
  openWhatsNew(releasesSince(seen).slice(0, MAX_SHOWN), { afterUpdate: true });
}

registerActions({ 'whats-new': () => openWhatsNew() });

// Ein Link im Hinweis (z. B. „Einstellungen › Systemstatus“) schließt ihn.
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('#whatsnew-dialog a[href^="#/"]');
  if (a) a.closest('dialog').close();
});
