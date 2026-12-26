// Startseite: Was ist heute, was ist noch offen, was kommt als Nächstes?
//
//   Oben   die Veranstaltung, um die es gerade geht: läuft live → sonst heute →
//          sonst die nächste. Mit den Terminen des Tages als Zeitleiste und
//          Knöpfen zu allen Abschnitten.
//   Links  „Noch offen“: was bei den nächsten Veranstaltungen noch fehlt
//          (views/prep.js), offene Rückkontrollen und Material zum Nachkaufen
//          stehen auf ihren eigenen Seiten.
//   Rechts die nächsten Veranstaltungen und was zuletzt geändert wurde.
//
// Sobald man etwas ins Suchfeld tippt, stehen statt der Übersicht die Treffer da.

import { placeIndex, summarizeReturnCheck } from '../../shared/inventory.js';
import { $, esc, icon, plural, today, fmtDateTime, pageHead, menuButton } from '../ui.js';
import { searchState, searchField, searchResults } from './search.js';
import { micsEnabled, micSummary } from '../../shared/mics.js';
import { splitEvents, dateBadge, relativeDay, daysUntil, eventSections, focusDate, nextSessionText, dayOfText, onDay } from './events.js';
import { hasSessions, sessionTitle, dateRangeText } from '../../shared/sessions.js';
import { liveState } from '../../shared/script.js';
import { patchUsedCount } from '../../shared/patch.js';
import { stagePlans } from '../../shared/stage.js';
import { shiftSummary, rolesOf } from '../../shared/shifts.js';
import { openPoints } from './prep.js';
import { matchesTeams, pushHint } from './team.js';

let ctx;
const svc = () => ctx.backend.service;

export function initHome(context) {
  ctx = context;
  // Zeitleiste mitlaufen lassen, ohne die Seite neu zu zeichnen.
  setInterval(() => {
    for (const el of document.querySelectorAll('[data-timeline]')) {
      const event = shown.find((e) => e.id === el.dataset.timeline);
      if (event) el.innerHTML = timelineHtml(event, today());
    }
  }, 30000);
}
let shown = []; // Veranstaltungen oben auf der Seite (für die Zeitleiste)

export async function viewHome() {
  const [items, locations, articles, events] = await Promise.all([
    svc().listItems(), svc().listLocations(), svc().listArticles(), svc().listEvents(),
  ]);
  const q = searchState.query.trim();
  const body = q
    ? searchResults(q, { items, locations, articles, place: placeIndex(items, locations) })
    : await dashboard({ items, locations, events });
  const date = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  const entry = (action, ico, label) => `<button class="menu-item" type="button" data-action="${action}">${icon(ico)} ${label}</button>`;
  const add = ctx.canEdit() ? menuButton(`${icon('plus')}<span class="d-only">Neu</span>${icon('down', 'd-only')}`,
    entry('new-event', 'calendar', 'Veranstaltung') + entry('new-item', 'box', 'Gerät oder Material')
    + entry('new-location', 'shelf', 'Lagerort') + entry('new-article', 'book', 'Anleitung'), { cls: 'new-menu', button: 'btn primary', label: 'Neu anlegen' }) : '';
  return `
    <div class="home">
      ${pageHead({ title: date, actions: `${searchField()}${add}` })}
      <div id="search-results">${body}</div>
    </div>`;
}

const more = (href, label) => `<a class="more" href="${href}">${label}</a>`;

