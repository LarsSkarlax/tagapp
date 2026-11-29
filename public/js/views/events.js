// Bereich „Veranstaltungen“.
//
// Eine Veranstaltung hat mehrere Abschnitte (Reiter). Neue Funktionen – z. B.
// Packliste – werden einfach als weiterer Eintrag in
// SECTIONS ergänzt: { id, label, render(event) }.
// Der Reiter „Team“ (wer ist dabei?) steht in views/team.js, „Bühne“ in views/stage.js.

import {
  CONDITION_LABEL, RETURN_STATUS_LABEL, summarizeReturnCheck, eventConsumption, placeIndex, amountText,
} from '../../shared/inventory.js';
import {
  $, $$, esc, fmtDate, fmtDateTime, today, groupBy, toast, confirmDialog, textDialog, registerActions, registerChanges,
  changedBy, loginHint, historyHtml, amount, plural, icon,
} from '../ui.js';
import { sectionScript } from './script.js';
import { sectionTeam, shiftPills, shiftEditor, readShiftEditor, notifyEvent } from './team.js';
import { shiftSummary } from '../../shared/shifts.js';
import { sectionPatch } from './patch.js';
import { patchUsedCount } from '../../shared/patch.js';
import { sectionStage, stageBadge } from './stage.js';

let ctx; // { backend, render, handleError, canEdit }
const state = { onlyOpen: false };

const SECTIONS = [
  { id: 'uebersicht', label: 'Übersicht', render: sectionOverview },
  { id: 'team', label: 'Team', render: sectionTeam },
  { id: 'geraete', label: 'Geräte', render: sectionItems },
  { id: 'ablauf', label: 'Live-Script', render: sectionScript },
  { id: 'kanaele', label: 'Kanäle', render: sectionPatch },
  { id: 'buehne', label: 'Bühne', render: sectionStage },
  { id: 'rueckkontrolle', label: 'Rückkontrolle', render: sectionReturnCheck },
  { id: 'verlauf', label: 'Verlauf', render: sectionHistory },
];

export function initEvents(context) {
  ctx = context;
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
  const when = e.date ? relativeDay(e.date, t) : 'ohne Datum';
  return `
    <li><a class="card item event-row" href="#/veranstaltungen/${esc(e.id)}">
      ${dateBadge(e.date, t)}
      <div class="item-main">
        <strong>${esc(e.title)}</strong>
        <span class="muted small">${esc([when, e.location].filter(Boolean).join(' · '))}</span>
      </div>
      <div class="item-side">${e.live?.status === 'running' ? '<span class="pill pill-live">Live</span>' : ''}${(e.date || '9999') >= t ? shiftPills(e, ctx.user()) : ''}${returnCheckBadge(e)}</div>
    </a></li>`;
}

/** Anstehend (nächste zuerst, ohne Datum am Ende) und vergangen (letzte zuerst). */
export function splitEvents(events, t = today()) {
  const upcoming = events.filter((e) => (e.date || '9999') >= t).reverse();
  const past = events.filter((e) => (e.date || '9999') < t);
  return { upcoming, past };
}

export async function viewEvents() {
  const events = await svc().listEvents();
  const t = today();
  const { upcoming, past } = splitEvents(events, t);
  return `
    <div class="toolbar">
      <h1>Veranstaltungen</h1>
      <div class="patch-buttons">
        <a class="btn" href="#/orte" title="Aula, Forum, Schulhof … für Bühnenpläne">${icon('pin')}Orte</a>
        ${ctx.canEdit() ? '<button class="btn primary" data-action="new-event">+ Veranstaltung</button>' : ''}
      </div>
    </div>
    ${ctx.canEdit() ? '' : loginHint('Um Veranstaltungen anzulegen oder Geräte abzuhaken,')}
    ${!events.length ? '<p class="empty">Noch keine Veranstaltungen. Leg eine an, plane die Geräte ein und hake sie danach bei der Rückkontrolle ab.</p>' : ''}
    ${upcoming.length ? `<h3>Anstehend</h3><ul class="list">${upcoming.map((e) => eventRow(e, t)).join('')}</ul>` : ''}
    ${past.length ? `<h3>Vergangen</h3><ul class="list">${past.map((e) => eventRow(e, t)).join('')}</ul>` : ''}`;
}

// ---------- Einzelne Veranstaltung ----------

export async function viewEvent(id, sectionId) {
  const event = await svc().getEvent(id);
  const section = SECTIONS.find((s) => s.id === sectionId) ?? SECTIONS[0];
  const s = summarizeReturnCheck(event);
  const team = shiftSummary(event);
  const tabBadge = {
    team: team.needed ? `<span class="count ${team.complete ? 'done' : 'open'}">${team.filled}/${team.needed}</span>` : '',
    geraete: s.total ? `<span class="count">${s.total}</span>` : '',
    ablauf: event.live?.status === 'running' ? '<span class="count live">Live</span>' : event.cues?.length ? `<span class="count">${event.cues.length}</span>` : '',
    kanaele: patchUsedCount(event) ? `<span class="count">${patchUsedCount(event)}</span>` : '',
    buehne: stageBadge(event),
    rueckkontrolle: event.returnCheck.completedAt ? '<span class="count">✓</span>' : s.total && s.offen < s.total ? `<span class="count">${s.total - s.offen}/${s.total}</span>` : '',
  };
  return `
    <p><a href="#/veranstaltungen">← Alle Veranstaltungen</a></p>
    <h1>${esc(event.title)}</h1>
    <p class="muted small">${esc([event.date ? fmtDate(event.date) : 'ohne Datum', event.time ? `${event.time} Uhr` : '', event.location].filter(Boolean).join(' · '))}</p>
    <nav class="subnav" aria-label="Abschnitte der Veranstaltung">
      ${SECTIONS.map((x) => `<a href="#/veranstaltungen/${esc(event.id)}/${x.id}" class="${x === section ? 'active' : ''}">${x.label}${tabBadge[x.id] ?? ''}</a>`).join('')}
    </nav>
    <div id="event-view" data-event="${esc(event.id)}" data-version="${event.version}">
      ${await section.render(event)}
    </div>`;
}

