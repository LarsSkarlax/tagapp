// Veranstaltungen › Termine: Liste und die Seite einer Veranstaltung.
//
// Eine Veranstaltung hat mehrere Abschnitte, sortiert wie die Arbeit abläuft:
// Übersicht, Team, Geräte, Bühne, Kanäle, Mikrofone, Ablauf, Dateien, Rückkontrolle.
// Am Computer stehen sie im Menü links (js/nav.js), am Handy als Liste auf der
// Übersicht und als Reiter über den Abschnitten. Neue Funktionen – z. B. eine
// Packliste – werden als weiterer Eintrag in SECTIONS ergänzt: { id, label,
// icon, render(event) }, dazu der Stand („noch leer“, „8 Einträge“) in prep.js.
// Der Reiter „Team“ (wer ist dabei?) steht in views/team.js, „Bühne“ in
// views/stage.js, „Kanäle“ in views/patch.js, „Ablauf“ (Live-Script) in views/script.js,
// „Mikrofone“ in views/mics.js. Reiter mit `when(event)` erscheinen nur, wenn
// sie bei der Veranstaltung eingeschaltet sind (z. B. die Mikrofon-Belegung).

import {
  CONDITION_LABEL, RETURN_STATUS_LABEL, summarizeReturnCheck, eventConsumption, placeIndex, amountText,
} from '../../shared/inventory.js';
import {
  $, $$, esc, fmtDateTime, today, groupBy, toast, confirmDialog, textDialog, registerActions, registerChanges,
  changedBy, loginHint, historyHtml, amount, plural, icon, areaHead, pageHead, AREA_TABS, trashToast,
} from '../ui.js';
import { sectionScript } from './script.js';
import { sectionState } from './prep.js';
import { sectionTeam, shiftPills, shiftEditor, readShiftEditor, setShiftSessions, notifyEvent } from './team.js';
import { shiftSummary } from '../../shared/shifts.js';
import { sessionEditor, readSessionEditor, sessionPlan } from './sessions.js';
import {
  hasSessions, lastDate, nextSession, isNow, sessionTitle, sessionsSummary, dateRangeText, longDateText, timeRange,
} from '../../shared/sessions.js';
import { sectionPatch } from './patch.js';
import { sectionStage } from './stage.js';
import { sectionMics } from './mics.js';
import { sectionRuns, hasRuns } from './runs.js';
import { filesBox } from './files.js';
import { micsEnabled } from '../../shared/mics.js';

let ctx; // { backend, render, handleError, canEdit }
const state = { onlyOpen: false };

// icon: Symbol aus index.html. short: kürzerer Name für schmale Reiter.
// hidden: kein eigener Eintrag (Verlauf steht unten auf der Übersicht, „Ganzer Verlauf“ führt hin).
// when(event): nur zeigen, wenn das bei der Veranstaltung eingeschaltet ist.
const SECTIONS = [
  { id: 'uebersicht', label: 'Übersicht', icon: 'info', render: sectionOverview },
  { id: 'team', label: 'Team', icon: 'users', render: sectionTeam },
  { id: 'geraete', label: 'Geräte', icon: 'box', render: sectionItems },
  { id: 'buehne', label: 'Bühne', icon: 'stage', render: sectionStage },
  { id: 'kanaele', label: 'Kanäle', icon: 'sliders', render: sectionPatch },
  { id: 'mikrofone', label: 'Mikrofone', short: 'Mikros', icon: 'mic', render: sectionMics, when: micsEnabled },
  { id: 'ablauf', label: 'Ablauf', icon: 'list', render: sectionScript },
  { id: 'dateien', label: 'Dateien', icon: 'clip', render: sectionFiles },
  { id: 'rueckkontrolle', label: 'Rückkontrolle', short: 'Kontrolle', icon: 'check-square', render: sectionReturnCheck },
  { id: 'verlauf', label: 'Verlauf', icon: 'clock', hidden: true, render: sectionHistory },
  { id: 'zeiten', label: 'Echte Zeiten', icon: 'clock', hidden: true, render: sectionRuns, when: hasRuns },
];

/** Abschnitte einer Veranstaltung (für die Schnellsuche und die Startseite). `when(event)`: nur falls eingeschaltet. */
export const eventSections = () => SECTIONS.map(({ id, label, icon: ico, when }) => ({ id, label, icon: ico ?? 'chevron', when: when ?? (() => true) }));

/** Abschnitte, die bei dieser Veranstaltung zu sehen sind. */
const visibleSections = (event) => SECTIONS.filter((x) => !x.hidden && (!x.when || x.when(event)));

/** Dieselben Abschnitte für das Menü links, mit dem Stand dahinter („4/12“). */
export const eventNav = (event) => visibleSections(event).map((x) => {
  const { badge, tone } = sectionState(event, x.id);
  return { id: x.id, label: x.label, icon: x.icon, count: badge, tone };
});

export function initEvents(context) {
  ctx = context;
  // Termine im Dialog geändert → Termin-Auswahl bei den Rollen anpassen.
  $('#event-sessions').addEventListener('sessions-change', (e) => setShiftSessions($('#event-shifts'), e.detail.sessions));
  $('#event-form').addEventListener('submit', saveEvent);
  $('#event-items-form').addEventListener('submit', saveEventItems);
  $('#complete-form').addEventListener('submit', submitComplete);
}

const svc = () => ctx.backend.service;

/**
 * Teilt die Einträge einer Veranstaltung auf: Sets mit ihrem Inhalt zuerst,
 * der Rest nach Kategorie. `entries` darf gefiltert sein (z. B. nur offene).
 */
