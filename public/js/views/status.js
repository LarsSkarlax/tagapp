// Einstellungen › Systemstatus: Läuft alles? Version, Verbindung, Echtzeit,
// Uhrzeit, Push, Speicher, Sicherung und Fehler auf einen Blick – mit Ampel
// oben und einem Fehlerbericht zum Kopieren. Dazu alle Neuigkeiten (whatsnew.js).

import { APP_VERSION, RELEASES, releaseDate } from '../../shared/releases.js';
import { ROLE_LABEL } from '../../shared/inventory.js';
import {
  recentErrors, lastBackup, pingServer, storageInfo, offlineInfo, latestVersion, isInstalled, deviceText,
  bytesText, durationText, withTimeout,
} from '../diagnostics.js';
import { releaseHtml } from '../whatsnew.js';
import { serverUpdateHtml, loadServerUpdate } from './server-update.js';
import { $, esc, toast, fmtDateTime, registerActions, icon } from '../ui.js';

let ctx;
/** Ergebnis von „Auf Updates prüfen“ (bleibt bis zum Neuladen stehen). */
let updateCheck = null;
const BACKUP_WARN_DAYS = 7;

export function initStatus(context) { ctx = context; }

const PUSH_TEXT = {
  'no-server': 'nur mit Server', insecure: 'nur über https://', 'ios-install': 'erst zum Home-Bildschirm hinzufügen',
  unsupported: 'vom Browser nicht unterstützt', login: 'nicht angemeldet', guest: 'nicht für Gäste',
  denied: 'blockiert', off: 'aus', on: 'an',
};

const ago = (iso) => {
  if (!iso) return null;
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86400000);
  return days <= 0 ? 'heute' : days === 1 ? 'gestern' : `vor ${days} Tagen`;
};

/** Alles einsammeln. Jede Abfrage hat ein Zeitlimit, damit die Seite nie hängt. */
async function collect() {
  const { backend } = ctx;
  const svc = backend.service;
  const server = backend.kind === 'server';
  const [ping, sys, storage, offline, push, counts, serverBackups, serverUpdate] = await Promise.all([
    server ? pingServer() : null,
    server && ctx.user() ? withTimeout(svc.systemInfo?.(), 4000) : null,
    storageInfo(),
    offlineInfo(),
    withTimeout(backend.push.state(), 4000, 'unsupported'),
    withTimeout(Promise.all([svc.listItems(), svc.listEvents(), svc.listLocations(), svc.listArticles()]), 5000),
    server && ctx.user()?.role === 'admin' ? withTimeout(svc.backupStatus?.(), 4000) : null,
    withTimeout(loadServerUpdate(), 4000),
  ]);
  return {
    server, ping, sys, storage, offline, push, counts, serverBackups, serverUpdate,
    connected: backend.isConnected(),
    offsetSec: server ? Math.round((backend.serverNow() - Date.now()) / 1000) : 0,
    backup: lastBackup(),
    errors: recentErrors(),
    user: ctx.user(),
  };
}

