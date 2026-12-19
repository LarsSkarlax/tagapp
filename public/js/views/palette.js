// Schnellsuche („Wohin?“): ein Feld, das überall erreichbar ist –
// Lupe oben, Strg+K / ⌘K oder „/“.
//
// Findet Veranstaltungen (auch direkt einen Reiter: „weihnacht kanäle“),
// Geräte mit ihrem Lagerort, Wagen/Boxen, Anleitungen, Seiten und Befehle
// („Neue Veranstaltung“, „Dunkel“ …). Ohne Eingabe stehen da die Dinge, die
// man unter Zeitdruck am ehesten braucht: was gerade live ist, die nächste
// Veranstaltung mit ihren Reitern und zuletzt Geöffnetes.
//
// Bedienung: ↑/↓ wählen, Enter öffnen, Esc schließen – oder einfach antippen.

import { $, $$, esc, icon, actions, registerActions, today, amount } from '../ui.js';
import { placeIndex } from '../../shared/inventory.js';
import { itemMatches } from './inventory.js';
import { articleMatches } from './knowledge.js';
import { splitEvents, relativeDay, eventSections } from './events.js';
import { toggleTheme } from '../theme.js';
import { openScreensaver } from '../screensaver.js';

let ctx;
const svc = () => ctx.backend.service;
const RECENT_KEY = 'technik-inventar:recent';
const state = { entries: [], active: 0, data: null };

export function initPalette(context) {
  ctx = context;
  const input = $('#cmdk-input');
  input.addEventListener('input', () => { state.active = 0; draw(); });
  input.addEventListener('keydown', onInputKey);
  const list = $('#cmdk-list');
  list.addEventListener('click', (e) => {
    const row = e.target.closest('[data-i]');
    if (row) choose(Number(row.dataset.i));
  });
  list.addEventListener('mousemove', (e) => {
    const row = e.target.closest('[data-i]');
    if (row && Number(row.dataset.i) !== state.active) { state.active = Number(row.dataset.i); mark(); }
  });
  $('#cmdk').addEventListener('close', () => { state.data = null; });
  // Klick auf den abgedunkelten Hintergrund schließt.
  $('#cmdk').addEventListener('click', (e) => { if (e.target.id === 'cmdk') e.target.close(); });
  document.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'k') {
      e.preventDefault();
      if ($('#cmdk').open) $('#cmdk').close(); else openPalette();
      return;
    }
    if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey
      && !e.target.closest?.('input, textarea, select, [contenteditable]') && !$('dialog[open]')) {
      e.preventDefault();
      openPalette();
    }
  });
}

export async function openPalette(query = '') {
  if (document.body.classList.contains('locked')) return; // erst anmelden
  const dlg = $('#cmdk');
  const input = $('#cmdk-input');
  input.value = query;
  state.active = 0;
  state.data = null;
  if (!dlg.open) dlg.showModal();
  input.focus();
  draw();
  try {
    const [items, locations, articles, events] = await Promise.all([
      svc().listItems(), svc().listLocations(), svc().listArticles(), svc().listEvents(),
    ]);
    state.data = { items, locations, articles, events, place: placeIndex(items, locations) };
    if (dlg.open) draw();
  } catch (err) { ctx.handleError(err); }
}

// ---------- Zuletzt geöffnet ----------

/** Wird nach jedem Neuzeichnen aufgerufen (app.js) und merkt sich Detailseiten. */
export function rememberVisit(page, id, title) {
  if (!id || !title || !KIND[page]) return;
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]').filter((r) => r && !(r.page === page && r.id === id));
    list.unshift({ page, id, title: title.slice(0, 120) });
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 8)));
  } catch { /* egal */ }
}
function recent() {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]').filter((r) => r && KIND[r.page]); } catch { return []; }
}
const KIND = {
  veranstaltungen: { icon: 'calendar', label: 'Veranstaltung' },
  inventar: { icon: 'box', label: 'Inventar' },
  lager: { icon: 'shelf', label: 'Lagerort' },
  orte: { icon: 'pin', label: 'Ort' },
  wissen: { icon: 'book', label: 'Anleitung' },
};