function groupEntries(event, entries = event.items) {
  const sets = event.items.filter((e) => e.kind === 'set');
  const setIds = new Set(sets.map((e) => e.itemId));
  const boxes = sets
    .map((set) => ({ set, self: entries.includes(set), parts: entries.filter((e) => e.setId === set.itemId && e.kind !== 'set') }))
    .filter((b) => b.self || b.parts.length);
  const rest = entries.filter((e) => e.kind !== 'set' && !(e.setId && setIds.has(e.setId)));
  return { boxes, categories: groupBy(rest, (e) => e.category || 'Ohne Kategorie') };
}

/** „Verbraucht: 5 Stück Batterien AA, 1 Rollen Gaffa“ */
function consumptionText(event) {
  const used = eventConsumption(event);
  return used.length ? used.map((c) => `${amountText(c.used, c)} ${c.name}`).join(', ') : '';
}

export function returnCheckBadge(event) {
  const s = summarizeReturnCheck(event);
  if (!s.total) return '<span class="pill">Keine Geräte</span>';
  if (event.returnCheck.completedAt) {
    return [
      s.fehlt ? `<span class="pill pill-fehlt">${s.fehlt} fehlt</span>` : '',
      s.beschaedigt ? `<span class="pill pill-beschaedigt">${s.beschaedigt} beschädigt</span>` : '',
      !s.fehlt && !s.beschaedigt ? '<span class="pill pill-ok">Alles zurück</span>' : '',
    ].join('');
  }
  const done = s.total - s.offen;
  return done ? `<span class="pill">Rückkontrolle ${done}/${s.total}</span>` : `<span class="pill">${s.total} Geräte</span>`;
}

// ---------- Liste ----------

const nowClock = () => new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

/** Findet an diesem Tag etwas statt (Datum oder einer der Termine)? */
export const onDay = (e, t = today()) => e.date === t || (e.sessions ?? []).some((s) => s.date === t);

/** Das Datum, um das es gerade geht: mehrtägig der nächste Termin, sonst das Datum. */
export const focusDate = (e, t = today(), clock = nowClock()) => (hasSessions(e) ? nextSession(e, t, clock)?.date ?? e.date : e.date);

/**
 * Mehrtägig: „Jetzt: Generalprobe“, „Heute Probe 3, 16:00 Uhr“,
 * „Show 1 in 5 Tagen“. Liefert '' bei einfachen Veranstaltungen.
 */
export function nextSessionText(e, t = today(), clock = nowClock()) {
  if (!hasSessions(e)) return '';
  const s = nextSession(e, t, clock);
  if (!s) return `bis ${relativeDay(lastDate(e), t)}`;
  const title = sessionTitle(e, s);
  if (isNow(s, t, clock)) return `Jetzt: ${title}`;
  const time = timeRange(s);
  if (s.date === t) return `Heute ${title}${time ? `, ${time}` : ''}`;
  if (daysUntil(s.date, t) === 1) return `Morgen ${title}${time ? `, ${time}` : ''}`;
  return `${title} ${relativeDay(s.date, t)}`;
}

/** „Tag 3 von 7“ während einer mehrtägigen Veranstaltung. */
export function dayOfText(e, t = today()) {
  if (!e.endDate || e.endDate === e.date || t < e.date || t > e.endDate) return '';
  return `Tag ${daysUntil(t, e.date) + 1} von ${daysUntil(e.endDate, e.date) + 1}`;
}

const DAY = 86400000;
const asDate = (iso) => new Date(`${iso}T12:00:00`);

/** Tage von heute bis zum Datum (0 = heute, negativ = vorbei). */
export const daysUntil = (iso, t = today()) => Math.round((asDate(iso) - asDate(t)) / DAY);

/** „Heute“, „Morgen“, „in 5 Tagen“, „in 3 Wochen“, „vor 2 Tagen“ … */
export function relativeDay(iso, t = today()) {
  const d = daysUntil(iso, t);
  if (d === 0) return 'Heute';
  if (d === 1) return 'Morgen';
  if (d === -1) return 'Gestern';
  const n = Math.abs(d);
  const span = n < 14 ? `${n} Tagen` : n < 60 ? `${Math.round(n / 7)} Wochen` : `${Math.round(n / 30)} Monaten`;
  return d > 0 ? `in ${span}` : `vor ${span}`;
}

/** Kalenderblatt: Wochentag, Tag, Monat. */
export function dateBadge(iso, t = today()) {
  if (!iso) return '<span class="date-badge none" aria-hidden="true">?</span>';
  const d = asDate(iso);
  const part = (o) => d.toLocaleDateString('de-DE', o).replace('.', '');
  return `<span class="date-badge ${iso === t ? 'today' : iso < t ? 'past' : ''}" aria-hidden="true">
    <span class="db-wd">${part({ weekday: 'short' })}</span><span class="db-day">${d.getDate()}</span><span class="db-mon">${part({ month: 'short' })}</span>
  </span>`;
}

/** Eine Zeile für eine Veranstaltung. */
export function eventRow(e, t = today()) {
  // Das Datum steht schon auf dem Kalenderblatt; hier nur „in 6 Tagen“ o. Ä.
  // Mehrtägig: der nächste Termin, Zeitraum und was alles dazugehört.
  const multi = hasSessions(e);
  const when = multi ? nextSessionText(e, t) : e.date ? relativeDay(e.date, t) : 'ohne Datum';
  const upcoming = (lastDate(e) || '9999') >= t;
  return `
    <li><a class="event-row" href="#/veranstaltungen/${esc(e.id)}">
      ${dateBadge(upcoming ? focusDate(e, t) : e.date, t)}
      <span class="row-main">
        <strong>${esc(e.title)}</strong>
        <span class="sub">${esc([when, e.location].filter(Boolean).join(', '))}</span>
        ${multi ? `<span class="sub">${esc([dateRangeText(e), sessionsSummary(e)].filter(Boolean).join(': '))}</span>` : ''}
      </span>
      <span class="row-side">${e.live?.status === 'running' ? '<span class="pill pill-live">Live</span>' : ''}${upcoming ? shiftPills(e, ctx.user()) : ''}${returnCheckBadge(e)}</span>
    </a></li>`;
}

