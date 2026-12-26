// Einstieg der Web-App: Navigation, Speicher auswählen, Anmeldung, Ereignisse verteilen.
//
// Menü links (js/nav.js; am Handy Leiste unten und „Menü“) mit vier
// Hauptbereichen, der aktuellen Veranstaltung und den Einstellungen.
// Unterseiten je Bereich: AREA_TABS in ui.js.
//   Start             -> views/home.js        (Übersicht + Suche, nutzt views/search.js)
//   Veranstaltungen
//     Termine         -> views/events.js      (#/veranstaltungen/<id>/<reiter>: Übersicht ·
//                                               Vorbereiten: Team (team.js), Geräte, Bühne (stage.js),
//                                               Kanäle (patch.js), Ablauf (script.js) · Danach: Rückkontrolle)
//     Orte            -> views/stage.js       (#/orte, #/orte/<id> = Ort mit Grundriss)
//     Vorlagen        -> views/templates.js   (#/vorlagen: Kanalbelegung, Bühnen-Bausteine)
//     Live / Regie    -> views/live.js        (#/live/<id>, #/live/<id>/regie)
//     PDF-Mappe       -> views/mappe.js       (#/mappe/<id>: Termine, Kanäle, Bühne … zum Drucken)
//   Inventar
//     Geräte, Material  -> views/inventory.js (#/inventar/<id> = Detailseite, #/nachkaufen)
//     Lagerorte       -> views/storage.js     (#/lager/<id> = Wagen/Box)
//   Wissen            -> views/knowledge.js   (#/wissen/<id> = Anleitung)
//   Einstellungen     -> views/settings.js    (Dieses Gerät, Daten und Sicherung, Benutzer, Verlauf,
//                                               Systemstatus = views/status.js)
//   Was ist neu       -> whatsnew.js          (Hinweis nach Updates, Texte in shared/releases.js)
//   Schnellsuche      -> views/palette.js     (Strg+K oder „/“, am Handy die Lupe)
//   Studio-Uhr        -> screensaver.js       (Bildschirmschoner nach x Minuten ohne Bedienung)
// Ein neuer Bereich = neue Datei in views/ + Eintrag in PAGES + Link in nav.js und index.html (nav.tabs).
// Eine neue Unterseite eines Bereichs = Eintrag in PAGES + AREA_PARENT + AREA_TABS (ui.js).

import { createBackend, ServerUnreachable } from './backend.js';
import { canEditData, canRunRegie, ROLE_LABEL } from '../shared/inventory.js';
import { applyTheme, toggleTheme, toggleContrast, isDark } from './theme.js';
import { hydrateImages } from './images.js';
import { initFiles, hydrateAttachments } from './views/files.js';
import { $, $$, actions, changes, esc, toast, registerActions, initials, keepFocus, confirmDialog, renderGate, icon, setHintUser } from './ui.js';
import { initSearch } from './views/search.js';
import { initHome, viewHome } from './views/home.js';
import { initInventory, viewInventory } from './views/inventory.js';
import { initStorage, viewStorage } from './views/storage.js';
import { initEvents, viewEvents, viewEvent } from './views/events.js';
import { initTeam } from './views/team.js';
import { initKnowledge, viewKnowledge } from './views/knowledge.js';
import { initScript } from './views/script.js';
import { initPatch } from './views/patch.js';
import { initMics } from './views/mics.js';
import { initStage, viewVenues } from './views/stage.js';
import { initLive, viewLive } from './views/live.js';
import { initServerUpdate, announceServerUpdate } from './views/server-update.js';
import { initDrafts, requestClose } from './drafts.js';
import { initRuns } from './views/runs.js';
import { viewTemplates } from './views/templates.js';
import { initMappe, viewMappe } from './views/mappe.js';
import { initPalette, rememberVisit } from './views/palette.js';
import { initSettings, viewSettings, linkedFile, syncFile } from './views/settings.js';
import { initNav, renderNav, setMenu } from './nav.js';
import { initTrash } from './views/trash.js';
import { initBackups } from './views/backups.js';
import { initScreensaver, openScreensaver } from './screensaver.js';
import { initStatus } from './views/status.js';
import { initDiagnostics, noteError } from './diagnostics.js';
import { initWhatsNew, maybeShowWhatsNew } from './whatsnew.js';

