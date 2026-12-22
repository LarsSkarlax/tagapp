// Bereich „Einstellungen“ (Menü links unten) mit Unterseiten:
//   Dieses Gerät      – Benachrichtigungen, Darstellung, Studio-Uhr, Als App installieren (gilt nur hier)
//   Daten und Sicherung – Speicherort, Datei, automatische Sicherung (views/backups.js), Sicherung (gilt für alle)
//   Benutzer          – Benutzer anlegen/ändern, eigenes Passwort, Team-Labels (Licht, Ton …)
//   Papierkorb        – Gelöschtes 30 Tage wiederherstellen (views/trash.js)
//   Verlauf           – alle Änderungen, neueste zuerst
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
import { APP_VERSION } from '../../shared/releases.js';
import { teamPill } from './script.js';
import { LinkedFile, canLinkFile, downloadJson, pickJsonFile } from '../storage/file-sync.js';
import {
  $, actions, esc, today, toast, confirmDialog, registerActions, registerChanges, historyHtml, loginHint, fmtDateTime, areaHead, icon, box, initials,
  setList, setRow, segChoice,
} from '../ui.js';

export const linkedFile = new LinkedFile();
let ctx; // { backend, render, renderStatus, handleError, canEdit, user }
const svc = () => ctx.backend.service;
const historyState = { limit: 200 };

/** Unterseiten. render() gibt { html, sub, actions } zurück oder nur HTML. Das Menü links (nav.js) nutzt sie auch. */
export const SETTINGS_SECTIONS = [
  { id: 'geraet', label: 'Dieses Gerät', sub: 'Gilt nur für dieses Gerät und diesen Browser', render: () => sectionDevice() },
  { id: 'daten', label: 'Daten und Sicherung', short: 'Daten', sub: 'Wo alles liegt und wie es gesichert wird', render: () => sectionData() },
  { id: 'benutzer', label: 'Benutzer', render: () => sectionUsers() },
  { id: 'papierkorb', label: 'Papierkorb', sub: 'Gelöschtes lässt sich 30 Tage lang wiederherstellen', render: () => sectionTrash() },
  { id: 'verlauf', label: 'Verlauf', sub: 'Alle Änderungen, neueste zuerst', render: () => sectionHistory() },
  { id: 'status', label: 'Systemstatus', sub: 'Läuft alles? Praktisch vor einer Show oder wenn etwas klemmt', render: () => sectionStatus() },
];
const OLD_SECTIONS = { allgemein: 'geraet' }; // alte Lesezeichen

export function initSettings(context) {
  ctx = context;
  $('#user-form').addEventListener('submit', saveUser);
  $('#user-form').elements.role.addEventListener('change', (e) => updateRegieRow(e.target.form));
}

export async function viewSettings(sectionId) {
  const wanted = OLD_SECTIONS[sectionId] ?? sectionId;
  const section = SETTINGS_SECTIONS.find((s) => s.id === wanted) ?? SETTINGS_SECTIONS[0];
  const tabs = SETTINGS_SECTIONS.map((x) => ({ ...x, href: `#/einstellungen/${x.id}` }));
  const page = await section.render();
  const { html, sub = section.sub ?? '', actions: buttons = '' } = typeof page === 'string' ? { html: page } : page;
  return `
    ${areaHead('Einstellungen', tabs, section.id, buttons, { sub })}
    ${html}`;
}

// ---------- Dieses Gerät ----------

async function sectionDevice() {
  return `
    ${await pushBlock()}
    ${setList('Darstellung', `
      ${setRow('Farbschema', 'Dunkel ist extra gedimmt für die Arbeit hinter der Bühne. Umschalten geht auch mit Mond und Sonne unten im Menü.', segChoice('theme', 'theme', getTheme(), [['auto', 'Automatisch'], ['light', 'Hell'], ['dark', 'Dunkel']], 'Farbschema'))}
      ${setRow('Kontrast', 'Hoch zeigt alles in kräftigem Schwarz und Weiß mit deutlichen Linien, gut bei Sonne, auf kleinen Bildschirmen und am Pult.', segChoice('contrast', 'contrast', getContrast(), [['normal', 'Normal'], ['high', 'Hoch']], 'Kontrast'))}`)}
    ${screensaverBlock()}
    ${setList('App', `
      <details class="set-details">
        <summary>${setRow('Als App installieren', 'Anleitung für iPad, iPhone, Android, Windows und Mac', `<span class="btn">${icon('info')} Anleitung zeigen</span>`)}</summary>
        <dl class="details">
          <dt>iPad und iPhone</dt><dd>In Safari auf „Teilen“ und dann „Zum Home-Bildschirm“.</dd>
          <dt>Android</dt><dd>In Chrome im Menü „App installieren“.</dd>
          <dt>Windows und Mac</dt><dd>In Chrome oder Edge rechts in der Adressleiste auf das Installieren-Symbol.</dd>
        </dl>
      </details>
      ${setRow('Neuigkeiten', `Version ${APP_VERSION}`, '<button class="btn" data-action="whats-new">Was ist neu?</button>')}`)}`;
}