/** Anstehend (nächste zuerst, ohne Datum am Ende) und vergangen (letzte zuerst). */
export function splitEvents(events, t = today()) {
  // Mehrtägige Veranstaltungen bleiben „anstehend“ bis zum letzten Tag.
  const upcoming = events.filter((e) => (lastDate(e) || '9999') >= t).reverse()
    .sort((a, b) => (focusDate(a, t) || '9999').localeCompare(focusDate(b, t) || '9999'));
  const past = events.filter((e) => (lastDate(e) || '9999') < t);
  return { upcoming, past };
}

export async function viewEvents() {
  const events = await svc().listEvents();
  const t = today();
  const { upcoming, past } = splitEvents(events, t);
  const todays = upcoming.filter((e) => onDay(e, t));
  const later = upcoming.filter((e) => !onDay(e, t));
  const group = (title, list) => (list.length ? `<section class="group"><h2>${title}</h2><ul class="rows card-rows">${list.map((e) => eventRow(e, t)).join('')}</ul></section>` : '');
  return `
    ${areaHead('Veranstaltungen', AREA_TABS.veranstaltungen, 'termine', ctx.canEdit() ? `<button class="btn primary" data-action="new-event">${icon('plus')} Veranstaltung</button>` : '', { sub: !events.length ? '' : upcoming.length ? `${upcoming.length} geplant, ${past.length} vergangen` : `${past.length} vergangen` })}
    ${ctx.canEdit() ? '' : loginHint('Um Veranstaltungen anzulegen oder Geräte abzuhaken,')}
    ${!events.length ? '<p class="empty">Noch keine Veranstaltungen. Leg eine an, plane die Geräte ein und hake sie danach bei der Rückkontrolle ab.</p>' : ''}
    ${group('Heute', todays)}
    ${group('Geplant', later)}
    ${group('Vergangen', past)}`;
}

// ---------- Einzelne Veranstaltung ----------

export async function viewEvent(id, sectionId) {
  const event = await svc().getEvent(id);
  const section = SECTIONS.find((x) => x.id === sectionId) ?? SECTIONS[0];
  const overview = section.id === 'uebersicht';
  const base = `#/veranstaltungen/${esc(event.id)}`;
  const t = today();
  // „Weihnachtsfeier 2026, Turnhalle, 17. und 18. Dezember“, dahinter, wie nah das ist.
  const near = hasSessions(event) ? nextSessionText(event, t) : [event.date ? relativeDay(event.date, t) : '', event.time ? `${event.time}${event.endTime ? `–${event.endTime}` : ''} Uhr` : ''].filter(Boolean).join(', ');
  const facts = [event.location, longDateText(event) || 'ohne Datum', (lastDate(event) || '9999') >= t ? near.replace(' Uhr', '') : ''].filter(Boolean).join(', ');
  return `
    ${pageHead({
    title: section.label,
    sub: `${esc(event.title)}, ${esc(facts)}`,
    phoneTitle: overview ? event.title : section.label,
    phoneSub: esc(overview ? facts : event.title),
    visit: event.title,
    back: overview ? { href: '#/veranstaltungen', label: 'Alle Veranstaltungen' } : { href: base, label: event.title, always: Boolean(section.hidden) },
    actions: eventActions(event, t),
    actionsClass: overview ? '' : 'd-only',
  })}
    ${overview ? '' : `
    <nav class="subnav event-tabs m-only" aria-label="Abschnitte der Veranstaltung">
      ${visibleSections(event).map((x) => `<a href="${base}/${x.id}" class="${x === section ? 'active' : ''}" ${x === section ? 'aria-current="page"' : ''}>${icon(x.icon)}<span>${x.short ?? x.label}</span></a>`).join('')}
    </nav>`}
    <div id="event-view" data-event="${esc(event.id)}" data-version="${event.version}">
      ${await section.render(event)}
    </div>`;
}

/**
 * Knöpfe oben auf jeder Seite einer Veranstaltung. Grün ist der, den man gerade
 * am ehesten braucht: die Live-Ansicht, nach der Veranstaltung die Rückkontrolle.
 */
function eventActions(event, t = today()) {
  const live = `#/live/${esc(event.id)}`;
  const running = event.live?.status === 'running';
  const cues = Boolean(event.cues?.length);
  const s = summarizeReturnCheck(event);
  const check = !running && event.date && lastDate(event) < t && s.total && !event.returnCheck.completedAt;
  return `
    <a class="btn head-print" href="#/mappe/${esc(event.id)}" title="PDF-Mappe: Termine, Kanäle, Bühne … zum Drucken" aria-label="Mappe drucken">${icon('printer')}<span class="d-only">Mappe drucken</span></a>
    ${ctx.canEdit() ? `<button class="btn head-edit" data-action="edit-event" title="Veranstaltung bearbeiten" aria-label="Bearbeiten">${icon('pencil')}<span class="d-only">Bearbeiten</span></button>` : ''}
    ${cues && ctx.canRegie() ? `<a class="btn" href="${live}/regie">${icon('clapper')} Regie</a>` : ''}
    ${cues ? `<a class="btn ${check ? '' : 'primary'}" href="${live}">${running ? '<span class="live-dot"></span>' : icon('play')} Live-Ansicht</a>` : ''}
    ${check ? `<a class="btn primary" href="#/veranstaltungen/${esc(event.id)}/rueckkontrolle">${icon('check-square')} Rückkontrolle</a>` : ''}`;
}