/** Ampel: was sollte man sich ansehen? [{ level: 'bad'|'warn', text }] */
function problems(s) {
  const list = [];
  if (ctx.backend.serverWanted) list.push({ level: 'bad', text: 'Der Server ist nicht erreichbar, es wird nur auf diesem Gerät gespeichert.' });
  if (s.server && !s.ping?.ok) list.push({ level: 'bad', text: 'Der Server antwortet gerade nicht. Änderungen kommen evtl. nicht an.' });
  if (s.server && s.ping?.ok && !s.connected) list.push({ level: 'warn', text: 'Die Echtzeit-Verbindung ist unterbrochen. Andere Geräte erscheinen erst nach ein paar Sekunden, die Regie evtl. verzögert.' });
  if (s.server && s.ping?.ok && s.ping.ms > 1500) list.push({ level: 'warn', text: `Der Server antwortet langsam (${s.ping.ms} ms). Ist das WLAN schwach?` });
  if (Math.abs(s.offsetSec) >= 5) list.push({ level: 'warn', text: `Die Uhr dieses Geräts geht ${Math.abs(s.offsetSec)} Sekunden ${s.offsetSec > 0 ? 'nach' : 'vor'}. Live-Zeiten nutzen trotzdem die Serverzeit.` });
  if (s.storage?.quota && s.storage.usage / s.storage.quota > 0.8) list.push({ level: 'warn', text: 'Der Speicher dieses Browsers ist fast voll.' });
  if (!s.server && s.storage && s.storage.persisted === false) list.push({ level: 'warn', text: 'Der Browser darf die Daten bei Platzmangel löschen. Regelmäßig eine Sicherung speichern!' });
  const isAdmin = s.user?.role === 'admin' || (!s.server && !ctx.backend.session.hasUsers);
  if (isAdmin && !s.server && (!s.backup || Date.now() - Date.parse(s.backup) > BACKUP_WARN_DAYS * 86400000)) {
    list.push({ level: 'warn', text: s.backup ? `Die letzte Sicherung von diesem Gerät ist ${ago(s.backup)} gespeichert worden.` : 'Von diesem Gerät wurde noch keine Sicherung gespeichert.' });
  }
  const sb = s.serverBackups;
  if (sb && !sb.settings.enabled) list.push({ level: 'warn', text: 'Die automatische Sicherung des Servers ist ausgeschaltet.' });
  if (sb?.lastError) list.push({ level: 'bad', text: `Die letzte automatische Sicherung ist fehlgeschlagen: ${sb.lastError.message}` });
  if (sb?.settings.enabled && !sb.lastError && (!sb.backups[0] || Date.now() - Date.parse(sb.backups[0].createdAt) > (sb.settings.frequency === 'weekly' ? 15 : BACKUP_WARN_DAYS) * 86400000)
    && Date.parse(sb.nextAt) < Date.now()) {
    list.push({ level: 'warn', text: sb.backups[0] ? `Die letzte Sicherung des Servers ist ${ago(sb.backups[0].createdAt)} angelegt worden.` : 'Der Server hat noch keine Sicherung angelegt.' });
  }
  if (s.serverUpdate?.newer) list.push({ level: 'warn', text: `Für den Server gibt es Version ${s.serverUpdate.latest}.` });
  if (updateCheck?.newer) list.push({ level: 'warn', text: `Version ${updateCheck.latest} ist verfügbar, bitte neu laden.` });
  if (s.errors.length) list.push({ level: 'warn', text: `${s.errors.length === 1 ? 'Ein Fehler ist' : `${s.errors.length} Fehler sind`} seit dem Start aufgetreten (siehe unten).` });
  return list;
}

const row = (label, value, level = '') => `<div class="kv-row ${level}"><dt>${esc(label)}</dt><dd>${value}</dd></div>`;
const dot = (level) => `<span class="st-dot ${level}" aria-hidden="true"></span>`;

