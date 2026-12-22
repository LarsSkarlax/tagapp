// Veranstaltungen › Termine: Liste und die Seite einer Veranstaltung.
//
// Eine Veranstaltung hat mehrere Abschnitte (Reiter), sortiert wie die Arbeit
// abläuft: Übersicht · Vorbereiten (Team, Geräte, Bühne, Kanäle, Ablauf) ·
// Danach (Rückkontrolle). Neue Funktionen – z. B. Packliste – werden einfach
// als weiterer Eintrag in SECTIONS ergänzt: { id, label, group, render(event) }.
// Der Reiter „Team“ (wer ist dabei?) steht in views/team.js, „Bühne“ in
// views/stage.js, „Kanäle“ in views/patch.js, „Ablauf“ (Live-Script) in views/script.js,
// „Mikrofone“ in views/mics.js. Reiter mit `when(event)` erscheinen nur, wenn
// sie bei der Veranstaltung eingeschaltet sind (z. B. die Mikrofon-Belegung).

import {
  CONDITION_LABEL, RETURN_STATUS_LABEL, summarizeReturnCheck, eventConsumption, placeIndex, amountText,
} from '../../shared/inventory.js';
import {
  $, $$, esc, fmtDate, fmtDateTime, today, groupBy, toast, confirmDialog, textDialog, registerActions, registerChanges,
  changedBy, loginHint, historyHtml, amount, plural, icon, areaHead, AREA_TABS, trashToast
} from '../ui.js';
import { sectionScript } from './script.js';
import { sectionTeam, shiftPills, shiftEditor, readShiftEditor, setShiftSessions, notifyEvent } from './team.js';
import { shiftSummary } from '../../shared/shifts.js';
import { sessionEditor, readSessionEditor, sessionPlan } from './sessions.js';
import {
  hasSessions, lastDate, nextSession, isNow, sessionTitle, sessionsSummary, dateRangeText, timeRange,
} from '../../shared/sessions.js';
import { sectionPatch } from './patch.js';
import { patchUsedCount } from '../../shared/patch.js';
import { totalMinutes } from '../../shared/script.js';
import { sectionStage, stageBadge } from './stage.js';
import { stagePlans, stageElementCount } from '../../shared/stage.js';
import { sectionMics, micsTile, micsBadge } from './mics.js';
import { micsEnabled } from '../../shared/mics.js';

let ctx; // { backend, render, handleError, canEdit }
const state = { onlyOpen: false };

// icon: Symbol aus index.html. group: Phase der Arbeit (in der Reiter-Leiste
// durch einen Strich getrennt, auf der Übersicht mit Überschrift).
// summary(event): Kachel auf der Übersicht ({ value, sub, tone: 'ok' | 'warn' | 'live' | '' }).
// hidden: kein eigener Reiter (Verlauf steht unten auf der Übersicht, „Alle“ führt hin).
// when(event): Reiter nur zeigen, wenn das bei der Veranstaltung eingeschaltet ist.
const GROUPS = { vorbereiten: 'Vorbereiten', danach: 'Nach der Veranstaltung' };
const SECTIONS = [
  { id: 'uebersicht', label: 'Übersicht', icon: 'info', render: sectionOverview },
  { id: 'team', label: 'Team', icon: 'users', group: 'vorbereiten', render: sectionTeam, summary: teamSummary },
  { id: 'geraete', label: 'Geräte', icon: 'box', group: 'vorbereiten', render: sectionItems, summary: itemsSummary },
  { id: 'buehne', label: 'Bühne', icon: 'stage', group: 'vorbereiten', render: sectionStage, summary: stageSummary },
  { id: 'kanaele', label: 'Kanäle', icon: 'plug', group: 'vorbereiten', render: sectionPatch, summary: patchSummary },
  { id: 'mikrofone', label: 'Mikrofone', short: 'Mikros', icon: 'mic', group: 'vorbereiten', render: sectionMics, summary: (e) => micsTile(e), when: micsEnabled },
  { id: 'ablauf', label: 'Ablauf', icon: 'list', group: 'vorbereiten', render: sectionScript, summary: scriptSummary },
  { id: 'rueckkontrolle', label: 'Rückkontrolle', short: 'Kontrolle', icon: 'check-square', group: 'danach', render: sectionReturnCheck, summary: returnSummary },
  { id: 'verlauf', label: 'Verlauf', icon: 'clock', hidden: true, render: sectionHistory },
];