// --- Abschnitt: Dateien ---

function sectionFiles(event) {
  return `<div class="event-files">${filesBox({ type: 'event', id: event.id }, event.attachments) || '<p class="empty">Noch keine Dateien.</p>'}</div>`;
}

// --- Abschnitt: Übersicht ---

/** „Stand der Vorbereitung“: je Abschnitt eine Zeile mit Haken, Stand und Knopf. */
function preparation(event) {
  const base = `#/veranstaltungen/${esc(event.id)}`;
  const rows = visibleSections(event).filter((x) => x.id !== 'uebersicht').map((x) => ({ ...x, ...sectionState(event, x.id) }));
  // Dateien sind freiwillig: Ohne sie ist die Vorbereitung nicht unfertig.
  const needed = rows.filter((x) => !x.optional || x.done);
  const done = needed.filter((x) => x.done).length;
  return `
    <section class="panel prep">
      <div class="panel-head"><h2>Stand der Vorbereitung</h2><span class="muted">${done} von ${needed.length} fertig</span></div>
      <ul class="rows">${rows.map((x) => {
    const button = !ctx.canEdit() ? `<a class="btn small" href="${base}/${x.id}">Ansehen</a>`
      : x.action ? `<button class="btn small" data-action="${x.action}">${x.button}</button>` : `<a class="btn small" href="${base}/${x.id}">${x.button}</a>`;
    return `
        <li class="${x.done ? 'done' : ''}">
          <span class="tick ${x.done ? 'on' : ''}" title="${x.done ? 'Fertig' : 'Noch offen'}">${x.done ? icon('check') : ''}</span>
          <a class="prep-link" href="${base}/${x.id}">${icon(x.icon)}<strong>${x.label}</strong><span class="prep-text">${esc(x.text)}</span>${icon('chevron', 'm-only')}</a>
          <span class="d-only">${button}</span>
        </li>`;
  }).join('')}</ul>
    </section>`;
}

/** Team auf einen Blick: je Rolle ein Punkt pro Platz und der Knopf zum Eintragen. */
function teamBox(event) {
  const team = shiftSummary(event);
  const user = ctx.user();
  const over = Boolean(event.date) && lastDate(event) < today();
  if (!team.needed) return '';
  const rows = team.roles.map((x) => {
    const inIt = user && x.people.some((p) => p.userId === user.id);
    const names = x.people.map((p) => p.name).join(', ');
    const button = !user || over ? '' : inIt ? `<button class="btn small" data-action="leave-shift" data-shift="${esc(x.id)}">Austragen</button>`
      : x.open ? `<button class="btn small soft" data-action="join-shift" data-shift="${esc(x.id)}">Mitmachen</button>` : '<span class="muted">besetzt</span>';
    return `
      <li>
        <span class="row-main" ${names ? `title="${esc(names)}"` : ''}><strong>${esc(x.role)}</strong>${x.session ? `<span class="sub">${esc(x.session)}</span>` : ''}</span>
        <span class="dots" aria-label="${x.filled} von ${x.needed} besetzt">${x.needed > 8 ? `<span class="muted">${x.filled} von ${x.needed}</span>` : Array.from({ length: x.needed }, (_, i) => `<i class="${i < x.filled ? 'on' : ''}"></i>`).join('')}</span>
        ${button ? `<span class="row-side">${button}</span>` : ''}
      </li>`;
  }).join('');
  return `
    <section class="panel team-box">
      <div class="panel-head"><h2>Team</h2><span class="muted">${team.filled} von ${team.needed}</span>
        ${ctx.canEdit() && !over && ctx.backend.kind === 'server' ? `<button class="icon-btn small" data-action="notify-event" title="Alle erinnern" aria-label="Alle erinnern">${icon('bell')}</button>` : ''}
        ${ctx.canEdit() && !over ? `<button class="icon-btn small" data-action="edit-event" title="Rollen ändern" aria-label="Rollen ändern">${icon('pencil')}</button>` : ''}</div>
      <ul class="rows">${rows}</ul>
    </section>`;
}

async function sectionOverview(event) {
  const used = consumptionText(event);
  const multi = hasSessions(event);
  const history = ctx.canEdit() ? await svc().listHistory({ entityId: event.id, limit: 3 }).catch(() => []) : [];
  const change = (label) => (ctx.canEdit() ? `<button class="more" data-action="edit-event">${label}</button>` : '');
  return `
    <div class="cols overview">
      <div class="stack">
        ${preparation(event)}
        <div class="duo">
          <section class="panel">
            <div class="panel-head"><h2>Angaben</h2>${change('Ändern')}</div>
            <dl class="details">
              <dt>${multi ? 'Zeitraum' : 'Datum'}</dt><dd>${esc(longDateText(event, 0) || 'noch offen')}</dd>
              ${multi ? `<dt>Umfang</dt><dd>${esc(sessionsSummary(event))}</dd>`
    : event.time ? `<dt>Uhrzeit</dt><dd>${esc(event.time)}${event.endTime ? ` bis ${esc(event.endTime)}` : ''} Uhr</dd>` : ''}
              <dt>Ort</dt><dd>${esc(event.location) || '<span class="muted">nicht angegeben</span>'}</dd>
              ${used ? `<dt>Verbraucht</dt><dd>${esc(used)}</dd>` : ''}
              <dt>Notizen</dt><dd class="pre">${esc(event.notes) || '<span class="muted">keine</span>'}</dd>
            </dl>
          </section>
          ${history.length ? `
          <section class="panel">
            <div class="panel-head"><h2>Zuletzt geändert</h2><a class="more" href="#/veranstaltungen/${esc(event.id)}/verlauf">Ganzer Verlauf</a></div>
            ${historyHtml(history, { withEntity: false })}
          </section>` : `<p class="muted small">${changedBy(event)}</p>`}
        </div>
      </div>
      <div class="stack">
        ${multi ? `
        <section class="panel sessions-card">
          <div class="panel-head"><h2>Termine</h2>${change('Termine ändern')}</div>
          ${sessionPlan(event)}
        </section>` : ''}
        ${teamBox(event)}
      </div>
    </div>`;
}

