// Bereich „Einstellungen“ (⚙︎ oben) mit Unter-Reitern:
//   Dieses Gerät      – Benachrichtigungen, Darstellung, Studio-Uhr, Als App installieren (gilt nur hier)
//   Daten & Sicherung – Speicherort, Datei, automatische Sicherung (views/backups.js), Sicherung (gilt für alle)
//   Benutzer          – Benutzer anlegen/ändern, eigenes Passwort, Team-Labels (Licht, Ton …)
//   Verlauf           – alle Änderungen, neueste zuerst
//   Papierkorb        – Gelöschtes 30 Tage wiederherstellen (views/trash.js)
//   Systemstatus      – läuft alles? Version, Verbindung, Speicher, Fehlerbericht, Neuigkeiten (views/status.js)
// Vorlagen für Veranstaltungen (Kanalbelegung, Bühnen-Bausteine) stehen unter
// Veranstaltungen › Vorlagen (views/templates.js).

import { ROLES, ROLE_LABEL, ROLE_INFO, SUGGESTED_TEAMS } from '../../shared/inventory.js';
import { getStorageMode, setStorageMode } from '../backend.js';
import { getTheme, setTheme, getContrast, setContrast } from '../theme.js';
import { IDLE_CHOICES, getIdleMinutes, setIdleMinutes, getKeepAwake, setKeepAwake, idleLabel, openScreensaver } from '../screensaver.js';
import { sectionStatus } from './status.js';
import { sectionTrash } from './trash.js';
import { backupBlock } from './backups.js';
import { noteBackup } from '../diagnostics.js';
import { LinkedFile, canLinkFile, downloadJson, pickJsonFile } from '../storage/file-sync.js';
import {
  $, actions, esc, today, toast, confirmDialog, registerActions, registerChanges, historyHtml, loginHint, fmtDateTime, labelPills, areaHead, icon,
} from '../ui.js';

export const linkedFile = new LinkedFile();
let ctx; // { backend, render, renderStatus, handleError, canEdit, user }
const svc = () => ctx.backend.service;
const historyState = { limit: 200 };

const SECTIONS = [
  { id: 'geraet', label: 'Dieses Gerät', icon: 'sun', render: sectionDevice },
  { id: 'daten', label: 'Daten & Sicherung', icon: 'shelf', render: sectionData },
  { id: 'benutzer', label: 'Benutzer', icon: 'users', render: sectionUsers },
  { id: 'verlauf', label: 'Verlauf', icon: 'clock', render: sectionHistory },
  { id: 'papierkorb', label: 'Papierkorb', icon: 'trash', render: sectionTrash },
  { id: 'status', label: 'Systemstatus', icon: 'info', render: sectionStatus },
];
const OLD_SECTIONS = { allgemein: 'geraet' }; // alte Lesezeichen

export function initSettings(context) {
  ctx = context;
  $('#user-form').addEventListener('submit', saveUser);
  $('#user-form').elements.role.addEventListener('change', (e) => updateRegieRow(e.target.form));
}

export async function viewSettings(sectionId) {
  const wanted = OLD_SECTIONS[sectionId] ?? sectionId;
  const section = SECTIONS.find((s) => s.id === wanted) ?? SECTIONS[0];
  const tabs = SECTIONS.map((x) => ({ ...x, href: `#/einstellungen/${x.id}` }));
  return `
    ${areaHead('Einstellungen', tabs, section.id)}
    ${await section.render()}`;
}

// ---------- Dieses Gerät ----------