async function dashboard({ items, locations, events }) {
  const t = today();
  if (!items.length && !locations.length && !events.length) return firstSteps();

  const { upcoming } = splitEvents(events, t);
  const running = events.filter((e) => e.live?.status === 'running');
  const todays = upcoming.filter((e) => onDay(e, t) && !running.includes(e));
  // Oben: läuft live und was heute ist, sonst die nächste Veranstaltung.
  shown = [...running, ...todays].slice(0, 3);
  if (!shown.length) shown = upcoming.filter((e) => focusDate(e, t)).slice(0, 1);

  const next = upcoming.filter((e) => !shown.includes(e)).slice(0, 5);
  const history = ctx.canEdit() ? await svc().listHistory({ limit: 4 }).catch(() => []) : [];

  return `
    ${shown.map((e) => todayBox(e, t)).join('')}
    <div class="cols">
      <div class="stack">${await openBox(shown.concat(next), t)}</div>
      <div class="stack">
        <section class="panel">
          <div class="panel-head"><h2>Nächste Veranstaltungen</h2>${more('#/veranstaltungen', 'Alle')}</div>
          ${next.length ? `<ul class="rows">${next.map((e) => nextRow(e, t)).join('')}</ul>`
    : `<p class="panel-empty">${shown.length ? 'Danach ist nichts weiter geplant.' : 'Nichts geplant.'}${ctx.canEdit() ? ' <button class="link" data-action="new-event">Veranstaltung anlegen</button>' : ''}</p>`}
        </section>
        ${history.length ? `
        <section class="panel">
          <div class="panel-head"><h2>Zuletzt geändert</h2>${more('#/einstellungen/verlauf', 'Verlauf')}</div>
          <ul class="rows">${history.map((h) => historyRow(h, t)).join('')}</ul>
        </section>` : ''}
      </div>
    </div>`;
}

// ---------- Oben: die Veranstaltung, um die es gerade geht ----------

const clockNow = () => new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

/** Die Termine von heute mit Uhrzeit, als Balken nebeneinander (Breite = Dauer). */
function timelineHtml(e, t) {
  const list = hasSessions(e) ? e.sessions.filter((s) => s.date === t && s.time)
    : e.date === t && e.time ? [{ time: e.time, endTime: e.endTime, title: 'Beginn' }] : [];
  if (!list.length) return '';
  const now = minutes(clockNow());
  return list.map((s, i) => {
    const from = minutes(s.time);
    // Ohne Ende: bis zum nächsten Termin, höchstens zwei Stunden.
    const to = s.endTime && minutes(s.endTime) > from ? minutes(s.endTime) : Math.max(from + 15, Math.min(from + 120, list[i + 1] ? minutes(list[i + 1].time) : 1440));
    const state = now >= to ? 'done' : now >= from ? 'now' : '';
    const name = s.title ?? sessionTitle(e, s);
    const text = state === 'now' ? `<strong>${esc(name)} läuft</strong>${s.endTime ? ` bis ${esc(s.endTime)}` : ''}`
      : state === 'done' ? `${esc(name)} vorbei` : `<strong>${esc(name)}</strong> ${esc(s.time)}`;
    return `<span class="tl ${state}" style="flex-grow:${Math.max(30, to - from)}" title="${esc(`${name}, ${s.time}${s.endTime ? ` bis ${s.endTime}` : ''}`)}">
      <span class="tl-bar"><span style="width:${state === 'now' ? Math.round(((now - from) / (to - from)) * 100) : state === 'done' ? 100 : 0}%"></span></span>
      <span class="tl-text">${text}</span></span>`;
  }).join('');
}