// ---------- Einträge ----------

const norm = (s) => String(s ?? '').toLowerCase();
const words = (q) => norm(q).split(/\s+/).filter(Boolean);
const allIn = (ws, text) => ws.every((w) => text.includes(w));
const go = (hash) => () => { location.hash = hash; };
/** Eine Aktion aus einer anderen Ansicht ausführen (wie ein Klick auf einen Knopf). */
const act = (name, dataset = {}) => () => {
  const el = document.createElement('button');
  Object.assign(el.dataset, dataset);
  return actions[name]?.(el);
};

const SECTION_WORDS = { ablauf: 'live-script ablauf script cue textbuch regie', rueckkontrolle: 'rückkontrolle check zurück', kanaele: 'kanäle kanalbelegung patch mischpult stagebox sq5 allen heath', geraete: 'geräte packliste', team: 'team leute besetzung', buehne: 'bühne bühnenplan plan aufbau', mikrofone: 'mikrofone mikros mikrofon headset funk mic belegung' };

function pages() {
  const edit = ctx.canEdit();
  return [
    { group: 'Seiten', icon: 'home', title: 'Start', run: go('#/start'), keys: 'start übersicht home' },
    { group: 'Seiten', icon: 'calendar', title: 'Veranstaltungen', run: go('#/veranstaltungen'), keys: 'veranstaltungen events termine' },
    { group: 'Seiten', icon: 'stage', title: 'Orte', sub: 'Veranstaltungen › Räume mit Grundriss für Bühnenpläne', run: go('#/orte'), keys: 'orte raum aula bühne grundriss' },
    { group: 'Seiten', icon: 'sliders', title: 'Vorlagen', sub: 'Veranstaltungen › Kanalbelegung und Bühnen-Bausteine', run: go('#/vorlagen'), keys: 'vorlagen kanalbelegung standard bausteine bühnenplan mischpult stagebox' },
    { group: 'Seiten', icon: 'box', title: 'Inventar', sub: 'Geräte & Material', run: go('#/inventar'), keys: 'inventar geräte liste material' },
    { group: 'Seiten', icon: 'shelf', title: 'Lagerorte', sub: 'Inventar › Wagen, Schränke und Boxen', run: go('#/lager'), keys: 'lager lagerorte wagen boxen' },
    { group: 'Seiten', icon: 'book', title: 'Wissen', run: go('#/wissen'), keys: 'wissen anleitungen hilfe' },
    { group: 'Seiten', icon: 'alert', title: 'Nachkaufen', sub: 'Verbrauchsmaterial, das knapp ist', run: act('show-restock'), keys: 'nachkaufen einkaufen leer material' },
    { group: 'Seiten', icon: 'sliders', title: 'Einstellungen', sub: 'Dieses Gerät: Benachrichtigungen, Darstellung', run: go('#/einstellungen/geraet'), keys: 'einstellungen benachrichtigungen push darstellung dunkel installieren' },
    { group: 'Seiten', icon: 'sliders', title: 'Daten & Sicherung', sub: 'Einstellungen › Speicherort, Datei, Sicherung', run: go('#/einstellungen/daten'), keys: 'daten sicherung backup automatisch speicher datei server wiederherstellen' },
    { group: 'Seiten', icon: 'users', title: 'Benutzer', sub: 'Einstellungen › Benutzer und Team-Labels', run: go('#/einstellungen/benutzer'), keys: 'benutzer konto passwort team labels' },
    { group: 'Seiten', icon: 'info', title: 'Systemstatus', sub: 'Einstellungen › Version, Verbindung, Fehlerbericht', run: go('#/einstellungen/status'), keys: 'systemstatus status system version verbindung server fehler fehlerbericht update aktualisieren diagnose' },
    { group: 'Seiten', icon: 'info', title: 'Was ist neu?', sub: 'Neuigkeiten der letzten Versionen', run: act('whats-new'), keys: 'was ist neu neuigkeiten neues update version änderungen' },
    ...(edit ? [{ group: 'Seiten', icon: 'clock', title: 'Verlauf', sub: 'Wer hat was geändert?', run: go('#/einstellungen/verlauf'), keys: 'verlauf historie änderungen' }] : []),
    ...(edit ? [{ group: 'Seiten', icon: 'trash', title: 'Papierkorb', sub: 'Gelöschtes wiederherstellen', run: go('#/einstellungen/papierkorb'), keys: 'papierkorb gelöscht löschen wiederherstellen rückgängig mülleimer trash' }] : []),
  ];
}