/** Reiter einer Veranstaltung (für die Schnellsuche und die Startseite). `when(event)`: nur falls eingeschaltet. */
export const eventSections = () => SECTIONS.map(({ id, label, icon: ico, when }) => ({ id, label, icon: ico ?? 'chevron', when: when ?? (() => true) }));

/** Reiter, die bei dieser Veranstaltung zu sehen sind. */
const visibleSections = (event) => SECTIONS.filter((x) => !x.hidden && (!x.when || x.when(event)));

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
 * Mehrtägig: „Jetzt: Generalprobe“, „Heute: Probe 3 · 16:00 Uhr“,
 * „Show 1 in 5 Tagen“. Liefert '' bei einfachen Veranstaltungen.
 */
export function nextSessionText(e, t = today(), clock = nowClock()) {
  if (!hasSessions(e)) return '';
  const s = nextSession(e, t, clock);
  if (!s) return `bis ${relativeDay(lastDate(e), t)}`;
  const title = sessionTitle(e, s);
  if (isNow(s, t, clock)) return `Jetzt: ${title}`;
  const time = timeRange(s);
  if (s.date === t) return `Heute: ${title}${time ? ` · ${time}` : ''}`;
  if (daysUntil(s.date, t) === 1) return `Morgen: ${title}${time ? ` · ${time}` : ''}`;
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

/** Eine Zeile für eine Veranstaltung (Liste und Startseite). */
export function eventRow(e, t = today()) {
  // Das Datum steht schon auf dem Kalenderblatt; hier nur „in 6 Tagen“ o. Ä.
  // Mehrtägig: der nächste Termin, Zeitraum und was alles dazugehört.
  const multi = hasSessions(e);
  const when = multi ? nextSessionText(e, t) : e.date ? relativeDay(e.date, t) : 'ohne Datum';
  const upcoming = (lastDate(e) || '9999') >= t;
  return `
    <li><a class="card item event-row" href="#/veranstaltungen/${esc(e.id)}">
      ${dateBadge(upcoming ? focusDate(e, t) : e.date, t)}
      <div class="item-main">
        <strong>${esc(e.title)}</strong>
        <span class="muted small">${esc([when, e.location].filter(Boolean).join(' · '))}</span>
        ${multi ? `<span class="muted small event-span">${icon('calendar')} ${esc([dateRangeText(e), sessionsSummary(e)].filter(Boolean).join(' · '))}</span>` : ''}
      </div>
      <div class="item-side">${e.live?.status === 'running' ? '<span class="pill pill-live">Live</span>' : ''}${upcoming ? shiftPills(e, ctx.user()) : ''}${returnCheckBadge(e)}</div>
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
  return `
    ${areaHead('Veranstaltungen', AREA_TABS.veranstaltungen, 'termine', ctx.canEdit() ? '<button class="btn primary" data-action="new-event">+ Veranstaltung</button>' : '')}
    ${ctx.canEdit() ? '' : loginHint('Um Veranstaltungen anzulegen oder Geräte abzuhaken,')}
    ${!events.length ? '<p class="empty">Noch keine Veranstaltungen. Leg eine an, plane die Geräte ein und hake sie danach bei der Rückkontrolle ab.</p>' : ''}
    ${todays.length ? `<h3>Heute</h3><ul class="list">${todays.map((e) => eventRow(e, t)).join('')}</ul>` : ''}
    ${later.length ? `<h3>Anstehend</h3><ul class="list">${later.map((e) => eventRow(e, t)).join('')}</ul>` : ''}
    ${past.length ? `<h3>Vergangen</h3><ul class="list">${past.map((e) => eventRow(e, t)).join('')}</ul>` : ''}`;
}

// ---------- Einzelne Veranstaltung ----------

export async function viewEvent(id, sectionId) {
  const event = await svc().getEvent(id);
  const section = SECTIONS.find((x) => x.id === sectionId) ?? SECTIONS[0];
  const s = summarizeReturnCheck(event);
  const team = shiftSummary(event);
  const tabBadge = {
    team: team.needed ? `<span class="count ${team.complete ? 'done' : 'open'}">${team.filled}/${team.needed}</span>` : '',
    geraete: s.total ? `<span class="count">${s.total}</span>` : '',
    ablauf: event.live?.status === 'running' ? '<span class="count live">Live</span>' : event.cues?.length ? `<span class="count">${event.cues.length}</span>` : '',
    kanaele: patchUsedCount(event) ? `<span class="count">${patchUsedCount(event)}</span>` : '',
    buehne: stageBadge(event),
    mikrofone: micsEnabled(event) ? micsBadge(event) : '',
    rueckkontrolle: event.returnCheck.completedAt ? '<span class="count">✓</span>' : s.total && s.offen < s.total ? `<span class="count">${s.total - s.offen}/${s.total}</span>` : '',
  };
  const t = today();
  const when = hasSessions(event)
    ? [dayOfText(event, t) || nextSessionText(event, t), dateRangeText(event) || fmtDate(event.date), sessionsSummary(event), event.location].filter(Boolean).join(' · ')
    : [event.date ? `${relativeDay(event.date, t)}, ${fmtDate(event.date)}` : 'ohne Datum', event.time ? `${event.time}${event.endTime ? `–${event.endTime}` : ''} Uhr` : '', event.location].filter(Boolean).join(' · ');
  return `
    <p class="crumbs"><a href="#/veranstaltungen">${icon('arrow-left')} Veranstaltungen</a></p>
    <div class="page-head">
      ${dateBadge(focusDate(event, t), t)}
      <div class="page-head-main">
        <h1>${esc(event.title)}</h1>
        <p class="muted small">${esc(when)}</p>
      </div>
      <div class="page-head-actions">
        ${eventCta(event, t, { section: section.id })}
        <a class="icon-only btn" href="#/mappe/${esc(event.id)}" title="PDF-Mappe: Termine, Kanäle, Bühne … zum Drucken" aria-label="PDF-Mappe drucken">${icon('printer')}</a>
        ${ctx.canEdit() ? `<button class="icon-only btn" data-action="edit-event" title="Veranstaltung bearbeiten" aria-label="Veranstaltung bearbeiten">${icon('pencil')}</button>` : ''}
      </div>
    </div>
    <nav class="subnav subnav-sticky ${visibleSections(event).length > 7 ? 'many' : ''}" aria-label="Abschnitte der Veranstaltung">
      ${visibleSections(event).map((x, i, list) => `${i && x.group !== list[i - 1].group ? '<span class="subnav-sep" aria-hidden="true"></span>' : ''}<a href="#/veranstaltungen/${esc(event.id)}/${x.id}" class="${x === section ? 'active' : ''}" ${x === section ? 'aria-current="page"' : ''} ${x.group ? `title="${esc(GROUPS[x.group])}: ${esc(x.label)}"` : ''}>${x.icon ? icon(x.icon) : ''}${x.short ? `<span class="tab-long">${x.label}</span><span class="tab-short">${x.short}</span>` : `<span>${x.label}</span>`}${tabBadge[x.id] ?? ''}</a>`).join('')}
    </nav>
    <div id="event-view" data-event="${esc(event.id)}" data-version="${event.version}">
      ${await section.render(event)}
    </div>`;
}

/**
 * Der eine Knopf, den man gerade am ehesten braucht:
 * läuft live → Live/Regie, heute mit Ablauf → Live-Ansicht, vorbei → Rückkontrolle.
 */
function eventCta(event, t = today(), { section = '' } = {}) {
  const base = `#/veranstaltungen/${esc(event.id)}`;
  const canRegie = ctx.canRegie();
  if (section === 'ablauf') return ''; // dort stehen Live-Ansicht und Regie schon
  if (event.live?.status === 'running') {
    return `<a class="btn live-btn" href="#/live/${esc(event.id)}"><span class="live-dot"></span>Live</a>
      ${canRegie ? `<a class="btn" href="#/live/${esc(event.id)}/regie">${icon('clapper')} Regie</a>` : ''}`;
  }
  if (event.cues?.length && onDay(event, t)) {
    return `<a class="btn primary" href="#/live/${esc(event.id)}">${icon('play')} Live-Ansicht</a>
      ${canRegie ? `<a class="btn" href="#/live/${esc(event.id)}/regie">${icon('clapper')} Regie</a>` : ''}`;
  }
  const s = summarizeReturnCheck(event);
  if (section !== 'rueckkontrolle' && event.date && lastDate(event) < t && s.total && !event.returnCheck.completedAt) {
    return `<a class="btn primary" href="${base}/rueckkontrolle">${icon('check-square')} Rückkontrolle</a>`;
  }
  return '';
}

// --- Abschnitt: Übersicht ---

function teamSummary(event) {
  const t = shiftSummary(event);
  if (!t.needed) return { value: '–', sub: ctx.canEdit() ? 'Rollen festlegen' : 'Keine Rollen' };
  return t.open
    ? { value: `${t.filled}/${t.needed}`, sub: `${plural(t.open, 'Platz', 'Plätze')} frei`, tone: 'warn' }
    : { value: `${t.filled}/${t.needed}`, sub: 'Alle Plätze besetzt', tone: 'ok' };
}

function itemsSummary(event) {
  const s = summarizeReturnCheck(event);
  if (!s.total) return { value: '–', sub: ctx.canEdit() ? 'Geräte einplanen' : 'Nichts eingeplant' };
  // Verbrauchsmaterial zählt nicht als „Teile“ (sonst wären 40 Batterien 40 Teile).
  const pieces = event.items.reduce((sum, e) => sum + (e.kind === 'verbrauch' ? 0 : e.quantity), 0);
  return { value: s.total, sub: `${s.total === 1 ? 'Eintrag' : 'Einträge'} · ${plural(pieces, 'Teil', 'Teile')}` };
}

function scriptSummary(event) {
  if (event.live?.status === 'running') return { value: 'Live', sub: 'Läuft gerade', tone: 'live' };
  const n = event.cues?.length ?? 0;
  if (!n) return { value: '–', sub: 'Noch kein Ablauf' };
  const min = totalMinutes(event.cues);
  return { value: n, sub: `${n === 1 ? 'Baustein' : 'Bausteine'}${min ? ` · ca. ${min} min` : ''}` };
}

function patchSummary(event) {
  const n = patchUsedCount(event);
  return n ? { value: n, sub: n === 1 ? 'Kanal belegt' : 'Kanäle belegt' } : { value: '–', sub: 'Noch nichts belegt' };
}

function stageSummary(event) {
  const plans = stagePlans(event).length;
  if (!plans) return { value: '–', sub: ctx.canEdit() ? 'Plan anlegen' : 'Noch kein Plan' };
  const n = stageElementCount(event);
  return { value: plans, sub: `${plans === 1 ? 'Plan' : 'Pläne'} · ${plural(n, 'Element', 'Elemente')}` };
}

function returnSummary(event) {
  const s = summarizeReturnCheck(event);
  if (!s.total) return { value: '–', sub: 'Keine Geräte' };
  if (event.returnCheck.completedAt) {
    return s.fehlt || s.beschaedigt
      ? { value: '✓', sub: [s.fehlt ? `${s.fehlt} fehlt` : '', s.beschaedigt ? `${s.beschaedigt} beschädigt` : ''].filter(Boolean).join(', '), tone: 'warn' }
      : { value: '✓', sub: 'Alles zurück', tone: 'ok' };
  }
  return { value: `${s.total - s.offen}/${s.total}`, sub: 'geprüft', progress: Math.round(((s.total - s.offen) / s.total) * 100) };
}

/** Kacheln für alle Reiter, nach Phase gruppiert: Stand auf einen Blick, ein Tipp führt hin. */
function overviewTiles(event) {
  // Vorbei: zuerst „Nach der Veranstaltung“ (Rückkontrolle), dann die Vorbereitung.
  const over = Boolean(event.date) && lastDate(event) < today();
  const groups = Object.entries(GROUPS);
  return (over ? groups.reverse() : groups).map(([group, title]) => `
    <h2 class="ov-group">${esc(title)}</h2>
    <div class="ov-grid">${groupTiles(event, group)}</div>`).join('');
}

function groupTiles(event, group) {
  return visibleSections(event).filter((x) => x.group === group).map((x) => {
    const sum = x.summary ? x.summary(event) : { value: '', sub: 'Öffnen' };
    return `
      <a class="card ov-tile ${sum.tone ? `tone-${sum.tone}` : ''}" href="#/veranstaltungen/${esc(event.id)}/${x.id}">
        <span class="ov-head"><span class="ov-ico">${icon(x.icon ?? 'chevron')}</span>${esc(x.label)}</span>
        ${sum.value !== '' ? `<span class="ov-value">${esc(sum.value)}</span>` : ''}
        <span class="ov-sub">${esc(sum.sub)}</span>
        ${sum.progress !== undefined ? `<div class="progress"><div style="width:${sum.progress}%"></div></div>` : ''}
      </a>`;
  }).join('');
}

async function sectionOverview(event) {
  const used = consumptionText(event);
  const multi = hasSessions(event);
  const history = ctx.canEdit() ? await svc().listHistory({ entityId: event.id, limit: 3 }).catch(() => []) : [];
  // Termine zuerst: am Tag selbst will man vor allem wissen, wann was ist.
  // Bearbeiten (auch Löschen) geht über den Stift oben rechts.
  return `
    ${multi ? `
    <div class="section-head"><h2 class="ov-group">Termine <span class="count">${event.sessions.length}</span></h2>
      ${ctx.canEdit() ? `<button class="btn small" data-action="edit-event">${icon('pencil')} Termine ändern</button>` : ''}</div>
    <section class="card pad sessions-card">
      ${sessionPlan(event)}
    </section>` : ''}
    ${overviewTiles(event)}
    <h2 class="ov-group">Angaben</h2>
    <section class="card pad">
      <dl class="details">
        ${multi
          ? `<dt>Zeitraum</dt><dd>${esc(fmtDate(event.date))}${event.endDate !== event.date ? ` – ${esc(fmtDate(event.endDate))}` : ''} · ${esc(sessionsSummary(event))}</dd>`
          : `<dt>Datum</dt><dd>${event.date ? esc(fmtDate(event.date)) : '–'}${event.time ? ` · ${esc(event.time)}${event.endTime ? `–${esc(event.endTime)}` : ''} Uhr` : ''}</dd>`}
        <dt>Ort</dt><dd>${esc(event.location) || '–'}</dd>
        ${used ? `<dt>Verbraucht</dt><dd>${esc(used)}</dd>` : ''}
        <dt>Notizen</dt><dd class="pre">${esc(event.notes) || '–'}</dd>
      </dl>
      <p class="muted small details-foot">${changedBy(event)}</p>
    </section>
    ${history.length ? `
      <div class="section-head"><h2 class="ov-group">Zuletzt geändert</h2><a class="more" href="#/veranstaltungen/${esc(event.id)}/verlauf">Ganzer Verlauf ${icon('chevron')}</a></div>
      ${historyHtml(history, { withEntity: false })}` : ''}`;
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
      <li class="card entry" data-item="${esc(e.itemId)}">
        <div class="item-main">
          <strong>${esc(e.name)}</strong>
          <span class="muted">${info}${e.inventoryNumber ? ` · <span class="mono">${esc(e.inventoryNumber)}</span>` : ''}</span>
        </div>
        <div class="entry-actions">
          ${warn}
          ${locked || e.kind === 'set' ? `<span class="qty">${amount(e)}</span>` : `
            <label class="returned">${consumable ? esc(e.unit || 'Stück') : 'Anzahl'} <input type="number" min="0" inputmode="numeric" value="${e.quantity}" data-change="event-item-quantity"></label>
            <button class="seg ghost" data-action="remove-event-item" title="Entfernen" aria-label="Entfernen">✕</button>`}
        </div>
      </li>`;
  };
  const boxHtml = ({ set, self, parts }) => `
    <section class="box set-box" data-item="${esc(set.itemId)}">
      <div class="box-head">
        <strong>🧳 ${esc(set.name)}</strong>
        <span class="muted small">${plural(parts.length, 'Teil', 'Teile')}</span>
        ${locked ? '' : '<button class="btn small" data-action="remove-event-set" title="Set mit allen Teilen entfernen">Set entfernen</button>'}
      </div>
      <ul class="list">${(self ? [set] : []).concat(parts).map(row).join('')}</ul>
    </section>`;
  return `
    <div class="toolbar">
      <p class="muted small">Welche Geräte nehmt ihr mit? Diese Liste wird nach der Veranstaltung zur Rückkontrolle.</p>
      ${locked ? '' : '<button class="btn primary" data-action="choose-event-items">Geräte auswählen …</button>'}
    </div>
    ${!closed && !ctx.canEdit() ? loginHint('Um die Geräteliste zu ändern,') : ''}
    ${closed ? '<p class="muted small">Die Rückkontrolle ist abgeschlossen, die Geräteliste kann nicht mehr geändert werden.</p>' : ''}
    ${event.items.length
      ? `${boxes.length ? `<h3>Sets / Cases</h3>${boxes.map(boxHtml).join('')}` : ''}
        ${[...categories].map(([cat, list]) => `<h3>${esc(cat)}</h3><ul class="list">${list.map(row).join('')}</ul>`).join('')}`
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
  const option = (i, extra = '') => `<label class="check-option"><input type="checkbox" name="itemIds" value="${esc(i.id)}" ${selected.has(i.id) ? 'checked' : ''}${extra}> ${esc(i.name)} <span class="muted">${esc(amountText(i.quantity, i))}${i.condition !== 'ok' ? ` · ${esc(CONDITION_LABEL[i.condition])}` : ''}</span></label>`;
  const groups = groupBy(loose, (i) => i.category || 'Ohne Kategorie');
  $('#event-items', dlg).innerHTML = `
    ${sets.length ? `<fieldset class="set-options">
      <legend>Sets / Cases</legend>
      ${sets.map((set) => {
        const parts = place.contents(set.id).filter((c) => shown.has(c.id));
        return `<div class="set-option">
          <label><input type="checkbox" name="itemIds" value="${esc(set.id)}" data-change="toggle-set" ${selected.has(set.id) ? 'checked' : ''}> <strong>🧳 ${esc(set.name)}</strong> <span class="muted">${plural(parts.length, 'Teil', 'Teile')}</span></label>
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

  const consumableHtml = (e) => {
    const back = e.returned;
    const usedHere = back === null ? null : Math.max(0, e.quantity - back);
    return `
    <li class="card entry status-${e.status} consumable" data-item="${esc(e.itemId)}">
      <div class="item-main">
        <strong>${esc(e.name)}</strong>
        <span class="muted">${amount(e)} mitgenommen · Verbrauchsmaterial</span>
        ${e.note ? `<span class="note">${esc(e.note)}</span>` : ''}
        ${e.checkedBy && e.status !== 'offen' ? `<span class="checked-by">${esc(`${back ?? 0} zurück, ${usedHere ?? e.quantity} verbraucht`)} · ${esc(e.checkedBy.name)}, ${esc(fmtDateTime(e.updatedAt))}</span>` : ''}
      </div>
      ${locked ? `<span class="pill ${usedHere ? 'pill-beschaedigt' : 'pill-vorhanden'}">${e.status === 'offen' ? 'Offen' : usedHere ? `${esc(amountText(usedHere, e))} verbraucht` : 'Alles zurück'}</span>` : `
      <div class="entry-actions">
        <label class="returned">zurück <input type="number" min="0" max="${e.quantity}" inputmode="numeric" value="${back ?? ''}" placeholder="–" title="Wie viel ist übrig und kommt zurück? Der Rest gilt als verbraucht." data-change="returned"></label>
        <button class="seg ${e.status === 'vorhanden' && back === e.quantity ? 'on' : ''}" data-action="set-status" data-status="vorhanden" title="Alles zurück, nichts verbraucht" aria-label="Alles zurück">✓</button>
        <button class="seg ghost" data-action="edit-note" title="Notiz" aria-label="Notiz">✎</button>
      </div>`}
    </li>`;
  };

  const deviceHtml = (e) => `
    <li class="card entry status-${e.status}" data-item="${esc(e.itemId)}">
      <div class="item-main">
        <strong>${esc(e.name)}</strong>
        <span class="muted">${e.kind === 'set' ? 'Case selbst' : `${e.quantity}× mitgenommen`}${e.inventoryNumber ? ` · <span class="mono">${esc(e.inventoryNumber)}</span>` : ''}</span>
        ${e.note ? `<span class="note">${esc(e.note)}</span>` : ''}
        ${e.checkedBy && e.status !== 'offen' ? `<span class="checked-by">${esc(RETURN_STATUS_LABEL[e.status])} · ${esc(e.checkedBy.name)}, ${esc(fmtDateTime(e.updatedAt))}</span>` : ''}
      </div>
      ${locked ? `<span class="pill pill-${e.status}">${RETURN_STATUS_LABEL[e.status]}${e.returned !== null && e.returned !== e.quantity ? ` (${e.returned}/${e.quantity})` : ''}</span>` : `
      <div class="entry-actions">
        ${e.quantity > 1 ? `<label class="returned">zurück <input type="number" min="0" inputmode="numeric" value="${e.returned ?? ''}" placeholder="–" title="Wie viele sind zurück?" data-change="returned"></label>` : ''}
        <button class="seg ${e.status === 'vorhanden' ? 'on' : ''}" data-action="set-status" data-status="vorhanden" title="Vorhanden" aria-label="Vorhanden">✓</button>
        <button class="seg ${e.status === 'fehlt' ? 'on' : ''}" data-action="set-status" data-status="fehlt" title="Fehlt" aria-label="Fehlt">✗</button>
        <button class="seg ${e.status === 'beschaedigt' ? 'on' : ''}" data-action="set-status" data-status="beschaedigt" title="Beschädigt" aria-label="Beschädigt">!</button>
        <button class="seg ghost" data-action="edit-note" title="Notiz" aria-label="Notiz">✎</button>
      </div>`}
    </li>`;
  const entryHtml = (e) => (e.kind === 'verbrauch' ? consumableHtml(e) : deviceHtml(e));

  const boxHtml = ({ set, self, parts }) => {
    const all = event.items.filter((e) => e.itemId === set.itemId || (e.setId === set.itemId && e.kind !== 'set'));
    const open = all.filter((e) => e.status === 'offen').length;
    return `
    <section class="box set-box">
      <div class="box-head">
        <strong>🧳 ${esc(set.name)}</strong>
        <span class="muted small">${all.length - open} von ${all.length} geprüft</span>
        ${!locked && open ? `<button class="btn small primary" data-action="check-set" data-set="${esc(set.itemId)}" title="Alle noch offenen Teile als vorhanden markieren">✓ ${open === all.length ? 'Komplett da' : 'Rest ist da'}</button>` : ''}
      </div>
      <ul class="list">${(self ? [set] : []).concat(parts).map(entryHtml).join('')}</ul>
    </section>`;
  };

  return `
    <div class="toolbar">
      <p class="muted small">${closed ? `Abgeschlossen am ${esc(fmtDateTime(event.returnCheck.completedAt))}${event.returnCheck.completedBy ? ` von ${esc(event.returnCheck.completedBy.name)}` : ''}.` : 'Nach der Veranstaltung jedes Gerät abhaken.'}</p>
      ${!ctx.canEdit() ? '' : closed ? '<button class="btn" data-action="reopen-return-check">Wieder öffnen</button>'
        : '<button class="btn primary" data-action="complete-return-check">Abschließen</button>'}
    </div>
    ${!closed && !ctx.canEdit() ? loginHint('Zum Abhaken') : ''}
    <div class="progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><div style="width:${pct}%"></div></div>
    <p class="summary">
      <span class="pill pill-vorhanden">${s.vorhanden} vorhanden</span>
      <span class="pill pill-fehlt">${s.fehlt} fehlt</span>
      <span class="pill pill-beschaedigt">${s.beschaedigt} beschädigt</span>
      <span class="pill">${s.offen} offen</span>
    </p>
    ${used ? `<p class="small"><strong>Verbraucht:</strong> ${esc(used)}</p>` : ''}
    ${locked ? '' : `<label class="toggle"><input type="checkbox" data-change="only-open" ${state.onlyOpen ? 'checked' : ''}> Nur offene zeigen</label>`}
    ${(boxes.length ? `<h3>Sets / Cases</h3>${boxes.map(boxHtml).join('')}` : '')
      + [...categories].map(([cat, list]) => `<h3>${esc(cat)}</h3><ul class="list">${list.map(entryHtml).join('')}</ul>`).join('')
      || '<p class="empty">Alles abgehakt. 🎉</p>'}`;
}

// --- Abschnitt: Verlauf (wer hat was gemacht?) ---

async function sectionHistory(event) {
  if (!ctx.canEdit()) return loginHint('Um den Verlauf zu sehen,');
  return `<h2>Verlauf dieser Veranstaltung</h2>` + historyHtml(await svc().listHistory({ entityId: event.id, limit: 200 }), { withEntity: false });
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
  // Benachrichtigen gibt es beim Anlegen (mit Server). Danach im Reiter „Team“.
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