// --- Abschnitt: Geräte (was kommt mit?) ---

async function sectionItems(event) {
  const closed = Boolean(event.returnCheck.completedAt);
  const locked = closed || !ctx.canEdit();
  const inventory = new Map((await svc().listItems()).map((i) => [i.id, i]));
  const { boxes, categories } = groupEntries(event);
  const row = (e) => {
    const current = inventory.get(e.itemId);
    const consumable = e.kind === 'verbrauch';
    const warn = !current ? '<span class="pill">nicht mehr im Inventar</span>'
      : current.condition !== 'ok' ? `<span class="pill pill-${esc(current.condition)}">${esc(CONDITION_LABEL[current.condition])}</span>`
        : consumable && current.quantity < e.quantity ? `<span class="pill pill-beschaedigt">nur ${esc(amountText(current.quantity, current))} da</span>` : '';
    const info = !current ? '' : consumable ? `Bestand: ${esc(amountText(current.quantity, current))}` : e.kind === 'set' ? 'Case selbst' : `${current.quantity}× im Inventar`;
    return `
      <li data-item="${esc(e.itemId)}">
        <div class="row-main">
          <strong>${esc(e.name)}</strong>
          <span class="sub">${[info, e.inventoryNumber ? `Nr. ${esc(e.inventoryNumber)}` : ''].filter(Boolean).join(', ')}</span>
        </div>
        <div class="row-side">
          ${warn}
          ${locked || e.kind === 'set' ? `<span class="qty">${amount(e)}</span>` : `
            <label class="returned">${consumable ? esc(e.unit || 'Stück') : 'Anzahl'} <input type="number" min="0" inputmode="numeric" value="${e.quantity}" data-change="event-item-quantity"></label>
            <button class="seg ghost" data-action="remove-event-item" title="Entfernen" aria-label="Entfernen">${icon('x')}</button>`}
        </div>
      </li>`;
  };
  const boxHtml = ({ set, self, parts }) => `
    <section class="box set-box" data-item="${esc(set.itemId)}">
      <div class="box-head">
        ${icon('case')}<strong>${esc(set.name)}</strong>
        <span class="muted small">${plural(parts.length, 'Teil', 'Teile')}</span>
        ${locked ? '' : '<button class="btn small" data-action="remove-event-set" title="Set mit allen Teilen entfernen">Set entfernen</button>'}
      </div>
      <ul class="rows">${(self ? [set] : []).concat(parts).map(row).join('')}</ul>
    </section>`;
  return `
    <div class="toolbar">
      <p class="muted small">Was kommt mit? Danach hakt ihr diese Liste bei der Rückkontrolle ab.</p>
      ${locked ? '' : `<button class="btn soft" data-action="choose-event-items">${icon('plus')} Geräte auswählen</button>`}
    </div>
    ${!closed && !ctx.canEdit() ? loginHint('Um die Geräteliste zu ändern,') : ''}
    ${closed ? '<p class="muted small">Die Rückkontrolle ist abgeschlossen, die Geräteliste kann nicht mehr geändert werden.</p>' : ''}
    ${event.items.length
      ? `${boxes.length ? boxes.map(boxHtml).join('') : ''}
        ${[...categories].map(([cat, list]) => `<section class="group"><h2>${esc(cat)}</h2><ul class="rows card-rows">${list.map(row).join('')}</ul></section>`).join('')}`
      : '<p class="empty">Noch keine Geräte eingeplant.</p>'}`;
}

async function openEventItemsDialog() {
  const view = $('#event-view');
  const event = await svc().getEvent(view.dataset.event);
  const [all, locations] = await Promise.all([svc().listItems(), svc().listLocations()]);
  const place = placeIndex(all, locations);
  // Noch nichts eingeplant? Dann ist erst mal alles Einsatzbereite vorausgewählt –
  // außer loses Verbrauchsmaterial (das sucht man gezielt aus).
  const selected = new Set(event.items.length ? event.items.map((e) => e.itemId)
    : all.filter((i) => i.condition === 'ok' && (i.kind !== 'verbrauch' || place.setOf(i))).map((i) => i.id));
  const items = all.filter((i) => i.condition !== 'ausgemustert' || selected.has(i.id));
  if (!items.length) return toast('Erst Geräte im Inventar anlegen.', 'error');
  const dlg = $('#event-items-dialog');
  dlg.dataset.event = event.id;
  dlg.dataset.version = event.version;
  const shown = new Set(items.map((i) => i.id));
  const sets = place.sets().filter((s) => shown.has(s.id));
  const loose = items.filter((i) => i.kind !== 'set' && !(place.setOf(i) && shown.has(i.setId)));
  const option = (i, extra = '') => `<label class="check-option"><input type="checkbox" name="itemIds" value="${esc(i.id)}" ${selected.has(i.id) ? 'checked' : ''}${extra}> ${esc(i.name)} <span class="muted">${esc(amountText(i.quantity, i))}${i.condition !== 'ok' ? `, ${esc(CONDITION_LABEL[i.condition])}` : ''}</span></label>`;
  const groups = groupBy(loose, (i) => i.category || 'Ohne Kategorie');
  $('#event-items', dlg).innerHTML = `
    ${sets.length ? `<fieldset class="set-options">
      <legend>Sets und Cases</legend>
      ${sets.map((set) => {
        const parts = place.contents(set.id).filter((c) => shown.has(c.id));
        return `<div class="set-option">
          <label><input type="checkbox" name="itemIds" value="${esc(set.id)}" data-change="toggle-set" ${selected.has(set.id) ? 'checked' : ''}> <strong>${esc(set.name)}</strong> <span class="muted">${plural(parts.length, 'Teil', 'Teile')}</span></label>
          ${parts.map((c) => option(c, ' data-part')).join('')}
        </div>`;
      }).join('')}
    </fieldset>` : ''}
    ${[...groups].map(([cat, list]) => `
    <fieldset>
      <legend><label><input type="checkbox" data-change="toggle-group" ${list.every((i) => selected.has(i.id)) ? 'checked' : ''}> ${esc(cat)}</label></legend>
      ${list.map((i) => option(i)).join('')}
    </fieldset>`).join('')}`;
  dlg.showModal();
}