async function sectionDevice() {
  const theme = getTheme();
  return `
    <p class="muted">Diese Einstellungen gelten nur für dieses Gerät und diesen Browser.</p>
    ${await pushBlock()}
    <section class="card pad">
      <h2>Darstellung</h2>
      <p class="muted small">„Dunkel“ ist extra gedimmt für die Arbeit hinter der Bühne. Umschalten geht auch jederzeit oben mit dem Mond-/Sonnen-Knopf.</p>
      ${[['auto', 'Automatisch (wie das Gerät)'], ['dark', 'Dunkel'], ['light', 'Hell']].map(([v, label]) =>
        `<label class="radio"><input type="radio" name="theme" value="${v}" data-change="theme" ${theme === v ? 'checked' : ''}> ${label}</label>`).join('')}
      <h3>Kontrast</h3>
      <p class="muted small">„Hoch“ zeigt alles in kräftigem Schwarz/Weiß mit deutlichen Linien – gut bei Sonne, auf kleinen Bildschirmen und für die Kanalbelegung am Pult. Klappt mit Hell und Dunkel.</p>
      ${[['normal', 'Normal'], ['high', 'Hoch (High Contrast)']].map(([v, label]) =>
        `<label class="radio"><input type="radio" name="contrast" value="${v}" data-change="contrast" ${getContrast() === v ? 'checked' : ''}> ${label}</label>`).join('')}
    </section>
    ${screensaverBlock()}
    <section class="card pad">
      <h2>Als App installieren</h2>
      <p class="muted small"><strong>iPad/iPhone:</strong> In Safari auf „Teilen“ → „Zum Home-Bildschirm“. <strong>Android:</strong> In Chrome im Menü „App installieren“. <strong>Windows/Mac:</strong> In Chrome/Edge rechts in der Adressleiste auf das Installieren-Symbol.</p>
    </section>`;
}

/** Bildschirmschoner „Studio-Uhr“ (js/screensaver.js). */
function screensaverBlock() {
  const minutes = getIdleMinutes();
  const choices = IDLE_CHOICES.includes(minutes) ? IDLE_CHOICES : [...IDLE_CHOICES, minutes].sort((a, b) => a - b);
  return `
    <section class="card pad" id="studio-uhr">
      <h2>Studio-Uhr (Bildschirmschoner)</h2>
      <p class="muted small">Wird die App eine Weile nicht bedient, erscheint eine große Uhr mit Sekundenkranz. Daneben stehen Beginn und Ende der nächsten Show mit Countdown – praktisch am Pult oder auf einem iPad an der Bühne. Beenden: tippen oder eine Taste drücken. In der Live-Ansicht und bei offenen Fenstern startet sie nicht von selbst.</p>
      <div class="row ss-settings">
        <label>Starten<select data-change="screensaver-minutes">
          ${choices.map((m) => `<option value="${m}" ${m === minutes ? 'selected' : ''}>${idleLabel(m)} ohne Bedienung</option>`).join('').replace('>Aus ohne Bedienung<', '>Aus (nur von Hand)<')}
        </select></label>
      </div>
      ${'wakeLock' in navigator ? `<label class="check-option"><input type="checkbox" data-change="screensaver-awake" ${getKeepAwake() ? 'checked' : ''}> Bildschirm anlassen, solange die Uhr läuft</label>
      <p class="muted small">Sonst schaltet das Gerät den Bildschirm nach seiner eigenen Zeit trotzdem aus.</p>` : ''}
      <button class="btn" data-action="screensaver-now">${icon('clock')} Uhr jetzt zeigen</button>
    </section>`;
}

registerActions({ 'screensaver-now': () => openScreensaver({ fullscreen: true }) });
registerChanges({
  'screensaver-minutes': (el) => { setIdleMinutes(Number(el.value)); toast(Number(el.value) ? `Studio-Uhr: ${idleLabel(Number(el.value)).toLowerCase()} ohne Bedienung.` : 'Studio-Uhr startet nicht mehr von selbst.'); },
  'screensaver-awake': (el) => setKeepAwake(el.checked),
});

// ---------- Daten & Sicherung ----------