/** Bildschirmschoner „Studio-Uhr“ (js/screensaver.js). */
function screensaverBlock() {
  const minutes = getIdleMinutes();
  const choices = IDLE_CHOICES.includes(minutes) ? IDLE_CHOICES : [...IDLE_CHOICES, minutes].sort((a, b) => a - b);
  return `<div id="studio-uhr">${setList('Studio-Uhr', `
    ${setRow('Von selbst starten', 'Große Uhr mit Sekundenkranz, daneben Beginn und Ende der nächsten Show mit Countdown. Beenden: tippen oder eine Taste drücken. In der Live-Ansicht und bei offenen Fenstern startet sie nicht von selbst.', `
      <select data-change="screensaver-minutes" aria-label="Studio-Uhr von selbst starten">
        ${choices.map((m) => `<option value="${m}" ${m === minutes ? 'selected' : ''}>${Number(m) ? idleLabel(m) : 'Aus (nur von Hand)'}</option>`).join('')}
      </select>`)}
    ${'wakeLock' in navigator ? setRow('Bildschirm anlassen', 'Solange die Uhr läuft. Sonst schaltet das Gerät den Bildschirm nach seiner eigenen Zeit aus.', `<input type="checkbox" class="onoff" data-change="screensaver-awake" aria-label="Bildschirm anlassen" ${getKeepAwake() ? 'checked' : ''}>`, { keep: true }) : ''}
    ${setRow('Jetzt zeigen', 'Die Uhr sofort im Vollbild öffnen', `<button class="btn" data-action="screensaver-now">${icon('clock')} Uhr öffnen</button>`)}`)}</div>`;
}

registerActions({ 'screensaver-now': () => openScreensaver({ fullscreen: true }) });
registerChanges({
  'screensaver-minutes': (el) => { setIdleMinutes(Number(el.value)); toast(Number(el.value) ? `Studio-Uhr: ${idleLabel(Number(el.value)).toLowerCase()} ohne Bedienung.` : 'Studio-Uhr startet nicht mehr von selbst.'); },
  'screensaver-awake': (el) => setKeepAwake(el.checked),
});

// ---------- Daten und Sicherung ----------