async function saveEventItems(e) {
  e.preventDefault();
  const dlg = $('#event-items-dialog');
  const itemIds = new FormData(e.target).getAll('itemIds');
  try {
    await svc().setEventItems(dlg.dataset.event, itemIds, Number(dlg.dataset.version));
    dlg.close();
  } catch (err) { dlg.close(); ctx.handleError(err); }
}

// --- Abschnitt: Rückkontrolle (ist alles wieder da?) ---

function sectionReturnCheck(event) {
  const s = summarizeReturnCheck(event);
  if (!s.total) {
    return `<p class="empty">Es sind noch keine Geräte eingeplant. <a href="#/veranstaltungen/${esc(event.id)}/geraete">Geräte auswählen</a></p>`;
  }
  const closed = Boolean(event.returnCheck.completedAt);
  const locked = closed || !ctx.canEdit();
  const pct = Math.round(((s.total - s.offen) / s.total) * 100);
  const entries = event.items.filter((e) => !state.onlyOpen || locked || e.status === 'offen');
  const { boxes, categories } = groupEntries(event, entries);
  const used = consumptionText(event);

  const who = (e, text) => (e.checkedBy && e.status !== 'offen' ? `<span class="sub">${esc(text)}, ${esc(e.checkedBy.name)}, ${esc(fmtDateTime(e.updatedAt))}</span>` : '');
  const noteButton = (e) => `<button class="btn small icon-only" data-action="edit-note" title="${e.note ? 'Notiz ändern' : 'Notiz'}" aria-label="Notiz">${icon('note')}</button>`;
  const noteText = (e) => (e.note ? `<span class="sub">Notiz: <span class="note">${esc(e.note)}</span></span>` : '');

  const consumableHtml = (e) => {
    const back = e.returned;
    const usedHere = back === null ? null : Math.max(0, e.quantity - back);
    return `
    <li class="entry status-${e.status}" data-item="${esc(e.itemId)}">
      <div class="row-main">
        <span><strong>${esc(e.name)}</strong> <span class="muted">${amount(e)} mitgenommen, Verbrauchsmaterial</span></span>
        ${noteText(e)}${who(e, `${back ?? 0} zurück, ${usedHere ?? e.quantity} verbraucht`)}
      </div>
      ${locked ? `<span class="pill ${usedHere ? 'pill-beschaedigt' : 'pill-vorhanden'}">${e.status === 'offen' ? 'Offen' : usedHere ? `${esc(amountText(usedHere, e))} verbraucht` : 'Alles zurück'}</span>` : `
      <div class="entry-actions">
        <label class="returned">zurück <input type="number" min="0" max="${e.quantity}" inputmode="numeric" value="${back ?? ''}" placeholder="–" title="Wie viel ist übrig und kommt zurück? Der Rest gilt als verbraucht." data-change="returned"></label>
        <button class="btn small state ${e.status === 'vorhanden' && back === e.quantity ? 'on' : ''}" data-action="set-status" data-status="vorhanden" title="Alles zurück, nichts verbraucht">${icon('check')} Alles da</button>
        ${noteButton(e)}
      </div>`}
    </li>`;
  };

  const stateButton = (e, status, ico, label) => `<button class="btn small state ${e.status === status ? 'on' : ''}" data-action="set-status" data-status="${status}" aria-pressed="${e.status === status}">${icon(ico)} ${label}</button>`;
  const deviceHtml = (e) => `
    <li class="entry status-${e.status}" data-item="${esc(e.itemId)}">
      <div class="row-main">
        <span><strong>${esc(e.name)}</strong> <span class="muted">${e.kind === 'set' ? 'Case selbst' : `${e.quantity} mitgenommen`}${e.inventoryNumber ? `, Nr. ${esc(e.inventoryNumber)}` : ''}</span></span>
        ${noteText(e)}${who(e, RETURN_STATUS_LABEL[e.status])}
      </div>
      ${locked ? `<span class="pill pill-${e.status}">${RETURN_STATUS_LABEL[e.status]}${e.returned !== null && e.returned !== e.quantity ? ` (${e.returned} von ${e.quantity})` : ''}</span>` : `
      <div class="entry-actions">
        ${e.quantity > 1 ? `<label class="returned">zurück <input type="number" min="0" inputmode="numeric" value="${e.returned ?? ''}" placeholder="–" title="Wie viele sind zurück?" data-change="returned"></label>` : ''}
        ${stateButton(e, 'vorhanden', 'check', 'Da')}${stateButton(e, 'fehlt', 'x', 'Fehlt')}${stateButton(e, 'beschaedigt', 'alert', 'Beschädigt')}
        ${noteButton(e)}
      </div>`}
    </li>`;
  const entryHtml = (e) => (e.kind === 'verbrauch' ? consumableHtml(e) : deviceHtml(e));

  const boxHtml = ({ set, self, parts }) => {
    const all = event.items.filter((e) => e.itemId === set.itemId || (e.setId === set.itemId && e.kind !== 'set'));
    const open = all.filter((e) => e.status === 'offen').length;
    return `
    <section class="box set-box">
      <div class="box-head">
        ${icon('case')}<strong>${esc(set.name)}</strong>
        <span class="muted small">${all.length - open} von ${all.length} geprüft</span>
        ${!locked && open ? `<button class="btn small soft" data-action="check-set" data-set="${esc(set.itemId)}" title="Alle noch offenen Teile als vorhanden markieren">${icon('check')} ${open === all.length ? 'Komplett da' : 'Rest ist da'}</button>` : ''}
      </div>
      <ul class="rows">${(self ? [set] : []).concat(parts).map(entryHtml).join('')}</ul>
    </section>`;
  };

  return `
    <div class="toolbar check-bar">
      <strong>${s.total - s.offen} von ${s.total} geprüft</strong>
      <div class="progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><div style="width:${pct}%"></div></div>
      ${s.fehlt ? `<span class="pill pill-fehlt">${s.fehlt} fehlt</span>` : ''}
      ${s.beschaedigt ? `<span class="pill pill-beschaedigt">${s.beschaedigt} beschädigt</span>` : ''}
      <div class="toolbar-actions">
        ${locked ? '' : `<label class="toggle"><input type="checkbox" data-change="only-open" ${state.onlyOpen ? 'checked' : ''}> Nur offene zeigen</label>
        ${s.offen ? `<button class="btn" data-action="check-rest" title="Alle noch offenen Geräte als vorhanden markieren">${icon('check')} Rest ist da</button>` : ''}`}
        ${!ctx.canEdit() ? '' : closed ? '<button class="btn" data-action="reopen-return-check">Wieder öffnen</button>'
    : `<button class="btn primary" data-action="complete-return-check">${icon('check-square')} Abschließen</button>`}
      </div>
    </div>
    ${closed ? `<p class="muted">Abgeschlossen am ${esc(fmtDateTime(event.returnCheck.completedAt))}${event.returnCheck.completedBy ? ` von ${esc(event.returnCheck.completedBy.name)}` : ''}.</p>` : ''}
    ${!closed && !ctx.canEdit() ? loginHint('Zum Abhaken') : ''}
    ${used ? `<p><strong>Verbraucht:</strong> ${esc(used)}</p>` : ''}
    ${boxes.map(boxHtml).join('')
      + [...categories].map(([cat, list]) => `<section class="group"><h2>${esc(cat)}</h2><ul class="rows card-rows">${list.map(entryHtml).join('')}</ul></section>`).join('')
      || '<p class="empty">Alles abgehakt.</p>'}`;
}