export async function sectionStatus() {
  const s = await collect();
  const list = problems(s);
  const worst = list.some((p) => p.level === 'bad') ? 'bad' : list.length ? 'warn' : 'ok';
  const current = RELEASES.find((r) => r.version === APP_VERSION);
  const c = s.counts;
  const user = s.user;

  const summary = `
    <section class="panel st-summary st-${worst}">
      <h2>${dot(worst)} ${worst === 'ok' ? 'Alles in Ordnung' : worst === 'bad' ? 'Bitte prüfen' : 'Fast alles in Ordnung'}</h2>
      ${list.length ? `<ul class="st-problems">${list.map((p) => `<li class="${p.level}">${esc(p.text)}</li>`).join('')}</ul>`
      : '<p class="muted small">Verbindung, Speicher und App-Version sehen gut aus.</p>'}
      <div class="st-actions">
        <button class="btn" data-action="status-refresh">${icon('rotate')} Neu prüfen</button>
        <button class="btn" data-action="status-update">${icon('download')} Auf Updates prüfen</button>
        ${updateCheck?.newer ? `<button class="btn primary" data-action="status-reload">Jetzt neu laden (Version ${updateCheck.latest})</button>` : ''}
        <button class="btn" data-action="status-copy">${icon('clipboard')} Fehlerbericht kopieren</button>
      </div>
      ${updateCheck && !updateCheck.newer ? `<p class="muted small">${updateCheck.latest ? `Das ist die neueste Version (${updateCheck.latest}).` : 'Die neueste Version konnte gerade nicht abgefragt werden.'}</p>` : ''}
    </section>`;

  const server = serverUpdateHtml(s.serverUpdate);

  const app = `
    <section class="panel st-card">
      <h2>App</h2>
      <dl class="kv">
        ${row('Version', `${APP_VERSION}${current ? ` vom ${esc(releaseDate(current))}` : ''} <button class="link kv-link" data-action="whats-new">Was ist neu?</button>`)}
        ${row('Offline-Speicher', !s.offline.supported ? 'vom Browser nicht unterstützt'
    : s.offline.active ? `aktiv${s.offline.cache ? ` (${esc(s.offline.cache)})` : ''}, startet auch ohne Netz` : 'noch nicht aktiv (einmal neu laden)', s.offline.supported && !s.offline.active ? 'warn' : '')}
        ${row('Als App installiert', isInstalled() ? 'ja' : 'nein, läuft im Browser')}
        ${row('Gerät', esc(deviceText()))}
        ${row('Bildschirm', `${window.innerWidth} × ${window.innerHeight} px`)}
      </dl>
    </section>`;

  const conn = `
    <section class="panel st-card">
      <h2>Verbindung</h2>
      <dl class="kv">
        ${row('Daten liegen', s.server ? 'auf dem gemeinsamen Server' : 'nur auf diesem Gerät', ctx.backend.serverWanted ? 'bad' : '')}
        ${s.server ? `
          ${row('Server', s.ping?.ok ? `erreichbar (${s.ping.ms} ms)` : 'antwortet nicht', s.ping?.ok ? (s.ping.ms > 1500 ? 'warn' : 'ok') : 'bad')}
          ${row('Echtzeit', s.connected ? 'verbunden, Änderungen und GO kommen sofort an' : 'unterbrochen, wird neu verbunden', s.connected ? 'ok' : 'warn')}
          ${row('Uhrzeit', Math.abs(s.offsetSec) < 2 ? 'stimmt mit dem Server überein' : `Gerät geht ${Math.abs(s.offsetSec)} s ${s.offsetSec > 0 ? 'nach' : 'vor'}`, Math.abs(s.offsetSec) >= 5 ? 'warn' : '')}
          ${s.sys ? `
            ${row('Server läuft seit', `${esc(durationText(s.sys.uptimeSec))} (${esc(fmtDateTime(s.sys.startedAt))})`)}
            ${row('Geräte gerade verbunden', String(s.sys.liveClients))}
            ${s.sys.dataBytes != null ? row('Datendatei', `${esc(bytesText(s.sys.dataBytes))}, zuletzt gespeichert ${esc(fmtDateTime(s.sys.dataSavedAt))}`) : ''}
            ${row('Node.js', esc(s.sys.node))}` : ''}` : ''}
        ${row('Angemeldet', user ? `${esc(user.displayName)} (${esc(ROLE_LABEL[user.role] ?? user.role)})` : 'nein')}
        ${row('Benachrichtigungen', `${esc(PUSH_TEXT[s.push] ?? s.push)}${s.sys?.pushDevices ? `, ${s.sys.pushDevices} ${s.sys.pushDevices === 1 ? 'Gerät' : 'Geräte'} mit deinem Konto` : ''}`, s.push === 'on' ? 'ok' : s.push === 'denied' ? 'warn' : '')}
      </dl>
    </section>`;

  const data = `
    <section class="panel st-card">
      <h2>Daten und Speicher</h2>
      <dl class="kv">
        ${c ? row('Inhalt', `${c[0].length} Geräte und Material, ${c[1].length} Veranstaltungen, ${c[2].length} Lagerorte, ${c[3].length} Anleitungen`) : row('Inhalt', 'konnte nicht geladen werden', 'warn')}
        ${s.storage ? row('Speicher im Browser', `${esc(bytesText(s.storage.usage))} von ${esc(bytesText(s.storage.quota))} belegt${s.storage.persisted ? ', dauerhaft' : s.storage.persisted === false ? ', nicht dauerhaft' : ''}`,
    s.storage.quota && s.storage.usage / s.storage.quota > 0.8 ? 'warn' : '') : ''}
        ${s.serverBackups ? row('Automatische Sicherung', s.serverBackups.settings.enabled
    ? `an, ${s.serverBackups.backups[0] ? `letzte ${esc(fmtDateTime(s.serverBackups.backups[0].createdAt))} (${ago(s.serverBackups.backups[0].createdAt)}), ${s.serverBackups.backups.length} vorhanden` : 'noch keine'}`
    : 'aus', s.serverBackups.lastError ? 'bad' : s.serverBackups.settings.enabled ? 'ok' : 'warn') : ''}
        ${row('Letzte Sicherung von hier', s.backup ? `${esc(fmtDateTime(s.backup))} (${ago(s.backup)})` : 'noch keine')}
      </dl>
      <p class="muted small">Sicherungen stellt ein Admin unter <a href="#/einstellungen/daten">Daten und Sicherung</a> ein.${s.server ? ' Der Server sichert automatisch nach Zeitplan, mit Fotos und Anhängen.' : ''}</p>
    </section>`;

  const errs = `
    <section class="panel st-card">
      <h2>Fehler seit dem Start</h2>
      ${s.errors.length ? `<ul class="st-errors">${s.errors.map((e) => `<li><span class="muted small">${e.at.toLocaleTimeString('de-DE')}${e.count > 1 ? `, ${e.count} ×` : ''}${e.where ? `, ${esc(e.where)}` : ''}</span><br>${esc(e.text)}</li>`).join('')}</ul>`
      : '<p class="muted small">Keine. Fehler, die hier auftauchen, kommen mit „Fehlerbericht kopieren“ in den Bericht.</p>'}
      <details class="st-report"><summary>Bericht ansehen</summary><pre id="status-report">${esc(reportText(s, list))}</pre></details>
    </section>`;

  const news = `
    <section class="panel st-card" id="neuigkeiten">
      <h2>Neuigkeiten</h2>
      ${RELEASES.map(releaseHtml).join('')}
    </section>`;

  return `
    ${summary}
    <div class="cols even"><div class="stack">${server}${conn}${errs}</div><div class="stack">${app}${data}</div></div>
    ${news}`;
}