async function sectionData() {
  const { backend } = ctx;
  const mode = getStorageMode();
  const isAdmin = ctx.user()?.role === 'admin';
  const noUsers = !backend.session.hasUsers;
  const fileBlock = backend.kind !== 'local' ? '' : canLinkFile() ? `
    <section class="card pad">
      <h2>Mit Datei arbeiten</h2>
      <p class="muted small">Chrome und Edge können direkt in eine Datei speichern (z. B. in einem OneDrive- oder Schul-Ordner). Jede Änderung wird sofort hineingeschrieben.</p>
      ${linkedFile.status === 'linked' ? `<p>Verbunden mit <strong>${esc(linkedFile.name)}</strong>${linkedFile.lastSaved ? `, zuletzt gespeichert ${linkedFile.lastSaved.toLocaleTimeString('de-DE')}` : ''}.</p>
        <button class="btn" data-action="unlink-file">Trennen</button>`
      : linkedFile.status === 'needs-permission' ? `<p>Die Datei <strong>${esc(linkedFile.name)}</strong> braucht erneut deine Erlaubnis.</p>
        <button class="btn primary" data-action="regain-file">Wieder verbinden</button> <button class="btn" data-action="unlink-file">Trennen</button>`
      : isAdmin || noUsers ? '<button class="btn primary" data-action="open-file">Datei öffnen …</button> <button class="btn" data-action="new-file">Neue Datei anlegen …</button>'
      : loginHint('Um eine Datei zu verbinden, bitte als Admin')}
    </section>` : `
    <section class="card pad">
      <h2>Mit Datei arbeiten</h2>
      <p class="muted small">Dieser Browser kann nicht direkt in eine Datei speichern (das geht nur in Chrome/Edge am Computer). Die Daten liegen sicher im Speicher dieses Geräts. Nutze „Sicherung speichern“, um eine Datei zu erhalten, z. B. für iCloud oder zum Weitergeben.</p>
    </section>`;

  return `
    <section class="card pad">
      <h2>Wo liegen die Daten?</h2>
      <p>Aktuell: <strong>${backend.kind === 'server' ? 'auf dem gemeinsamen Server (alle Geräte sehen dasselbe)' : 'nur auf diesem Gerät'}</strong>.</p>
      ${backend.serverWanted ? '<p class="warn">Der Server ist gerade nicht erreichbar, deshalb wird lokal gearbeitet.</p>' : ''}
      ${backend.kind === 'local' ? '<p class="muted small">Hinweis: Ohne Server ist die Anmeldung nur eine Sperre in der App. Wirklich geschützt sind die Daten erst mit dem gemeinsamen Server.</p>' : ''}
      <label class="radio"><input type="radio" name="mode" value="auto" data-change="storage-mode" ${mode === 'auto' ? 'checked' : ''}> Automatisch (Server, wenn vorhanden)</label>
      <label class="radio"><input type="radio" name="mode" value="local" data-change="storage-mode" ${mode === 'local' ? 'checked' : ''}> Immer nur auf diesem Gerät</label>
    </section>
    ${fileBlock}
    ${await backupBlock()}
    <section class="card pad">
      <h2>Sicherung als Datei</h2>
      <p class="muted small">Speichert alle Daten (Inventar, Lager, Veranstaltungen, Benutzer, Verlauf, Papierkorb) als JSON-Datei auf diesem Gerät bzw. stellt eine solche Sicherung wieder her. Beim Einlesen wird der aktuelle Stand ersetzt${backend.kind === 'server' ? ', der Server sichert ihn vorher automatisch' : ''}. Fotos und Datei-Anhänge sind in dieser Datei nicht enthalten${backend.kind === 'server' ? ', die stecken in den automatischen Sicherungen oben' : ''}. Für eine Tabelle zum Weitergeben gibt es den <a href="#/inventar">Excel-Export im Inventar</a>.</p>
      ${isAdmin || noUsers ? `
        ${isAdmin ? '<button class="btn" data-action="export-json">Sicherung speichern</button>' : ''}
        <button class="btn" data-action="import-json">Sicherung einlesen …</button>`
      : '<p class="muted small">Nur für Admins.</p>'}
    </section>`;
}