async function sectionData() {
  const { backend } = ctx;
  const mode = getStorageMode();
  const isAdmin = ctx.user()?.role === 'admin';
  const noUsers = !backend.session.hasUsers;
  const fileText = 'Chrome und Edge können direkt in eine Datei speichern (z. B. in einem OneDrive- oder Schul-Ordner). Jede Änderung wird sofort hineingeschrieben.';
  const fileBlock = backend.kind !== 'local' ? '' : setList('Mit Datei arbeiten', !canLinkFile()
    ? setRow('Nicht in diesem Browser', 'Direkt in eine Datei speichern geht nur in Chrome und Edge am Computer. Die Daten liegen sicher im Speicher dieses Geräts. Mit „Sicherung speichern“ bekommst du eine Datei, z. B. für iCloud oder zum Weitergeben.')
    : linkedFile.status === 'linked' ? setRow(esc(linkedFile.name), `Verbunden${linkedFile.lastSaved ? `, zuletzt gespeichert ${linkedFile.lastSaved.toLocaleTimeString('de-DE')}` : ''}. Jede Änderung wird sofort hineingeschrieben.`, '<button class="btn" data-action="unlink-file">Trennen</button>')
      : linkedFile.status === 'needs-permission' ? setRow(esc(linkedFile.name), 'Die Datei braucht erneut deine Erlaubnis.', '<button class="btn" data-action="unlink-file">Trennen</button><button class="btn primary" data-action="regain-file">Wieder verbinden</button>')
        : isAdmin || noUsers ? setRow('Datei verbinden', fileText, '<button class="btn" data-action="new-file">Neue Datei anlegen …</button><button class="btn primary" data-action="open-file">Datei öffnen …</button>')
          : setRow('Datei verbinden', `${fileText} Das geht nur als Admin.`));

  return `
    ${setList('Speicherort', `
      ${setRow('Wo liegen die Daten?', `Aktuell <strong>${backend.kind === 'server' ? 'auf dem gemeinsamen Server, alle Geräte sehen dasselbe' : 'nur auf diesem Gerät'}</strong>. Automatisch heißt: auf dem Server, wenn einer da ist.`, segChoice('mode', 'storage-mode', mode, [['auto', 'Automatisch'], ['local', 'Nur dieses Gerät']], 'Speicherort'))}`,
    [backend.serverWanted ? '<strong class="warn">Der Server ist gerade nicht erreichbar, deshalb wird lokal gearbeitet.</strong>' : '',
      backend.kind === 'local' ? 'Ohne Server ist die Anmeldung nur eine Sperre in der App. Wirklich geschützt sind die Daten erst mit dem gemeinsamen Server.' : ''].filter(Boolean).join(' '))}
    ${fileBlock}
    ${await backupBlock()}
    ${setList('Sicherung als Datei', isAdmin || noUsers ? `
      ${isAdmin ? setRow('Sicherung speichern', `Alle Daten (Inventar, Lager, Veranstaltungen, Benutzer, Verlauf, Papierkorb) als JSON-Datei auf dieses Gerät laden. Fotos und Datei-Anhänge sind darin nicht enthalten${backend.kind === 'server' ? ', die stecken in den automatischen Sicherungen' : ''}.`, `<button class="btn" data-action="export-json">${icon('download')} Speichern</button>`) : ''}
      ${setRow('Sicherung einlesen', `Stellt eine solche Datei wieder her und ersetzt dabei den aktuellen Stand${backend.kind === 'server' ? '. Der Server sichert ihn vorher automatisch' : ''}.`, `<button class="btn" data-action="import-json">${icon('upload')} Einlesen …</button>`)}`
    : setRow('Nur für Admins', 'Speichern und Einlesen einer Sicherung können Admins.'),
  'Für eine Tabelle zum Weitergeben gibt es den <a href="#/inventar">Excel-Export im Inventar</a>.')}`;
}

/** Push-Benachrichtigungen auf diesem Gerät ein-/ausschalten. */
async function pushBlock() {
  const push = ctx.backend.push;
  const state = await push.state().catch(() => 'unsupported');
  const ios = push.isIOS();
  const text = 'Nachricht, wenn bei einer Veranstaltung noch Plätze frei sind (z. B. 1 × Licht, 3 × Auf- und Abbau). Antippen öffnet die Veranstaltung. Beim Abmelden wird es ausgeschaltet.';
  const info = {
    'no-server': 'Benachrichtigungen gibt es nur mit dem gemeinsamen Server, denn der verschickt sie.',
    insecure: 'Benachrichtigungen gehen nur, wenn die App über <strong>https://</strong> geöffnet wird (oder am Server-Rechner über localhost).',
    unsupported: 'Dieser Browser kann keine Push-Benachrichtigungen. Offene Plätze stehen trotzdem auf der Startseite.',
    login: 'Bitte zuerst <button class="link" data-action="login">anmelden</button>. Benachrichtigungen gehören immer zu deinem Konto.',
    guest: 'Benachrichtigungen gibt es für Mitglieder der AG, nicht für Gast-Konten.',
    'ios-install': `Auf iPhone und iPad gibt es Benachrichtigungen nur in der <strong>installierten App</strong> (ab iOS/iPadOS 16.4): in Safari auf „Teilen“ tippen, dann „Zum Home-Bildschirm“, die App über das neue Symbol öffnen und hier einschalten.`,
    denied: `<strong class="warn">Benachrichtigungen sind für diese App blockiert.</strong> ${ios ? 'iPhone und iPad: in den Einstellungen des Geräts unter Mitteilungen, Technik AG.' : 'Im Browser auf das Schloss-Symbol links neben der Adresse tippen und Benachrichtigungen erlauben, dann neu laden.'}`,
  }[state];
  const on = state === 'on';
  return setList('Benachrichtigungen', setRow('Leute gesucht', info ?? text, info ? '' : `
    ${on ? `<button class="btn" data-action="push-test">${icon('bell')} Test schicken</button>` : ''}
    <input type="checkbox" class="onoff" data-change="push-switch" aria-label="Benachrichtigungen auf diesem Gerät" ${on ? 'checked' : ''}>`, { keep: !on && !info }));
}

// ---------- Benutzer ----------