/** Klartext für eine Fehlermeldung (z. B. per Messenger an die Leitung). */
function reportText(s, list) {
  const c = s.counts;
  const lines = [
    `Technik AG – Systemstatus vom ${new Date().toLocaleString('de-DE')}`,
    `Version: ${APP_VERSION}${updateCheck?.newer ? ` (neu verfügbar: ${updateCheck.latest})` : ''}`,
    `Gerät: ${deviceText()}, ${window.innerWidth}×${window.innerHeight}, ${isInstalled() ? 'installiert' : 'im Browser'}`,
    `Offline-Speicher: ${s.offline.active ? `aktiv ${s.offline.cache ?? ''}` : 'nicht aktiv'}`,
    `Daten: ${s.server ? 'Server' : 'nur dieses Gerät'}${ctx.backend.serverWanted ? ' (Server nicht erreichbar!)' : ''}`,
  ];
  if (s.server) {
    lines.push(`Server: ${s.ping?.ok ? `erreichbar, ${s.ping.ms} ms` : 'antwortet nicht'}, Echtzeit: ${s.connected ? 'verbunden' : 'unterbrochen'}, Uhr: ${s.offsetSec >= 0 ? '+' : ''}${s.offsetSec} s`);
    if (s.sys) lines.push(`Server läuft seit ${durationText(s.sys.uptimeSec)}, ${s.sys.liveClients} ${s.sys.liveClients === 1 ? 'Gerät' : 'Geräte'} verbunden, Node ${s.sys.node}${s.sys.dataBytes != null ? `, Datei ${bytesText(s.sys.dataBytes)}` : ''}`);
  }
  lines.push(`Angemeldet: ${s.user ? `${s.user.displayName} (${ROLE_LABEL[s.user.role] ?? s.user.role})` : 'nein'}, Push: ${PUSH_TEXT[s.push] ?? s.push}`);
  if (c) lines.push(`Inhalt: ${c[0].length} Geräte, ${c[1].length} Veranstaltungen, ${c[2].length} Lagerorte, ${c[3].length} Anleitungen`);
  if (s.storage) lines.push(`Speicher: ${bytesText(s.storage.usage)} von ${bytesText(s.storage.quota)}${s.storage.persisted ? ', dauerhaft' : ''}`);
  lines.push(`Letzte Sicherung von hier: ${s.backup ? fmtDateTime(s.backup) : 'keine'}`);
  lines.push(`Seite: ${location.pathname}${location.hash}`);
  lines.push('', list.length ? 'Hinweise:' : 'Hinweise: keine');
  for (const p of list) lines.push(`- ${p.text}`);
  lines.push('', s.errors.length ? 'Fehler seit dem Start:' : 'Fehler seit dem Start: keine');
  for (const e of s.errors) lines.push(`- ${e.at.toLocaleTimeString('de-DE')}${e.count > 1 ? ` (${e.count}×)` : ''}${e.where ? ` [${e.where}]` : ''}: ${e.text}`);
  return lines.join('\n');
}

registerActions({
  'status-refresh': () => { ctx.render(); toast('Neu geprüft.'); },
  'status-update': async () => {
    toast('Suche nach Updates …');
    const [latest] = await Promise.all([latestVersion(), loadServerUpdate({ check: true })]);
    updateCheck = { latest, newer: Boolean(latest && latest > APP_VERSION) };
    // Den Service Worker gleich mit aktualisieren, damit die neue Version offline bereitliegt.
    if (updateCheck.newer) navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
    ctx.render();
  },
  'status-reload': () => location.reload(),
  'status-copy': async () => {
    const text = $('#status-report')?.textContent ?? '';
    try {
      await navigator.clipboard.writeText(text);
      toast('Fehlerbericht kopiert, jetzt z. B. in eine Nachricht einfügen.');
    } catch {
      // Ohne Erlaubnis für die Zwischenablage (z. B. ohne https): Bericht aufklappen und markieren.
      const box = $('#status-report');
      if (!box) return;
      box.closest('details').open = true;
      getSelection().selectAllChildren(box);
      toast('Kopieren ging nicht automatisch. Der Bericht ist markiert, bitte selbst kopieren.', 'error');
    }
  },
});