// --- Abschnitt: Verlauf (wer hat was gemacht?) ---

async function sectionHistory(event) {
  if (!ctx.canEdit()) return loginHint('Um den Verlauf zu sehen,');
  return `<section class="panel">${historyHtml(await svc().listHistory({ entityId: event.id, limit: 200 }), { withEntity: false })}</section>`;
}

// ---------- Anlegen / Bearbeiten ----------

async function openEventDialog(id) {
  const event = id ? await svc().getEvent(id) : { date: today() };
  const dlg = $('#event-dialog');
  const form = $('form', dlg);
  form.reset();
  $('h2', dlg).textContent = id ? 'Veranstaltung bearbeiten' : 'Neue Veranstaltung';
  for (const f of ['title', 'date', 'time', 'endTime', 'location', 'notes']) form.elements[f].value = event[f] ?? '';
  const sessions = event.sessions ?? [];
  shiftEditor($('#event-shifts', dlg), event.shifts ?? [], sessions);
  sessionEditor($('#event-sessions', dlg), sessions);
  form.elements.mics.checked = micsEnabled(event);
  // Benachrichtigen gibt es beim Anlegen (mit Server). Danach auf der Seite „Team“.
  const canPush = ctx.backend.kind === 'server' && !id;
  $('#event-notify-row', dlg).hidden = !canPush;
  form.elements.notify.checked = canPush;
  dlg.dataset.id = id ?? '';
  dlg.dataset.version = event.version ?? '';
  // Löschen steht nur hier im Dialog (ganz links), nicht mehr auf der Übersicht.
  $('#event-delete', dlg).hidden = !id;
  dlg.showModal();
  form.elements.title.focus();
}

async function saveEvent(e) {
  e.preventDefault();
  const dlg = $('#event-dialog');
  const form = e.target;
  const { title, date, time, endTime, location: place, notes } = form.elements;
  const sessions = readSessionEditor($('#event-sessions', dlg)).filter((x) => x.date);
  const input = { title: title.value, date: date.value, time: time.value, endTime: endTime.value, location: place.value, notes: notes.value, sessions, shifts: readShiftEditor($('#event-shifts', dlg)), micsEnabled: form.elements.mics.checked };
  try {
    if (dlg.dataset.id) {
      // Fällt eine Rolle weg, in die sich schon jemand eingetragen hat? Lieber nachfragen.
      const before = await svc().getEvent(dlg.dataset.id);
      const kept = new Set(input.shifts.map((x) => x.id).filter(Boolean));
      const lost = (before.shifts ?? []).filter((x) => x.people.length && !kept.has(x.id));
      if (lost.length && !(await confirmDialog(`Bei ${lost.map((x) => `„${x.role}“`).join(', ')} sind schon Leute eingetragen. Rolle trotzdem entfernen?`, 'Entfernen', true))) return;
      await svc().updateEvent(dlg.dataset.id, input, Number(dlg.dataset.version));
      dlg.close();
    } else {
      const created = await svc().createEvent(input);
      dlg.close();
      location.hash = `#/veranstaltungen/${created.id}/${created.shifts.length ? 'team' : 'geraete'}`;
      if (form.elements.notify.checked && !$('#event-notify-row', dlg).hidden) await notifyEvent(created.id, { ask: false });
    }
  } catch (err) {
    if (err.status === 409) dlg.close();
    ctx.handleError(err);
  }
}