function todayBox(e, t) {
  const live = e.live?.status === 'running';
  const base = `#/veranstaltungen/${esc(e.id)}`;
  const team = shiftSummary(e);
  const check = summarizeReturnCheck(e);
  const patch = patchUsedCount(e);
  const st = live ? liveState(e) : null;
  const day = focusDate(e, t);
  const cues = e.cues?.length ?? 0;
  const hasDay = onDay(e, t);
  const when = hasDay ? [dayOfText(e, t) ? `Heute, ${dayOfText(e, t)}` : 'Heute', e.location]
    : hasSessions(e) ? [nextSessionText(e, t), e.location]
      : [day ? `${relativeDay(day, t)}, ${new Date(`${day}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}` : '', e.time ? `${e.time} Uhr` : '', e.location];
  const ico = Object.fromEntries(eventSections().map((x) => [x.id, x.icon]));
  const tile = (href, i, title, sub = '', cls = '') => `
    <a class="tt ${cls}" href="${href}">${icon(i)}<span><strong>${title}</strong>${sub ? `<small>${sub}</small>` : ''}</span></a>`;
  const plans = stagePlans(e).length;
  const mics = micsEnabled(e) ? micSummary(e) : null;
  const tiles = [
    cues ? tile(`#/live/${esc(e.id)}`, 'play', 'Live-Ansicht', '', 'main') : '',
    cues && ctx.canRegie() ? tile(`#/live/${esc(e.id)}/regie`, 'clapper', 'Regie', 'GO-Knopf', 'second') : '',
    tile(`${base}/team`, ico.team, 'Team', team.needed ? `${team.filled} von ${team.needed}` : 'keine Rollen'),
    tile(`${base}/geraete`, ico.geraete, 'Geräte', check.total ? plural(check.total, 'Eintrag', 'Einträge') : 'keine'),
    tile(`${base}/ablauf`, ico.ablauf, 'Ablauf', cues ? plural(e.cues.filter((c) => c.type !== 'abschnitt').length, 'Baustein', 'Bausteine') : 'noch leer'),
    tile(`${base}/kanaele`, ico.kanaele, 'Kanäle', patch ? `${patch} belegt` : 'noch leer'),
    mics ? tile(`${base}/mikrofone`, ico.mikrofone, 'Mikrofone', mics.mics ? `${mics.assigned} von ${mics.mics}` : 'noch leer') : '',
    tile(`${base}/buehne`, ico.buehne, 'Bühne', plans ? plural(plans, 'Plan', 'Pläne') : 'kein Plan'),
  ].join('');
  const timeline = timelineHtml(e, t);
  return `
    <section class="today ${live ? 'is-live' : ''}">
      <div class="today-head">
        <a class="today-title" href="${base}">
          <span class="today-when">${live ? '<span class="live-dot"></span> Läuft gerade live' : esc(when.filter(Boolean).join(', '))}</span>
          <strong>${esc(e.title)}</strong>
          ${live && st.current ? `<span class="today-now">Jetzt ${st.number}. ${esc(st.current.title)}${st.next ? `, danach ${esc(st.next.title)}` : ''}</span>` : ''}
        </a>
        ${timeline ? `<div class="timeline" data-timeline="${esc(e.id)}">${timeline}</div>` : ''}
      </div>
      <div class="today-tiles">${tiles}</div>
    </section>`;
}

// ---------- Noch offen ----------

async function openBox(events, t) {
  const user = ctx.user();
  const canEdit = ctx.canEdit();
  // Was in den nächsten zwei Monaten ansteht; Weiteres hat noch Zeit.
  const soon = events.filter((e) => focusDate(e, t) && daysUntil(focusDate(e, t), t) <= 60);
  const points = soon.flatMap((e) => openPoints(e).map((p) => ({ ...p, event: e })));
  const wanted = points.some((p) => p.section === 'team');
  const pushState = wanted && user ? await ctx.backend.push.state().catch(() => '') : '';
  const several = new Set(points.map((p) => p.event.id)).size > 1;

  const row = (p) => {
    const e = p.event;
    const href = `#/veranstaltungen/${esc(e.id)}/${p.section}`;
    let sub = p.sub;
    let extra = '';
    let buttons = `<a class="btn small" href="${href}">${canEdit ? p.button : 'Ansehen'}</a>`;
    if (p.section === 'team') {
      const mine = user ? rolesOf(e, user.id).map((x) => x.role) : [];
      const open = shiftSummary(e).roles.filter((r) => r.open);
      sub = mine.length ? `Du machst ${[...new Set(mine)].join(', ')}` : user ? 'Du bist noch nicht eingetragen' : '';
      extra = `<div class="chips">${open.map((r) => `<span class="pill ${matchesTeams(r.role, user) && !mine.includes(r.role) ? 'pill-match' : ''}">${r.open} ${esc(r.role)}${r.session ? ` (${esc(r.session)})` : ''}</span>`).join('')}</div>`;
      buttons = `${canEdit && ctx.backend.kind === 'server' ? `<button class="btn small" data-action="notify-event" data-event="${esc(e.id)}">${icon('bell')} Alle erinnern</button>` : ''}
        <a class="btn small soft" href="${href}">${user ? 'Eintragen' : 'Ansehen'}</a>`;
    }
    return `
      <li class="${extra ? 'top' : ''}">
        <span class="row-ico">${icon(p.icon)}</span>
        <div class="row-main"><strong>${esc(p.title)}</strong>${sub || several ? `<span class="sub">${esc([several ? e.title : '', sub].filter(Boolean).join(', '))}</span>` : ''}${extra}</div>
        <div class="row-side">${buttons}</div>
      </li>`;
  };
  return `
    <section class="panel todo">
      <div class="panel-head"><h2>Noch offen</h2>${points.length ? `<span class="count">${points.length}</span>` : ''}</div>
      ${points.length ? `<ul class="rows">${points.slice(0, 8).map(row).join('')}</ul>
        ${points.length > 8 ? `<p class="muted small panel-foot">und ${points.length - 8} weitere</p>` : ''}`
    : '<p class="panel-empty">Für die nächsten Veranstaltungen ist alles erledigt.</p>'}
      ${pushHint(pushState, { compact: true })}
    </section>`;
}