async function sectionUsers() {
  const me = ctx.user();
  if (!me) {
    return ctx.backend.session.hasUsers ? loginHint('Um Benutzer zu sehen,')
      : '<div class="empty"><p>Es gibt noch keine Benutzer.</p><button class="btn primary" data-action="login">Ersten Admin anlegen</button></div>';
  }
  const isAdmin = me.role === 'admin';
  const users = await svc().listUsers();
  const roleText = (u) => [ROLE_LABEL[u.role] ?? u.role, u.role === 'mitglied' && u.regie ? 'darf Regie führen' : '', u.active ? '' : 'deaktiviert'].filter(Boolean).join(', ');
  return {
    sub: `Angemeldet als ${esc(me.displayName)}, ${esc(roleText(me))}${isAdmin ? '' : '. Neue Benutzer legt ein Admin an'}`,
    actions: `
      <button class="btn" data-action="edit-user" data-id="${esc(me.id)}">${icon('user')} Mein Konto</button>
      <button class="btn" data-action="logout">${icon('logout')} Abmelden</button>
      ${isAdmin ? `<button class="btn primary" data-action="new-user">${icon('plus')} Benutzer</button>` : ''}`,
    html: `
    <div class="cols">
      ${box('Alle Benutzer', `<ul class="rows">${users.map((u) => `
        <li class="${u.active ? '' : 'inactive'}">
          <span class="avatar">${esc(initials(u.displayName).slice(0, 1))}</span>
          <div class="row-main"><strong>${esc(u.displayName)}</strong><span class="sub">${esc(roleText(u))}</span>
            <span class="sub user-since">${esc(u.username)}, seit ${esc(fmtDateTime(u.createdAt).slice(0, 10))}</span></div>
          <div class="row-side">${(u.teams ?? []).map(teamPill).join('')}
            ${isAdmin || u.id === me.id ? `<button class="btn small" data-action="edit-user" data-id="${esc(u.id)}">Ändern</button>` : ''}</div>
        </li>`).join('')}</ul>`)}
      <div class="stack">
        ${isAdmin ? rightsOverview() : ''}
        ${teamOverview(users)}
      </div>
    </div>`,
  };
}

/** Was darf welche Rolle? Für Admins beim Vergeben der Rechte. */
function rightsOverview() {
  const line = (title, text) => `<li><div class="row-main"><strong>${title}</strong><span class="sub">${text}</span></div></li>`;
  return box('Wer darf was?', `<ul class="rows">
      ${ROLES.slice().reverse().map((r) => line(ROLE_LABEL[r], esc(ROLE_INFO[r]))).join('')}
      ${line('Zusatzrecht Regie', 'Für einzelne Mitglieder: während der Show weiterschalten (GO). Den Ablauf bearbeiten dürfen alle Mitglieder.')}
    </ul>
    <p class="panel-foot muted">${ctx.backend.kind === 'server' && ctx.backend.session.loginRequired ? 'Ohne Anmeldung sieht man auf diesem Server nichts.' : 'Ohne Anmeldung kann man hier alles lesen, aber nichts ändern.'}</p>`);
}

/** Wer macht was? Licht: Anna, Ben / Ton: … */
function teamOverview(users) {
  const active = users.filter((u) => u.active);
  const teams = new Map();
  for (const u of active) for (const t of u.teams ?? []) teams.set(t, [...(teams.get(t) ?? []), u.displayName]);
  const sorted = [...teams].sort(([a], [b]) => a.localeCompare(b, 'de'));
  return box('Teams', sorted.length
    ? `<dl class="details team-list">${sorted.map(([team, names]) => `<dt>${teamPill(team)}</dt><dd>${names.map(esc).join(', ')}</dd>`).join('')}</dl>`
    : '<p class="panel-empty">Gib Mitgliedern Teams wie „Licht“, „Ton“ oder „Stage“, dann steht hier, wer was macht.</p>');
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
    <div class="history-page">${historyHtml(entries)}</div>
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

const disablePush = async () => { await ctx.backend.push.disable(); toast('Benachrichtigungen auf diesem Gerät ausgeschaltet.'); ctx.render(); };

registerActions({
  'push-disable': disablePush,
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
  // Schalter bei „Leute gesucht“: erst zurück auf den alten Stand, dann ein- oder ausschalten
  // (Einschalten fragt im Browser nach und kann abgelehnt werden).
  'push-switch': async (el) => {
    const want = el.checked;
    el.checked = !want;
    try { await (want ? actions['push-enable'](el) : disablePush()); } catch (err) { ctx.handleError(err); }
  },
  'user-teams': (el) => renderTeamChips(el.form, knownTeams),
  theme: (el) => setTheme(el.value),
  contrast: (el) => setContrast(el.value),
  'storage-mode': (el) => { setStorageMode(el.value); location.reload(); },
});