const PAGES = {
  start: () => viewHome(),
  inventar: (id) => viewInventory(id),
  nachkaufen: () => viewInventory(null, { restock: true }),
  lager: (id) => viewStorage(id),
  veranstaltungen: (id, section) => (id ? viewEvent(id, section) : viewEvents()),
  wissen: (id) => viewKnowledge(id),
  live: (id, mode) => viewLive(id, mode),
  einstellungen: (section) => viewSettings(section),
  orte: (id) => viewVenues(id),
  vorlagen: () => viewTemplates(),
  mappe: (id) => viewMappe(id),
};
/** Unterseiten: welcher Hauptreiter dabei hervorgehoben wird. */
const AREA_PARENT = { mappe: 'veranstaltungen', live: 'veranstaltungen', orte: 'veranstaltungen', vorlagen: 'veranstaltungen', lager: 'inventar', nachkaufen: 'inventar' };
const DEFAULT_PAGE = 'start';
const ALIASES = { suche: 'start' }; // alte Lesezeichen

let backend;

function handleError(err) {
  console.error(err);
  toast(err.message ?? String(err), 'error');
  if (err.status === 401) { backend.refreshSession().then(() => render()); openLogin(); }
  else if (err.status === 409) render();
}

/** Server im Internet und niemand angemeldet: nur die Anmeldeseite zeigen. */
const locked = () => backend.session.loginRequired && !backend.session.user;

function lockedPage() {
  const s = backend.session;
  return `<section class="card pad gate">
    <img class="gate-logo" src="icons/icon.svg" alt="" width="72" height="72">
    <h1>Technik AG</h1>
    <p>Die App der Veranstaltungstechnik-AG am AEG Sankt Augustin</p>
    ${s.hasUsers
    ? `<button class="btn primary big" data-action="login">${icon('user')} Anmelden</button>
       <p class="muted small">Noch kein Konto? Konten legt ein Admin der AG an. Lehrkräfte bekommen ein Gast-Konto zum Ansehen.</p>`
    : `<button class="btn primary big" data-action="login">Ersten Admin anlegen</button>
       <p class="muted small">Die App ist frisch eingerichtet.${s.setupCode ? ' Du brauchst den Einrichtungs-Code aus dem Protokoll des Servers.' : ''}</p>`}
  </section>`;
}

let renderSeq = 0;
let rendering = null; // das neueste Neuzeichnen
let drawn = null; // Adresse der Seite, die gerade zu sehen ist
let menuDue = false; // das Menü soll beim nächsten Neuzeichnen mit
/** Zeichnet die Seite neu. Überholen sich zwei, gewinnt immer das neuere. */
function render({ menu = true } = {}) {
  menuDue ||= menu;
  rendering = drawPage(++renderSeq);
  return rendering;
}