/** Push-Benachrichtigungen auf diesem Gerät ein-/ausschalten. */
async function pushBlock() {
  const push = ctx.backend.push;
  const state = await push.state().catch(() => 'unsupported');
  const ios = push.isIOS();
  const body = {
    'no-server': '<p class="muted small">Benachrichtigungen gibt es nur mit dem gemeinsamen Server, denn der verschickt sie.</p>',
    insecure: '<p class="muted small">Benachrichtigungen gehen nur, wenn die App über <strong>https://</strong> geöffnet wird (oder am Server-Rechner über localhost).</p>',
    'ios-install': `<p>Auf iPhone und iPad gibt es Benachrichtigungen nur in der <strong>installierten App</strong> (ab iOS/iPadOS 16.4):</p>
      <ol class="small"><li>In Safari auf „Teilen“ tippen, dann „Zum Home-Bildschirm“.</li><li>Die App über das neue Symbol auf dem Home-Bildschirm öffnen.</li><li>Hier unter Einstellungen „Einschalten“ tippen und erlauben.</li></ol>`,
    unsupported: '<p class="muted small">Dieser Browser kann keine Push-Benachrichtigungen. Offene Plätze stehen trotzdem auf der Startseite unter „Leute gesucht“.</p>',
    login: '<p class="muted small">Bitte zuerst <button class="link" data-action="login">anmelden</button>. Benachrichtigungen gehören immer zu deinem Konto.</p>',
    guest: '<p class="muted small">Benachrichtigungen („Leute gesucht“) gibt es für Mitglieder der AG, nicht für Gast-Konten.</p>',
    denied: `<p class="warn small">Benachrichtigungen sind für diese App blockiert.</p><p class="muted small">${ios ? 'iPhone/iPad: Einstellungen → Mitteilungen → Technik AG.' : 'Im Browser auf das Schloss-Symbol links neben der Adresse tippen und Benachrichtigungen erlauben, dann neu laden.'}</p>`,
    off: '<p>Auf diesem Gerät sind Benachrichtigungen <strong>aus</strong>.</p><button class="btn primary" data-action="push-enable">Einschalten</button>',
    on: '<p>Auf diesem Gerät sind Benachrichtigungen <strong>an</strong>.</p><button class="btn" data-action="push-test">Test schicken</button> <button class="btn" data-action="push-disable">Ausschalten</button>',
  }[state] ?? '';
  return `
    <section class="card pad">
      <h2>Benachrichtigungen</h2>
      <p class="muted small">Wenn eine Veranstaltung angelegt wird und noch Leute gesucht werden (z. B. 1× Licht, 3× Auf-/Abbau), kommt eine Push-Nachricht. Antippen öffnet die Veranstaltung, dort trägst du dich ein. Gilt nur für dieses Gerät, beim Abmelden wird es ausgeschaltet.</p>
      ${body}
    </section>`;
}

// ---------- Benutzer ----------

