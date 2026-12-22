// Menü links (am Handy und iPad hochkant: von links hereingeschoben über „Menü“).
//
//   Start · Veranstaltungen (Termine, Orte, Vorlagen) · Inventar (Geräte und
//   Material, Lagerorte, Nachkaufen) · Wissen
//   Aktuelle Veranstaltung mit allen Abschnitten und dem Stand dahinter
//   Einstellungen (Dieses Gerät, Daten und Sicherung …)
//   Konto, Studio-Uhr, Hell/Dunkel (steht fest in index.html)
//
// „Aktuelle Veranstaltung“ ist die, die man gerade offen hat oder zuletzt
// offen hatte, sonst die laufende bzw. die nächste.

import { $, $$, esc, icon, registerActions, AREA_TABS, today } from './ui.js';
import { eventNav, splitEvents } from './views/events.js';
import { SETTINGS_SECTIONS } from './views/settings.js';
import { lastDate } from '../shared/sessions.js';
import { needsRestock } from '../shared/inventory.js';

const OPEN_KEY = 'technik-inventar:menu';
const EVENT_KEY = 'technik-inventar:menuEvent';
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* egal */ } };

let ctx;
let last = null; // letzter Stand, zum Neuzeichnen beim Auf-/Zuklappen

export function initNav(context) { ctx = context; }

/** Welche Veranstaltung steht im Menü? */
function menuEvent(events, { page, id }) {
  const open = ['veranstaltungen', 'live', 'mappe'].includes(page) && id ? events.find((e) => e.id === id) : null;
  if (open) { write(EVENT_KEY, open.id); return open; }
  const running = events.find((e) => e.live?.status === 'running');
  if (running) return running;
  const t = today();
  const recent = events.find((e) => e.id === read(EVENT_KEY, ''));
  if (recent && (lastDate(recent) || '9999') >= t) return recent;
  return splitEvents(events, t).upcoming[0] ?? null;
}

const row = ({ href, label, ico, active, side = '', cls = 'nav-item' }) => `
  <a class="${cls} ${active ? 'active' : ''}" href="${href}" ${active ? 'aria-current="page"' : ''}>${ico ? icon(ico) : ''}<span class="nav-label">${esc(label)}</span>${side}</a>`;

/** Bereich mit Unterseiten: Link und daneben der Pfeil zum Auf- und Zuklappen. */
function area({ id, href, label, ico, subs, isOpen, inArea, activeHref }) {
  const active = !isOpen && inArea;
  return `
    <div class="nav-area">
      ${row({ href, label, ico, active })}
      <button type="button" class="nav-toggle" data-action="toggle-nav" data-area="${id}" aria-expanded="${isOpen}" aria-label="${esc(label)} ${isOpen ? 'zuklappen' : 'aufklappen'}">${icon(isOpen ? 'up' : 'down')}</button>
    </div>
    ${isOpen ? subs.map((s) => row({ ...s, ico: '', cls: 'nav-sub', active: s.href === activeHref })).join('') : ''}`;
}

export function renderNav(state) {
  last = state;
  const { page, navPage, id, section, events, items = [] } = state;
  const prefs = read(OPEN_KEY, {});
  // Ohne eigene Wahl: offen, solange man in dem Bereich ist.
  const isOpen = (key, inArea) => (inArea ? prefs[key] !== 'zu' : prefs[key] === 'auf');
  const event = menuEvent(events, state);
  const inEvent = page === 'veranstaltungen' && Boolean(id);
  const low = items.filter(needsRestock).length;
  const count = (n) => (n ? `<span class="nav-n">${n}</span>` : '');

  const evArea = navPage === 'veranstaltungen' && !inEvent && page !== 'mappe';
  const invArea = navPage === 'inventar';
  const activeHref = id ? (page === 'inventar' ? '#/inventar' : page === 'lager' ? '#/lager' : page === 'orte' ? '#/orte' : '') : `#/${page}`;

  const eventOpen = prefs.event !== 'zu';
  const activeSection = inEvent ? section || 'uebersicht' : '';
  $('#side-nav').innerHTML = `
    ${row({ href: '#/start', label: 'Start', ico: 'home', active: page === 'start' })}
    ${area({ id: 'veranstaltungen', href: '#/veranstaltungen', label: 'Veranstaltungen', ico: 'calendar', subs: AREA_TABS.veranstaltungen, isOpen: isOpen('veranstaltungen', evArea), inArea: evArea, activeHref })}
    ${area({ id: 'inventar', href: '#/inventar', label: 'Inventar', ico: 'box', subs: AREA_TABS.inventar.map((t) => (t.id === 'nachkaufen' ? { ...t, side: count(low) } : t)), isOpen: isOpen('inventar', invArea), inArea: invArea, activeHref })}
    ${row({ href: '#/wissen', label: 'Wissen', ico: 'book', active: page === 'wissen' })}
    ${event ? `
      <button type="button" class="nav-event" data-action="toggle-nav" data-area="event" aria-expanded="${eventOpen}"><span class="nav-label">${esc(event.title)}</span>${icon(eventOpen ? 'up' : 'down')}</button>
      ${event.live?.status === 'running' ? `<a class="live-link" href="#/live/${esc(event.id)}"><span class="live-dot"></span><span class="live-link-text">Live</span></a>` : ''}
      ${eventOpen ? eventNav(event).map((x) => row({
    href: `#/veranstaltungen/${esc(event.id)}/${x.id}`, label: x.label, ico: x.icon, active: x.id === activeSection,
    side: x.count ? `<span class="nav-n ${x.tone ?? ''}">${esc(x.count)}</span>` : '',
  })).join('') : ''}` : ''}`;

  const inSettings = page === 'einstellungen';
  const settingsOpen = isOpen('einstellungen', inSettings);
  $('#side-settings').innerHTML = area({
    id: 'einstellungen', href: '#/einstellungen', label: 'Einstellungen', ico: 'gear', isOpen: settingsOpen, inArea: inSettings,
    subs: SETTINGS_SECTIONS.map((s) => ({ label: s.label, href: `#/einstellungen/${s.id}` })),
    activeHref: `#/einstellungen/${SETTINGS_SECTIONS.some((s) => s.id === id) ? id : SETTINGS_SECTIONS[0].id}`,
  });
}

// ---------- Handy: Menü öffnen und schließen ----------

export function setMenu(open) {
  document.documentElement.classList.toggle('menu-open', open);
  for (const b of $$('[data-action="open-menu"]')) b.setAttribute('aria-expanded', String(open));
  if (open) $('.side-close')?.focus();
}

registerActions({
  'open-menu': () => setMenu(true),
  'close-menu': () => { setMenu(false); $('nav.tabs [data-action="open-menu"]')?.focus(); },
  'toggle-nav': (el) => {
    const prefs = read(OPEN_KEY, {});
    prefs[el.dataset.area] = el.getAttribute('aria-expanded') === 'true' ? 'zu' : 'auf';
    write(OPEN_KEY, prefs);
    if (last) renderNav(last);
    $(`[data-action="toggle-nav"][data-area="${el.dataset.area}"]`)?.focus();
  },
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.documentElement.classList.contains('menu-open')) setMenu(false);
});