async function drawPage(seq) {
  document.body.classList.toggle('locked', locked());
  if (locked()) {
    document.body.dataset.page = 'anmelden';
    $('main').innerHTML = lockedPage();
    renderStatus();
    return undefined;
  }
  const [, rawPage, id, section] = (location.hash || `#/${DEFAULT_PAGE}`).split('/');
  const wanted = ALIASES[rawPage] ?? rawPage;
  const page = PAGES[wanted] ? wanted : DEFAULT_PAGE;
  const navPage = AREA_PARENT[page] ?? page;
  for (const a of $$('nav.tabs [data-page]')) a.classList.toggle('active', a.dataset.page === navPage);
  document.body.dataset.page = page;
  const main = $('main');
  try {
    const html = await PAGES[page](id ? decodeURIComponent(id) : undefined, section);
    if (seq !== renderSeq) return rendering;
    // Beim Laden hat jemand angefangen zu ziehen: dieselbe Seite nicht unter dem
    // Finger austauschen. Nach dem Loslassen wird neu gezeichnet.
    if (renderGate.held && drawn === location.hash) { renderGate.pending = true; return undefined; }
    drawn = location.hash;
    // Felder mit data-focus-key (z. B. in der Kanalbelegung) behalten beim
    // Neuzeichnen Fokus und noch nicht gespeicherte Eingaben.
    keepFocus(main, () => { main.innerHTML = html; });
    // Ansichten können direkt nach dem Einsetzen noch etwas tun (vor dem Zeichnen),
    // z. B. die Live-Ansicht den Textbuch-Kasten an die alte Stelle scrollen.
    document.dispatchEvent(new CustomEvent('tag:rendered', { detail: { page } }));
    hydrateImages(main, backend.images);
    hydrateAttachments(main, backend.attachments);
    if (id && !['einstellungen', 'mappe'].includes(page)) rememberVisit(page, decodeURIComponent(id), ($('h1', main)?.dataset.title ?? $('h1', main)?.textContent ?? '').trim());
    centerActiveTab(main);
    stickyOffset(main);
  } catch (err) {
    if (seq !== renderSeq) return rendering;
    noteError(err.message, `Seite ${page}`);
    main.innerHTML = `<div class="empty"><p>${esc(err.message)}</p><p><a class="btn" href="#/${page}">Zurück</a></p></div>`;
  }
  renderStatus();
  if (menuDue) await renderMenu({ page, navPage, id: id ? decodeURIComponent(id) : '', section });
  maybeShowWhatsNew(page);
  return undefined;
}