// --- Abschnitt: Übersicht ---

function sectionOverview(event) {
  const s = summarizeReturnCheck(event);
  // Verbrauchsmaterial zählt nicht als „Teile“ (sonst wären 40 Batterien 40 Teile).
  const pieces = event.items.reduce((sum, e) => sum + (e.kind === 'verbrauch' ? 0 : e.quantity), 0);
  const check = !s.total ? 'Noch keine Geräte eingeplant.'
    : event.returnCheck.completedAt ? `Abgeschlossen am ${fmtDate(event.returnCheck.completedAt)}${event.returnCheck.completedBy ? ` von ${event.returnCheck.completedBy.name}` : ''}: ${s.vorhanden} vorhanden, ${s.fehlt} fehlt, ${s.beschaedigt} beschädigt.`
      : `${s.total - s.offen} von ${s.total} Geräten geprüft.`;
  return `
    <section class="card pad">
      <dl class="details">
        <dt>Datum</dt><dd>${event.date ? esc(fmtDate(event.date)) : '–'}${event.time ? ` · ${esc(event.time)} Uhr` : ''}</dd>
        <dt>Ort</dt><dd>${esc(event.location) || '–'}</dd>
        <dt>Team</dt><dd>${teamText(event)}</dd>
        <dt>Geräte</dt><dd>${s.total ? `${s.total} Einträge, ${pieces} Teile <a href="#/veranstaltungen/${esc(event.id)}/geraete">ansehen</a>` : `– <a href="#/veranstaltungen/${esc(event.id)}/geraete">Geräte einplanen</a>`}</dd>
        <dt>Rückkontrolle</dt><dd>${esc(check)}</dd>
        ${consumptionText(event) ? `<dt>Verbraucht</dt><dd>${esc(consumptionText(event))}</dd>` : ''}
        <dt>Notizen</dt><dd class="pre">${esc(event.notes) || '–'}</dd>
      </dl>
      <p class="muted small">${changedBy(event)}</p>
      ${ctx.canEdit() ? `<button class="btn" data-action="edit-event">Bearbeiten</button>
      <button class="btn danger" data-action="delete-event">Löschen</button>` : ''}
    </section>`;
}

function teamText(event) {
  const t = shiftSummary(event);
  const link = (label) => `<a href="#/veranstaltungen/${esc(event.id)}/team">${label}</a>`;
  if (!t.needed) return `– ${ctx.canEdit() ? link('Rollen festlegen') : ''}`;
  return `${t.filled} von ${t.needed} Plätzen besetzt${t.open ? ` (${esc(t.roles.filter((r) => r.open).map((r) => `${r.open}× ${r.role}`).join(', '))} frei)` : ' ✓'} ${link('ansehen')}`;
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
  return historyHtml(await svc().listHistory({ entityId: event.id, limit: 200 }), { withEntity: false });
}

// ---------- Anlegen / Bearbeiten ----------

async function openEventDialog(id) {
  const event = id ? await svc().getEvent(id) : { date: today() };
  const dlg = $('#event-dialog');
  const form = $('form', dlg);
  form.reset();
  $('h2', dlg).textContent = id ? 'Veranstaltung bearbeiten' : 'Neue Veranstaltung';
  for (const f of ['title', 'date', 'time', 'location', 'notes']) form.elements[f].value = event[f] ?? '';
  shiftEditor($('#event-shifts', dlg), event.shifts ?? []);
  // Benachrichtigen gibt es beim Anlegen (mit Server). Danach im Reiter „Team“.
  const canPush = ctx.backend.kind === 'server' && !id;
  $('#event-notify-row', dlg).hidden = !canPush;
  form.elements.notify.checked = canPush;
  dlg.dataset.id = id ?? '';
  dlg.dataset.version = event.version ?? '';
  dlg.showModal();
  form.elements.title.focus();
}

async function saveEvent(e) {
  e.preventDefault();
  const dlg = $('#event-dialog');
  const form = e.target;
  const { title, date, time, location: place, notes } = form.elements;
  const input = { title: title.value, date: date.value, time: time.value, location: place.value, notes: notes.value, shifts: readShiftEditor($('#event-shifts', dlg)) };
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
    if (!(await confirmDialog('Diese Veranstaltung mit Geräteliste und Rückkontrolle löschen?', 'Löschen', true))) return;
    await svc().deleteEvent(eventId());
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