async function sectionUsers() {
  const me = ctx.user();
  if (!me) {
    return ctx.backend.session.hasUsers ? loginHint('Um Benutzer zu sehen,')
      : '<section class="card pad"><p>Es gibt noch keine Benutzer.</p><button class="btn primary" data-action="login">Ersten Admin anlegen</button></section>';
  }
  const isAdmin = me.role === 'admin';
  const users = await svc().listUsers();
  return `
    <div class="toolbar">
      <p class="muted small">Angemeldet als <strong>${esc(me.displayName)}</strong> (${esc(ROLE_LABEL[me.role])}${me.role === 'mitglied' && me.regie ? ', darf Regie führen' : ''}). ${isAdmin ? 'Admins können Benutzer anlegen, Rollen und Regie-Recht vergeben und Passwörter zurücksetzen.' : 'Neue Benutzer legt ein Admin an.'}</p>
      <div class="toolbar-actions">
        <button class="btn" data-action="edit-user" data-id="${esc(me.id)}">Mein Konto</button>
        ${isAdmin ? '<button class="btn primary" data-action="new-user">+ Benutzer</button>' : ''}
      </div>
    </div>
    ${isAdmin ? rightsOverview() : ''}
    ${teamOverview(users)}
    <h3>Alle Benutzer</h3>
    <ul class="list">${users.map((u) => `
      <li class="card item ${u.active ? '' : 'inactive'}">
        <div class="item-main">
          <strong>${esc(u.displayName)}</strong>
          <span class="muted small">${esc(u.username)} · seit ${esc(fmtDateTime(u.createdAt).slice(0, 10))}</span>
          ${u.teams?.length ? `<span class="labels">${labelPills(u.teams)}</span>` : ''}
        </div>
        <div class="item-side">
          ${u.active ? '' : '<span class="pill">deaktiviert</span>'}
          ${u.role === 'mitglied' && u.regie ? '<span class="pill pill-regie" title="Darf im Live-Script weiterschalten">🎬 Regie</span>' : ''}
          <span class="pill ${u.role === 'admin' ? 'pill-admin' : u.role === 'gast' ? 'pill-guest' : ''}">${esc(ROLE_LABEL[u.role] ?? u.role)}</span>
          ${isAdmin || u.id === me.id ? `<button class="btn small" data-action="edit-user" data-id="${esc(u.id)}">Ändern</button>` : ''}
        </div>
      </li>`).join('')}</ul>`;
}

/** Was darf welche Rolle? Für Admins beim Vergeben der Rechte. */
function rightsOverview() {
  return `
    <details class="card pad rights">
      <summary><strong>Wer darf was?</strong></summary>
      <ul class="rights-list">
        ${ROLES.slice().reverse().map((r) => `<li><span class="pill ${r === 'admin' ? 'pill-admin' : r === 'gast' ? 'pill-guest' : ''}">${ROLE_LABEL[r]}</span> ${esc(ROLE_INFO[r])}</li>`).join('')}
        <li><span class="pill pill-regie">🎬 Regie</span> Zusatzrecht für einzelne Mitglieder: im Live-Script weiterschalten (GO). Den Ablauf bearbeiten dürfen alle Mitglieder.</li>
      </ul>
      <p class="muted small">${ctx.backend.kind === 'server' && ctx.backend.session.loginRequired ? 'Ohne Anmeldung sieht man auf diesem Server nichts.' : 'Ohne Anmeldung kann man hier alles lesen, aber nichts ändern.'}</p>
    </details>`;
}

/** Wer macht was? Licht: Anna, Ben · Ton: … */
function teamOverview(users) {
  const active = users.filter((u) => u.active);
  const teams = new Map();
  for (const u of active) for (const t of u.teams ?? []) teams.set(t, [...(teams.get(t) ?? []), u.displayName]);
  if (!teams.size) {
    return '<p class="muted small">Tipp: Gib Mitgliedern Labels wie „Licht“, „Ton“ oder „Stage“ – dann siehst du hier, wer was macht.</p>';
  }
  const sorted = [...teams].sort(([a], [b]) => a.localeCompare(b, 'de'));
  return `
    <h3>Team</h3>
    <div class="grid teams">${sorted.map(([team, names]) => `
      <div class="card tile"><span class="pill pill-label">${esc(team)}</span><span class="small">${names.map(esc).join(', ')}</span></div>`).join('')}
    </div>`;
}

/** Labels im Dialog: kommagetrennter Text + antippbare Vorschläge. */
const parseTeams = (value) => value.split(',').map((t) => t.trim()).filter(Boolean);
function renderTeamChips(form, known) {
  const current = parseTeams(form.elements.teams.value).map((t) => t.toLowerCase());
  $('#team-chips').innerHTML = known.map((t) => `<button type="button" class="chip ${current.includes(t.toLowerCase()) ? 'on' : ''}" data-action="toggle-team" data-team="${esc(t)}" aria-pressed="${current.includes(t.toLowerCase())}">${esc(t)}</button>`).join('');
}
let knownTeams = SUGGESTED_TEAMS;