// ---------- Abschließen ----------

async function openCompleteDialog() {
  const event = await svc().getEvent($('#event-view').dataset.event);
  const s = summarizeReturnCheck(event);
  const dlg = $('#complete-dialog');
  const form = $('form', dlg);
  form.reset();
  $('#complete-open', dlg).hidden = s.offen === 0;
  $('#complete-open-count', dlg).textContent = s.offen;
  form.elements.markOpenAsMissing.checked = true;
  $('#complete-damaged', dlg).hidden = s.beschaedigt === 0;
  form.elements.markDamagedAsDefect.checked = s.beschaedigt > 0;
  const consumables = event.items.filter((e) => e.kind === 'verbrauch');
  $('#complete-consumption', dlg).hidden = !consumables.length;
  form.elements.bookConsumption.checked = true;
  const used = consumptionText(event);
  const openOnes = consumables.filter((e) => e.status === 'offen').length;
  $('#complete-consumption-list', dlg).textContent = [
    used ? `Verbraucht: ${used}.` : '',
    openOnes ? `Noch nicht abgehaktes Material (${openOnes}) zählt als verbraucht.` : '',
  ].filter(Boolean).join(' ');
  dlg.dataset.event = event.id;
  dlg.showModal();
}

async function submitComplete(e) {
  e.preventDefault();
  const dlg = $('#complete-dialog');
  const form = e.target;
  try {
    await svc().completeReturnCheck(dlg.dataset.event, {
      markOpenAsMissing: form.elements.markOpenAsMissing.checked,
      markDamagedAsDefect: form.elements.markDamagedAsDefect.checked,
      bookConsumption: !$('#complete-consumption', dlg).hidden && form.elements.bookConsumption.checked,
    });
    dlg.close();
    toast('Rückkontrolle abgeschlossen.');
  } catch (err) { ctx.handleError(err); }
}

// ---------- Aktionen ----------

const eventId = () => $('#event-view').dataset.event;
const itemIdOf = (el) => el.closest('[data-item]').dataset.item;
const updateItem = (el, patch) => svc().updateEventItem(eventId(), itemIdOf(el), patch);

registerActions({
  'new-event': () => openEventDialog(),
  'edit-event': () => openEventDialog(eventId()),
  'delete-event': async () => {
    const dlg = $('#event-dialog');
    if (dlg.open) dlg.close();
    if (!(await confirmDialog('Diese Veranstaltung mit allem Drum und Dran löschen? Sie liegt danach 30 Tage im Papierkorb.', 'Löschen', true))) return;
    const id = eventId();
    const { title } = await svc().getEvent(id);
    const res = await svc().deleteEvent(id);
    trashToast(svc(), title, res.trashId ?? id, { onRestore: () => { location.hash = `#/veranstaltungen/${id}`; } });
    location.hash = '#/veranstaltungen';
  },
  'choose-event-items': openEventItemsDialog,
  'remove-event-item': async (el) => {
    const view = $('#event-view');
    const event = await svc().getEvent(view.dataset.event);
    const remove = itemIdOf(el);
    await svc().setEventItems(event.id, event.items.map((e) => e.itemId).filter((id) => id !== remove), event.version);
  },
  'remove-event-set': async (el) => {
    const event = await svc().getEvent(eventId());
    const setId = itemIdOf(el);
    const keep = event.items.filter((e) => e.itemId !== setId && e.setId !== setId).map((e) => e.itemId);
    await svc().setEventItems(event.id, keep, event.version);
  },
  'check-rest': async () => {
    const event = await svc().getEvent(eventId());
    const open = event.items.filter((e) => e.status === 'offen');
    if (!(await confirmDialog(`${plural(open.length, 'noch offenes Gerät', 'noch offene Geräte')} als „da“ abhaken?`, 'Alles da'))) return;
    for (const e of open) await svc().updateEventItem(event.id, e.itemId, { status: 'vorhanden' });
  },
  'check-set': (el) => svc().checkEventSet(eventId(), el.dataset.set),
  'set-status': (el) => updateItem(el, { status: el.classList.contains('on') ? 'offen' : el.dataset.status }),
  'edit-note': async (el) => {
    const existing = $('.note', el.closest('[data-item]'))?.textContent ?? '';
    const note = await textDialog('Notiz zu diesem Gerät', existing, 'z. B. „Kabel fehlt“');
    if (note !== null) await updateItem(el, { note });
  },
  'complete-return-check': openCompleteDialog,
  'reopen-return-check': async () => {
    if (!(await confirmDialog('Rückkontrolle wieder öffnen? Danach kann wieder abgehakt werden.', 'Wieder öffnen'))) return;
    await svc().reopenReturnCheck(eventId());
  },
});

registerChanges({
  'event-item-quantity': (el) => updateItem(el, { quantity: Number(el.value) }),
  returned: (el) => updateItem(el, { returned: el.value === '' ? null : Number(el.value) }),
  'only-open': (el) => { state.onlyOpen = el.checked; ctx.render(); },
  'toggle-group': (el) => { for (const cb of $$('[name=itemIds]', el.closest('fieldset'))) cb.checked = el.checked; },
  'toggle-set': (el) => { for (const cb of $$('[data-part]', el.closest('.set-option'))) cb.checked = el.checked; },
});