/** Reiter-Leisten, die seitlich scrollen: den aktiven Reiter sichtbar machen. */
function centerActiveTab(root) {
  for (const nav of $$('.subnav', root)) {
    const a = $('a.active', nav);
    if (a && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = a.offsetLeft - (nav.clientWidth - a.offsetWidth) / 2;
    markScrollEdges(nav);
    nav.addEventListener('scroll', () => markScrollEdges(nav), { passive: true });
  }
}

/** Passt eine Reiter-Leiste nicht ganz hin, blendet sie am Rand weich aus – dann sieht man, dass es weitergeht. */
function markScrollEdges(nav) {
  const more = nav.scrollWidth - nav.clientWidth > 2;
  nav.classList.toggle('fade-end', more && nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 2);
  nav.classList.toggle('fade-start', more && nav.scrollLeft > 2);
}

let menuState = null;
/** Menü links und – läuft gerade eine Show – der rote „Live“-Knopf (am Handy im Seitenkopf). */
async function renderMenu(state = menuState) {
  if (!state) return;
  menuState = state;
  menuDue = false;
  try {
    const [events, items] = await Promise.all([backend.service.listEvents(), backend.service.listItems()]);
    renderNav({ ...state, events, items });
    const running = events.filter((e) => e.live?.status === 'running');
    const e = running[0];
    for (const link of $$('main .live-link')) {
      link.hidden = !e;
      if (!e) continue;
      link.href = `#/live/${e.id}`;
      link.title = `Live: ${e.title} – Live-Ansicht öffnen`;
      $('.live-link-text', link).textContent = running.length > 1 ? `Live (${running.length})` : 'Live';
    }
  } catch (err) { noteError(err.message, 'Menü'); }
}

/** Höhe des festen Seitenkopfs als CSS-Variable, damit Leisten genau darunter kleben. */
function stickyOffset(main = $('main')) {
  const top = $('.page-top', main);
  const h = top && getComputedStyle(top).position === 'sticky' ? top.getBoundingClientRect().height : 0;
  document.documentElement.style.setProperty('--head-h', `${Math.round(h)}px`);
}

function renderStatus() {
  const el = $('#storage-status');
  if (backend.kind === 'server') {
    const connected = backend.isConnected();
    // Direkt nach dem Öffnen dauert die Verbindung einen Moment: noch kein Alarm.
    const starting = !connected && performance.now() < 4000;
    if (starting) setTimeout(renderStatus, 4000);
    el.textContent = connected ? 'verbunden' : starting ? 'verbindet …' : 'getrennt';
    el.className = `account-state ${connected || starting ? '' : 'is-warn'}`;
    el.title = connected ? 'Gemeinsamer Server, alle Geräte sehen dasselbe' : 'Der Server ist gerade nicht erreichbar';
  } else if (linkedFile.status === 'linked') {
    el.textContent = `Datei: ${linkedFile.name}`;
    el.className = 'account-state';
    el.title = 'Änderungen werden in diese Datei gespeichert';
  } else if (linkedFile.status === 'needs-permission') {
    el.textContent = 'Datei getrennt, antippen';
    el.className = 'account-state is-warn';
    el.title = '';
  } else {
    el.textContent = 'nur dieses Gerät';
    el.className = 'account-state';
    el.title = 'Daten liegen nur in diesem Browser';
  }
  const user = backend.session.user;
  const btn = $('#user-button');
  btn.innerHTML = user
    ? `<span class="avatar">${esc(initials(user.displayName))}</span><span class="user-name">${esc(user.displayName)}</span>`
    : `<span class="avatar">${icon('user')}</span><span class="user-name">Anmelden</span>`;
  btn.title = user ? `Angemeldet als ${user.displayName} (${ROLE_LABEL[user.role] ?? user.role})` : 'Anmelden';
  btn.dataset.action = user ? 'user-menu' : 'login';
  document.body.classList.toggle('readonly', !canEditData(user));
}

// ---------- Anmeldung ----------

function openLogin() {
  const dlg = $('#login-dialog');
  const form = $('form', dlg);
  const setup = !backend.session.hasUsers;
  form.reset();
  dlg.classList.toggle('setup', setup);
  $('h2', dlg).textContent = setup ? 'Ersten Admin anlegen' : 'Anmelden';
  $('#login-setup-info', dlg).hidden = !setup;
  for (const el of $$('.setup-only', dlg)) {
    const show = setup && (!el.classList.contains('setup-code') || backend.session.setupCode);
    el.hidden = !show;
    for (const input of $$('input', el)) input.required = show;
  }
  $('button[type=submit]', form).textContent = setup ? 'Anlegen und anmelden' : 'Anmelden';
  if (!dlg.open) dlg.showModal();
  (setup ? form.elements.displayName : form.elements.username).focus();
}

async function submitLogin(e) {
  e.preventDefault();
  const f = e.target.elements;
  try {
    if (!backend.session.hasUsers) {
      if (f.password.value !== f.password2.value) throw new Error('Die Passwörter stimmen nicht überein.');
      await backend.setupFirstAdmin({ displayName: f.displayName.value, username: f.username.value, password: f.password.value, setupCode: f.setupCode.value });
      toast('Willkommen! Du bist jetzt Admin.');
    } else {
      const user = await backend.login(f.username.value, f.password.value);
      toast(`Hallo ${user.displayName}!`);
    }
    $('#login-dialog').close();
    render();
    backend.push.refresh?.();
  } catch (err) {
    toast(err.message, 'error');
    if (err.status === 403) { await backend.refreshSession(); openLogin(); }
  }
}

registerActions({
  'toggle-theme': () => toggleTheme(),
  // Uhr-Knopf unten im Menü: Studio-Uhr sofort, im Vollbild.
  'open-clock': () => openScreensaver({ fullscreen: true }),
  'toggle-contrast': () => { toggleContrast(); render(); },
  login: () => openLogin(),
  'user-menu': () => {
    const dlg = $('#user-menu');
    const me = backend.session.user;
    $('#user-menu-name', dlg).textContent = me.displayName;
    $('#user-menu-theme', dlg).textContent = isDark() ? 'Hell anzeigen' : 'Dunkel anzeigen';
    $('#user-menu-role', dlg).textContent = `${ROLE_LABEL[me.role] ?? me.role}${me.role === 'mitglied' && me.regie ? ', darf Regie führen' : ''}${me.role === 'gast' ? ', nur lesen' : ''}`;
    dlg.showModal();
  },
  logout: async () => {
    $('#user-menu').close();
    await backend.logout();
    toast('Abgemeldet.');
    render();
  },
  'menu-theme': () => { toggleTheme(); $('#user-menu').close(); },
  'goto-account': () => { $('#user-menu').close(); location.hash = '#/einstellungen/benutzer'; },
});

// ---------- Ereignisse ----------

async function run(fn, el, event) {
  try { await fn(el, event); } catch (err) { if (err.name !== 'AbortError') handleError(err); }
}

function wireEvents() {
  window.addEventListener('hashchange', () => { setMenu(false); render(); window.scrollTo(0, 0); });

  document.addEventListener('click', (event) => {
    const el = event.target.closest('[data-action]');
    if (el && !el.disabled && actions[el.dataset.action]) run(actions[el.dataset.action], el, event);
  });
  // Aufklapp-Menüs: Klick daneben, auf einen Eintrag oder Esc schließt sie.
  document.addEventListener('click', (e) => {
    for (const d of $$('details.menu[open]')) if (!d.contains(e.target) || e.target.closest('.menu-item')) d.open = false;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    for (const d of $$('details.menu[open]')) { d.open = false; $('summary', d)?.focus(); }
  });
  document.addEventListener('input', (event) => {
    const el = event.target;
    if (el.dataset?.input && changes[el.dataset.input]) run(changes[el.dataset.input], el, event);
  });
  document.addEventListener('change', (event) => {
    const el = event.target;
    if (el.dataset?.change && changes[el.dataset.change]) run(changes[el.dataset.change], el, event);
  });

  $('#login-form').addEventListener('submit', submitLogin);
  for (const btn of $$('[data-close]')) btn.addEventListener('click', () => requestClose(btn.closest('dialog')));
}

// Änderungen (eigene, aus anderen Tabs oder von anderen Geräten) -> neu zeichnen.
// Ist gerade ein Dialog offen, wird damit gewartet, damit nichts verloren geht.
let pendingRender = false;
async function onDataChanged(source) {
  if (source === 'self') syncFile();
  if (source === 'other') await backend.refreshSession();
  if ($('dialog[open]')) { pendingRender = true; return; }
  if (renderGate.held) { renderGate.pending = true; return; }
  render();
}

/**
 * Daten öffnen. Antwortet der Server nicht, bleibt die App auf einer Warteseite
 * und versucht es weiter, die Anmeldung bleibt dabei erhalten.
 */
async function connect() {
  let withoutServer = false;
  for (let attempt = 0; ; attempt++) {
    try {
      const b = await createBackend({ withoutServer });
      document.body.classList.remove('locked');
      return b;
    } catch (err) {
      if (!(err instanceof ServerUnreachable)) throw err;
      withoutServer = await waitForServer(attempt);
    }
  }
}

/** Zeigt die Warteseite bis zum nächsten Versuch. -> true: ohne Server weiterarbeiten */
function waitForServer(attempt) {
  document.body.classList.add('locked');
  const main = $('main');
  if (!$('#server-wait')) {
    main.innerHTML = `<section class="card pad gate" id="server-wait" role="status">
      <img class="gate-logo" src="icons/icon.svg" alt="" width="72" height="72">
      <h1>Server nicht erreichbar</h1>
      <p>Die App verbindet sich von selbst, sobald er wieder da ist. Du bleibst angemeldet.</p>
      <button class="btn primary big" data-wait="retry">${icon('rotate')} Jetzt versuchen</button>
      <p class="muted small">Dauert es länger? Prüfe das WLAN und ob der Server läuft.</p>
      <p class="small"><button class="link" data-wait="local">Ohne Server öffnen</button></p>
    </section>`;
  }
  return new Promise((resolve) => {
    const done = (value) => { clearTimeout(timer); window.removeEventListener('online', retry); main.removeEventListener('click', onClick); resolve(value); };
    const retry = () => done(false);
    const onClick = async (e) => {
      const what = e.target.closest('[data-wait]')?.dataset.wait;
      if (what === 'retry') retry();
      if (what !== 'local') return;
      clearTimeout(timer);
      if (await confirmDialog('Ohne Server siehst du nur, was auf diesem Gerät gespeichert ist. Was du hier änderst, kommt nicht auf den Server.', 'Ohne Server öffnen')) done(true);
      else retry();
    };
    // Erst schnell, dann seltener: 2, 3, 4 … höchstens 10 Sekunden.
    const timer = setTimeout(retry, Math.min(10, 2 + attempt) * 1000);
    window.addEventListener('online', retry);
    main.addEventListener('click', onClick);
  });
}

async function start() {
  initDiagnostics();
  initWhatsNew(); // vor allem anderen, was localStorage beschreibt
  applyTheme();
  backend = await connect();
  const context = {
    backend, render, renderStatus, handleError,
    user: () => backend.session.user,
    // Gäste (z. B. Lehrkräfte) sind angemeldet, dürfen aber nur lesen.
    canEdit: () => canEditData(backend.session.user),
    // Weiterschalten im Live-Script: Admins und Mitglieder mit Regie-Recht.
    canRegie: () => canRunRegie(backend.session.user),
  };
  setHintUser(context.user);
  for (const init of [initSearch, initHome, initInventory, initStorage, initEvents, initTeam, initScript, initPatch, initMics, initStage, initMappe, initLive, initRuns, initServerUpdate, initDrafts, initFiles, initKnowledge, initSettings, initTrash, initBackups, initStatus, initPalette, initNav]) init(context);
  if (backend.kind === 'local') {
    await linkedFile.restore();
    // Speicher dauerhaft machen, damit der Browser die Daten nicht aufräumt.
    navigator.storage?.persist?.();
    // Papierkorb: Was länger als 30 Tage drin liegt, endgültig löschen (mit Server macht das der Server).
    backend.service.purgeExpiredTrash().then(async (res) => {
      await backend.images.purge(res.images);
      await backend.attachments.purge(res.attachments);
    }).catch(() => {});
  } else {
    backend.service.onUnauthorized = () => { backend.refreshSession().then(() => render()); };
  }
  for (const dlg of $$('dialog')) {
    dlg.addEventListener('close', () => { if (pendingRender) { pendingRender = false; render(); } });
  }
  backend.onChange(onDataChanged);
  // Die Regie hat weitergeschaltet: nur Seiten neu zeichnen, die das zeigen.
  backend.onLive((msg) => {
    // Beim Weiterschalten ändert sich am Menü nichts, nur beim Start und Ende der Show.
    if (msg?.type === 'live' && !msg.full && document.body.dataset.page === 'live' && !$('dialog[open]') && !renderGate.held) { render({ menu: false }); return; }
    if (!['live', 'start', 'veranstaltungen'].includes(document.body.dataset.page)) { renderMenu(); return; }
    if ($('dialog[open]')) { pendingRender = true; return; }
    if (renderGate.held) { renderGate.pending = true; return; }
    render();
  });
  wireEvents();
  window.addEventListener('resize', () => { stickyOffset(); for (const nav of $$('main .subnav')) markScrollEdges(nav); });
  initScreensaver({ getEvents: () => (locked() ? [] : backend.service.listEvents()) });
  await render();
  if (!backend.session.hasUsers || locked()) openLogin();
  announceServerUpdate();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').then(() => backend.push.refresh()).catch(() => {});
    // Tippen auf eine Benachrichtigung, während die App schon offen ist.
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data?.type === 'open' && typeof e.data.hash === 'string' && e.data.hash.startsWith('#/')) location.hash = e.data.hash;
    });
  }
}

start();