async function openUserDialog(id) {
  const me = ctx.user();
  const isAdmin = me.role === 'admin';
  const user = id ? (await svc().listUsers()).find((u) => u.id === id) : { role: 'mitglied', active: true };
  const self = id === me.id;
  const dlg = $('#user-dialog');
  const form = $('form', dlg);
  form.reset();
  $('h2', dlg).textContent = !id ? 'Neuer Benutzer' : self ? 'Mein Konto' : `${user.displayName} ändern`;
  form.elements.displayName.value = user.displayName ?? '';
  form.elements.username.value = user.username ?? '';
  form.elements.username.disabled = Boolean(id);
  form.elements.teams.value = (user.teams ?? []).join(', ');
  const all = await svc().listUsers();
  knownTeams = [...new Set([...SUGGESTED_TEAMS, ...all.flatMap((u) => u.teams ?? [])])];
  renderTeamChips(form, knownTeams);
  form.elements.teams.disabled = !isAdmin && !self;
  form.elements.role.innerHTML = ROLES.map((r) => `<option value="${r}" ${r === user.role ? 'selected' : ''}>${ROLE_LABEL[r]}</option>`).join('');
  $('#user-role-row', dlg).hidden = !isAdmin;
  form.elements.regie.checked = Boolean(user.regie);
  updateRegieRow(form, isAdmin);
  $('#user-active-row', dlg).hidden = !isAdmin || !id || self;
  form.elements.active.checked = user.active;
  form.elements.password.required = !id;
  $('#user-password-label', dlg).firstChild.textContent = id ? 'Neues Passwort (leer lassen = unverändert)' : 'Passwort *';
  $('#user-current-row', dlg).hidden = !(self && !isAdmin);
  dlg.dataset.id = id ?? '';
  dlg.dataset.version = user.version ?? '';
  dlg.showModal();
  (id ? form.elements.displayName : form.elements.displayName).focus();
}

/** Das Regie-Häkchen gibt es nur für Mitglieder (Admins dürfen immer, Gäste nie). */
function updateRegieRow(form, isAdmin = ctx.user()?.role === 'admin') {
  $('#user-regie-row').hidden = !isAdmin || form.elements.role.value !== 'mitglied';
  $('#user-role-info').textContent = ROLE_INFO[form.elements.role.value] ?? '';
}

async function saveUser(e) {
  e.preventDefault();
  const dlg = $('#user-dialog');
  const f = e.target.elements;
  try {
    if (f.password.value && f.password.value !== f.password2.value) throw new Error('Die Passwörter stimmen nicht überein.');
    if (dlg.dataset.id) {
      const input = { displayName: f.displayName.value, teams: parseTeams(f.teams.value) };
      if (!$('#user-role-row', dlg).hidden) input.role = f.role.value;
      if (!$('#user-regie-row', dlg).hidden) input.regie = f.regie.checked;
      if (!$('#user-active-row', dlg).hidden) input.active = f.active.checked;
      if (f.password.value) { input.password = f.password.value; input.currentPassword = f.currentPassword.value; }
      await svc().updateUser(dlg.dataset.id, input, Number(dlg.dataset.version), { keepToken: ctx.backend.session.token });
      if (dlg.dataset.id === ctx.user().id) await ctx.backend.refreshSession();
    } else {
      await svc().createUser({ displayName: f.displayName.value, username: f.username.value, password: f.password.value, role: f.role.value || 'mitglied', regie: f.role.value === 'mitglied' && f.regie.checked, teams: parseTeams(f.teams.value) });
    }
    dlg.close();
    toast('Gespeichert.');
    ctx.render();
  } catch (err) { ctx.handleError(err); }
}

// ---------- Verlauf ----------