function commands() {
  const edit = ctx.canEdit();
  const dark = document.documentElement.dataset.theme === 'dark'
    || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
  return [
    ...(edit ? [
      { group: 'Befehle', icon: 'plus', title: 'Neue Veranstaltung', run: act('new-event'), keys: 'neu veranstaltung event anlegen' },
      { group: 'Befehle', icon: 'plus', title: 'Neues Gerät / Material', run: act('new-item'), keys: 'neu gerät material set case anlegen' },
      { group: 'Befehle', icon: 'plus', title: 'Neuer Lagerort', run: act('new-location'), keys: 'neu lagerort wagen box anlegen' },
      { group: 'Befehle', icon: 'plus', title: 'Neue Anleitung', run: act('new-article'), keys: 'neu anleitung wissen anlegen' },
    ] : [{ group: 'Befehle', icon: 'user', title: 'Anmelden', run: act('login'), keys: 'anmelden login' }]),
    { group: 'Befehle', icon: 'clock', title: 'Studio-Uhr zeigen', sub: 'Bildschirmschoner mit Countdown zur nächsten Show', run: () => openScreensaver({ fullscreen: true }), keys: 'uhr studio-uhr vollbild bildschirmschoner screensaver countdown zeit' },
    { group: 'Befehle', icon: dark ? 'sun' : 'moon', title: dark ? 'Hell schalten' : 'Dunkel schalten', run: () => toggleTheme(), keys: 'dunkel hell modus theme nacht' },
  ];
}

function liveEntries(events) {
  return events.filter((e) => e.live?.status === 'running').flatMap((e) => [
    { group: 'Jetzt live', icon: 'play', title: `${e.title} – Live-Ansicht`, sub: 'Was ist gerade dran?', run: go(`#/live/${e.id}`), live: true },
    ...(ctx.canRegie() ? [{ group: 'Jetzt live', icon: 'play', title: `${e.title} – Regie`, sub: 'Weiterschalten', run: go(`#/live/${e.id}/regie`) }] : []),
  ]);
}

function emptyEntries() {
  const out = [];
  const d = state.data;
  const t = today();
  const sections = eventSections();
  if (d) {
    out.push(...liveEntries(d.events));
    const next = splitEvents(d.events, t).upcoming.find((e) => e.live?.status !== 'running');
    if (next) {
      const when = [next.date ? relativeDay(next.date, t) : 'ohne Datum', next.time ? `${next.time} Uhr` : ''].filter(Boolean).join(' · ');
      out.push({ group: `Als Nächstes: ${next.title} (${when})`, icon: 'calendar', title: 'Übersicht', run: go(`#/veranstaltungen/${next.id}`) });
      for (const x of sections.filter((s) => !['uebersicht', 'verlauf'].includes(s.id) && s.when(next))) {
        out.push({ group: `Als Nächstes: ${next.title} (${when})`, icon: x.icon, title: x.label, run: go(`#/veranstaltungen/${next.id}/${x.id}`) });
      }
      if (next.cues?.length && next.live?.status !== 'running') {
        out.push({ group: `Als Nächstes: ${next.title} (${when})`, icon: 'play', title: 'Live-Ansicht', run: go(`#/live/${next.id}`) });
      }
    }
  }
  const here = location.hash;
  for (const r of recent().slice(0, 5)) {
    const hash = `#/${r.page}/${r.id}`;
    if (here.startsWith(hash)) continue;
    out.push({ group: 'Zuletzt geöffnet', icon: KIND[r.page].icon, title: r.title, sub: KIND[r.page].label, run: go(hash) });
  }
  out.push(...commands());
  return out;
}