// ---------- Rechte Spalte ----------

function nextRow(e, t) {
  const team = shiftSummary(e);
  const when = hasSessions(e) ? [nextSessionText(e, t), dateRangeText(e)] : [e.date ? relativeDay(e.date, t) : 'ohne Datum'];
  return `
    <li><a href="#/veranstaltungen/${esc(e.id)}">
      ${dateBadge(focusDate(e, t), t)}
      <span class="row-main"><strong>${esc(e.title)}</strong><span class="sub">${esc([...when, e.location].filter(Boolean).join(', '))}</span></span>
      <span class="row-side">${team.open ? `<span class="pill pill-beschaedigt">${team.open} frei</span>` : `<span class="pill">${e.items.length ? plural(e.items.length, 'Gerät', 'Geräte') : 'Keine Geräte'}</span>`}</span>
    </a></li>`;
}

const HREF = { item: 'inventar', location: 'lager', event: 'veranstaltungen', article: 'wissen' };
function historyRow(h, t) {
  const at = fmtDateTime(h.at);
  const time = new Date(h.at).toLocaleDateString('sv-SE') === t ? at.slice(-5) : at.slice(0, 6);
  const inner = `<span class="row-main"><strong>${esc(h.entityName || h.text)}</strong><span class="sub">${esc(h.user?.name ?? 'unbekannt')}: ${esc(h.text)}</span></span><span class="row-side muted">${esc(time)}</span>`;
  return `<li>${HREF[h.type] && h.action !== 'delete' ? `<a href="#/${HREF[h.type]}/${esc(h.entityId)}">${inner}</a>` : inner}</li>`;
}

/** Noch leer: so fängt man an. */
function firstSteps() {
  const step = (ico, title, text, href, button) => `
    <li><span class="row-ico">${icon(ico)}</span>
      <div class="row-main"><strong>${title}</strong><span class="sub">${text}</span></div>
      <a class="btn small" href="${href}">${button}</a></li>`;
  return `
    <section class="panel">
      <div class="panel-head"><h2>So geht’s los</h2></div>
      <ul class="rows">
        ${step('shelf', 'Lagerorte anlegen', 'Kabelwagen, Schränke und ihre Boxen', '#/lager', 'Anlegen')}
        ${step('box', 'Inventar erfassen', 'Geräte, Material und Flight Cases', '#/inventar', 'Erfassen')}
        ${step('calendar', 'Veranstaltung planen', 'Geräte einplanen und danach zurück abhaken', '#/veranstaltungen', 'Planen')}
      </ul>
      ${ctx.canEdit() ? '' : '<p class="muted small panel-foot">Zum Anlegen bitte zuerst <button class="link" data-action="login">anmelden</button>.</p>'}
    </section>`;
}