async function sectionHistory() {
  if (!ctx.user()) return loginHint('Um den Verlauf zu sehen,');
  const entries = await svc().listHistory({ limit: historyState.limit });
  return `
    <p class="muted small">Alle Änderungen, neueste zuerst: wer hat was angelegt, geändert oder bei einer Veranstaltung abgehakt.</p>
    ${historyHtml(entries)}
    ${entries.length >= historyState.limit ? '<button class="btn" data-action="more-history">Ältere laden</button>' : ''}`;
}

// ---------- Datei / Sicherung ----------

/** Nach jeder eigenen Änderung: in die verbundene Datei schreiben (nur lokal). */
export async function syncFile() {
  const { backend } = ctx;
  if (backend.kind !== 'local' || linkedFile.status !== 'linked') return;
  const { sessions, ...data } = await backend.store.read();
  const ok = await linkedFile.write(data);
  if (!ok) toast('Konnte nicht in die Datei speichern. Unter Einstellungen wieder verbinden.', 'error');
  ctx.renderStatus();
}

async function afterImport() {
  await ctx.backend.refreshSession();
  ctx.render();
}

registerActions({
  'push-disable': async () => { await ctx.backend.push.disable(); toast('Benachrichtigungen auf diesem Gerät ausgeschaltet.'); ctx.render(); },
  'push-test': async () => {
    const r = await ctx.backend.push.test();
    toast(r.sent ? `Test an ${r.sent === 1 ? 'dein Gerät' : `${r.sent} deiner Geräte`} geschickt.` : 'Der Test konnte nicht zugestellt werden. Bitte aus- und wieder einschalten.', r.sent ? 'info' : 'error');
  },
  'new-user': () => openUserDialog(null),
  'toggle-team': (el) => {
    const form = $('#user-form');
    const list = parseTeams(form.elements.teams.value);
    const team = el.dataset.team;
    const has = list.some((t) => t.toLowerCase() === team.toLowerCase());
    form.elements.teams.value = (has ? list.filter((t) => t.toLowerCase() !== team.toLowerCase()) : [...list, team]).join(', ');
    renderTeamChips(form, knownTeams);
  },
  'edit-user': (el) => openUserDialog(el.dataset.id),
  'more-history': () => { historyState.limit += 300; ctx.render(); },
  'export-json': async () => { downloadJson(await svc().exportData(), `Inventar-Sicherung-${today()}.json`); noteBackup(); },
  'import-json': async () => {
    const data = await pickJsonFile();
    if (!data) return;
    const events = (data.events ?? data.checks ?? []).length;
    if (!(await confirmDialog(`Sicherung mit ${data.items?.length ?? 0} Geräten, ${data.locations?.length ?? 0} Lagerorten und ${events} Veranstaltungen einlesen? Der aktuelle Stand wird ersetzt.`, 'Einlesen', true))) return;
    await svc().importData(data);
    toast('Sicherung eingelesen.');
    await afterImport();
  },
  'open-file': async () => {
    const data = await linkedFile.openExisting();
    await svc().importData(data);
    toast(`Datei ${linkedFile.name} geöffnet.`);
    await afterImport();
  },
  'new-file': async () => {
    const { sessions, ...data } = await ctx.backend.store.read();
    await linkedFile.createNew(data);
    toast(`Gespeichert in ${linkedFile.name}.`);
    ctx.render();
  },
  'regain-file': async () => {
    if (await linkedFile.regainPermission()) { await syncFile(); toast('Datei wieder verbunden.'); }
    ctx.render();
  },
  'unlink-file': async () => { await linkedFile.unlink(); ctx.render(); },
  'storage-status': async () => {
    if (linkedFile.status === 'needs-permission') await actions['regain-file']();
    else location.hash = '#/einstellungen';
  },
});

registerChanges({
  'user-teams': (el) => renderTeamChips(el.form, knownTeams),
  theme: (el) => setTheme(el.value),
  contrast: (el) => setContrast(el.value),
  'storage-mode': (el) => { setStorageMode(el.value); location.reload(); },
});