function searchEntries(q) {
  const ws = words(q);
  const d = state.data;
  const out = [];
  const t = today();
  if (d) {
    // Ziele innerhalb einer Veranstaltung: ihre Reiter, dazu Live-Ansicht und Regie.
    const targets = [
      ...eventSections().filter((x) => x.id !== 'uebersicht').map((x) => ({
        label: x.label, icon: x.icon, words: norm(`${x.label} ${SECTION_WORDS[x.id] ?? ''}`), hash: (e) => `#/veranstaltungen/${e.id}/${x.id}`, when: x.when,
      })),
      { label: 'PDF-Mappe', icon: 'printer', words: 'pdf-mappe mappe pdf drucken ausdrucken druck', hash: (e) => `#/mappe/${e.id}` },
      { label: 'Live-Ansicht', icon: 'play', words: 'live-ansicht jetzt', hash: (e) => `#/live/${e.id}`, cues: true },
      ...(ctx.canRegie() ? [{ label: 'Regie', icon: 'play', words: 'regie go weiterschalten', hash: (e) => `#/live/${e.id}/regie`, cues: true }] : []),
    ];
    // Veranstaltungen – zuerst die nächsten, vergangene danach.
    const { upcoming, past } = splitEvents(d.events, t);
    const evOut = [];
    for (const e of [...upcoming, ...past]) {
      const base = norm([e.title, e.location, e.date].join(' '));
      const when = [e.date ? relativeDay(e.date, t) : 'ohne Datum', e.time ? `${e.time} Uhr` : '', e.location].filter(Boolean).join(' · ');
      if (allIn(ws, base)) {
        evOut.push({ group: 'Veranstaltungen', icon: 'calendar', title: e.title, sub: when, run: go(`#/veranstaltungen/${e.id}`), live: e.live?.status === 'running' });
        continue;
      }
      // Steht ein Reiter im Suchbegriff („weihnacht kanäle“, „abiball regie“)? Dann direkt dorthin.
      const tabWords = ws.filter((w) => targets.some((x) => x.words.includes(w)));
      const rest = ws.filter((w) => !tabWords.includes(w));
      if (!tabWords.length || !rest.length || !allIn(rest, base)) continue;
      for (const x of targets) {
        if (x.cues && !e.cues?.length) continue;
        if (x.when && !x.when(e)) continue;
        if (!tabWords.some((w) => x.words.includes(w))) continue;
        evOut.push({ group: 'Veranstaltungen', icon: x.icon, title: `${e.title} › ${x.label}`, sub: when, run: go(x.hash(e)) });
      }
    }
    out.push(...evOut.slice(0, 8));

    // Geräte, Material, Sets – mit „wo gehört es hin?“
    const items = d.items.filter((i) => itemMatches(i, q, d.place));
    const starts = (i) => (norm(i.name).startsWith(ws[0]) ? 0 : 1);
    items.sort((a, b) => starts(a) - starts(b) || a.name.localeCompare(b.name, 'de'));
    out.push(...items.slice(0, 10).map((i) => ({
      group: 'Inventar', icon: i.kind === 'set' ? 'case' : i.kind === 'verbrauch' ? 'tape' : 'box', title: i.name,
      sub: `📍 ${d.place.path(i) || 'kein Lagerort'}${i.locationDetail ? ` · ${i.locationDetail}` : ''}`,
      side: amount(i), run: go(`#/inventar/${i.id}`),
    })));

    const loc = d.place.loc;
    out.push(...d.locations.filter((l) => allIn(ws, norm(loc.path(l.id)))).slice(0, 6).map((l) => ({
      group: 'Lager', icon: 'shelf', title: l.name, sub: loc.path(l.id), run: go(`#/lager/${l.id}`),
    })));

    out.push(...d.articles.filter((a) => articleMatches(a, q)).slice(0, 6).map((a) => ({
      group: 'Wissen', icon: 'book', title: a.title, sub: a.topic, run: go(`#/wissen/${a.id}`),
    })));
  }
  const hit = (x) => allIn(ws, norm(`${x.title} ${x.keys ?? ''}`));
  out.push(...pages().filter(hit), ...commands().filter(hit));
  // Gruppen, in denen ein Titel alle Wörter enthält („neue veranst“ → Befehl),
  // kommen nach oben; Treffer nur im Text (z. B. in einer langen Anleitung) nach unten.
  const titleHit = (x) => allIn(ws, norm(x.title));
  const rank = new Map();
  out.forEach((x, i) => {
    const r = (titleHit(x) ? 0 : 1000) + i;
    rank.set(x.group, Math.min(rank.get(x.group) ?? Infinity, r));
  });
  return out
    .map((x, i) => ({ x, i }))
    .sort((a, b) => rank.get(a.x.group) - rank.get(b.x.group) || (titleHit(b.x) - titleHit(a.x)) || a.i - b.i)
    .map(({ x }) => x);
}

