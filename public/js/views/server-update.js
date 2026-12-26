// Server aktualisieren (Einstellungen › Systemstatus): nur, wenn die App auf der
// Windows-EXE läuft, und nur für Admins. Die Arbeit macht der Server
// (src/update/UpdateService.js), hier steht der Knopf und wie weit er ist.

import { bytesText } from '../diagnostics.js';
import { $, esc, icon, toast, confirmDialog, fmtDateTime, registerActions, registerChanges } from '../ui.js';

let ctx;
let last = null;
let watching = false;
const SEEN_KEY = 'technik-inventar:serverUpdateGemeldet';

export function initServerUpdate(context) { ctx = context; }

/** Stand vom Server, oder null: kein Admin, kein Server, keine EXE. */
export async function loadServerUpdate({ check = false } = {}) {
  if (ctx.backend.kind !== 'server' || ctx.user()?.role !== 'admin') return null;
  try {
    let s = await ctx.backend.service.updateStatus();
    if (s.supported && check) s = await ctx.backend.service.checkUpdate();
    last = s.supported ? s : null;
    if (last?.step) watch();
    return last;
  } catch { return null; }
}

const STEP = { laden: 'Die neue Version wird geladen', pruefen: 'Die Datei wird geprüft', sichern: 'Die Daten werden gesichert', neustart: 'Der Server startet neu' };

function stepHtml(s) {
  const percent = Math.round((s.progress ?? 0) * 100);
  return `<p role="status"><strong>${STEP[s.step] ?? 'Wird vorbereitet'} …</strong>${s.step === 'laden' ? ` ${percent} %` : ''}</p>
    <progress max="100" ${s.step === 'laden' ? `value="${percent}"` : ''} aria-label="Fortschritt"></progress>
    <p class="muted small">Alle Geräte verbinden sich danach von selbst wieder. Angemeldet bleibt ihr auch.</p>`;
}

export function serverUpdateHtml(s) {
  if (!s) return '';
  return `
    <section class="panel st-card" id="server-update">
      <h2>Server aktualisieren</h2>
      <div data-update-body>${s.step ? stepHtml(s) : `
      ${s.newer ? `
        <p><strong>Version ${s.latest} ist da.</strong> Auf dem Server läuft Version ${s.current}.</p>
        <p><button class="btn primary" data-action="server-update">${icon('download')} Jetzt aktualisieren</button>${s.size ? ` <span class="muted small">lädt ${esc(bytesText(s.size))}</span>` : ''}</p>
        <p class="muted small">Vorher werden die Daten gesichert. Der Server ist etwa eine Minute weg.</p>`
    : s.checkError ? `<p>${esc(s.checkError)}</p>`
      : `<p>Der Server ist auf dem neuesten Stand (Version ${s.current}).${s.checkedAt ? ` <span class="muted small">Geprüft ${esc(fmtDateTime(s.checkedAt))}</span>` : ''}</p>`}
      ${s.error ? `<p class="notice">Das letzte Update hat nicht geklappt: ${esc(s.error)}</p>` : ''}`}</div>
      ${s.autostart === null ? '' : `
      <label class="toggle"><input type="checkbox" data-change="server-autostart" ${s.autostart ? 'checked' : ''}> Server mit Windows starten</label>
      <p class="muted small">Startet, sobald sich am Server-PC jemand bei Windows anmeldet.</p>`}
    </section>`;
}

/** Admins einmal je Version kurz Bescheid geben, egal auf welcher Seite sie sind. */
export async function announceServerUpdate() {
  if (['live', 'mappe'].includes(document.body.dataset.page)) return;
  const s = await loadServerUpdate();
  if (!s?.newer) return;
  try {
    if (localStorage.getItem(SEEN_KEY) === String(s.latest)) return;
    localStorage.setItem(SEEN_KEY, String(s.latest));
  } catch { /* egal */ }
  toast(`Für den Server gibt es Version ${s.latest}.`, 'info', { action: { label: 'Ansehen', run: () => { location.hash = '#/einstellungen/status'; } } });
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Verfolgt ein laufendes Update, bis die neue Version antwortet oder es scheitert. */
async function watch() {
  if (watching) return;
  watching = true;
  const from = last.current;
  try {
    // Zeitlimit: Laden kann bei schlechtem Internet lange dauern, der Neustart nicht.
    let goneSince = null;
    for (;;) {
      await sleep(1000);
      const health = await fetch('api/health', { cache: 'no-store', signal: AbortSignal.timeout?.(3000) }).then((r) => r.json()).catch(() => null);
      if (health?.version && health.version !== from) { location.reload(); return; }
      if (!health) {
        goneSince ??= Date.now();
        if (Date.now() - goneSince > 180000) { toast('Der Server meldet sich nicht. Bitte am Server-PC nachsehen.', 'error'); return; }
        continue;
      }
      goneSince = null;
      let s;
      try { s = await ctx.backend.service.updateStatus(); } catch { continue; }
      last = s;
      if (!s.step) { if (s.error) toast(`Das Update hat nicht geklappt: ${s.error}`, 'error'); ctx.render(); return; }
      const body = $('#server-update [data-update-body]');
      if (body) body.innerHTML = stepHtml(s);
    }
  } finally { watching = false; }
}

registerActions({
  'server-update': async () => {
    if (!(await confirmDialog(`Server auf Version ${last.latest} aktualisieren? Er ist dabei etwa eine Minute nicht erreichbar.`, 'Aktualisieren'))) return;
    last = await ctx.backend.service.installUpdate();
    ctx.render();
    watch();
  },
});

registerChanges({
  'server-autostart': async (el) => {
    const on = el.checked;
    try {
      const s = await ctx.backend.service.setAutostart(on);
      el.checked = Boolean(s.autostart);
      toast(s.autostart ? 'Der Server startet ab jetzt mit Windows.' : 'Der Server startet nicht mehr mit Windows.');
    } catch (err) { el.checked = !on; throw err; }
  },
});