// ---------- Zeichnen & Bedienen ----------

function draw() {
  const q = $('#cmdk-input').value.trim();
  state.entries = q ? searchEntries(q) : emptyEntries();
  if (state.active >= state.entries.length) state.active = 0;
  const list = $('#cmdk-list');
  if (!state.entries.length) {
    list.innerHTML = state.data || !q
      ? `<p class="cmdk-empty">Nichts gefunden für „${esc(q)}“.</p>`
      : '<p class="cmdk-empty">Lädt …</p>';
    return;
  }
  let group = null;
  list.innerHTML = state.entries.map((x, i) => {
    const head = x.group !== group ? `<div class="cmdk-group">${esc(x.group)}</div>` : '';
    group = x.group;
    return `${head}<div class="cmdk-row ${x.live ? 'is-live' : ''}" role="option" id="cmdk-${i}" data-i="${i}" aria-selected="${i === state.active}">
      <span class="cmdk-ico">${icon(x.icon)}</span>
      <span class="cmdk-main"><strong>${esc(x.title)}</strong>${x.sub ? `<span class="muted small">${esc(x.sub)}</span>` : ''}</span>
      ${x.side ? `<span class="qty small">${x.side}</span>` : ''}
      ${icon('chevron', 'cmdk-go')}
    </div>`;
  }).join('');
  mark();
}

function mark() {
  for (const row of $$('.cmdk-row', $('#cmdk-list'))) row.setAttribute('aria-selected', String(Number(row.dataset.i) === state.active));
  const row = $(`#cmdk-${state.active}`);
  $('#cmdk-input').setAttribute('aria-activedescendant', row ? row.id : '');
  row?.scrollIntoView({ block: 'nearest' });
}

function onInputKey(e) {
  const n = state.entries.length;
  if (e.key === 'ArrowDown' && n) { e.preventDefault(); state.active = (state.active + 1) % n; mark(); }
  else if (e.key === 'ArrowUp' && n) { e.preventDefault(); state.active = (state.active - 1 + n) % n; mark(); }
  else if (e.key === 'Enter') { e.preventDefault(); if (n) choose(state.active); }
}

async function choose(i) {
  const entry = state.entries[i];
  if (!entry) return;
  $('#cmdk').close();
  try { await entry.run(); } catch (err) { ctx.handleError(err); }
}

registerActions({ 'open-palette': () => openPalette() });
