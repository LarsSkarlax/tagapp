// Termine im Dialog „Veranstaltung“ (mehrtägig: Proben, Aufbau, Shows, Abbau)
// und die Terminliste auf der Übersicht einer Veranstaltung.
//
// Fachlogik: shared/sessions.js. Ohne Termine bleibt alles wie bisher:
// ein Datum, eine Uhrzeit. Sobald man den ersten Termin hinzufügt, ersetzen
// die Termine Datum und Beginn im Formular.

import {
  SESSION_TYPES, sessionType, sessionTitle, sessionDays, timeRange, nextSession, isNow,
} from '../../shared/sessions.js';
import { $, $$, esc, icon, registerActions, today } from '../ui.js';

const newId = () => globalThis.crypto.randomUUID();
const nowClock = () => new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

/** Datum + n Tage (JJJJ-MM-TT). */
export function addDays(iso, n) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('sv-SE');
}

const sessionRow = (s) => `
  <div class="session-row" data-id="${esc(s.id)}">
    <select class="session-type" aria-label="Art des Termins">
      ${SESSION_TYPES.map((t) => `<option value="${t.id}" ${t.id === s.type ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}
    </select>
    <input class="session-date" type="date" value="${esc(s.date ?? '')}" aria-label="Datum" required>
    <span class="session-times">
      <input class="session-time" type="time" value="${esc(s.time ?? '')}" aria-label="Beginn">
      <span class="muted" aria-hidden="true">–</span>
      <input class="session-end" type="time" value="${esc(s.endTime ?? '')}" aria-label="Ende">
    </span>
    <input class="session-label" maxlength="60" value="${esc(s.label ?? '')}" placeholder="Bezeichnung (optional)" aria-label="Bezeichnung">
    <span class="session-buttons">
      <button type="button" class="seg ghost" data-action="copy-session-row" title="Noch ein Termin am selben Tag" aria-label="Noch ein Termin am selben Tag">${icon('copy')}</button>
      <button type="button" class="seg ghost" data-action="remove-session-row" title="Termin entfernen" aria-label="Termin entfernen">${icon('x')}</button>
    </span>
  </div>`;

/** Füllt den Bereich „Termine“ im Dialog. */
export function sessionEditor(box, sessions) {
  $('.session-rows', box).innerHTML = sessions.map(sessionRow).join('');
  $('.session-add', box).innerHTML = SESSION_TYPES.filter((t) => t.id !== 'sonst')
    .map((t) => `<button type="button" class="chip" data-action="add-session-row" data-type="${t.id}">${icon('plus')} ${esc(t.label)}</button>`).join('')
    + '<button type="button" class="chip" data-action="add-session-row" data-type="sonst">Anderer Termin</button>';
  updateForm(box);
}

export function readSessionEditor(box) {
  return $$('.session-row', box).map((row) => ({
    id: row.dataset.id,
    type: $('.session-type', row).value,
    date: $('.session-date', row).value,
    time: $('.session-time', row).value,
    endTime: $('.session-end', row).value,
    label: $('.session-label', row).value.trim(),
  }));
}

/**
 * Mit Terminen verschwinden „Datum“ und „Beginn“ (sie ergeben sich aus dem
 * ersten Termin), und die Rollen lassen sich einem Termin zuordnen.
 */
function updateForm(box) {
  const form = box.closest('form');
  const sessions = readSessionEditor(box);
  const multi = sessions.length > 0;
  for (const el of $$('[data-single-when]', form)) el.hidden = multi;
  form.elements.date.required = false;
  $('[data-sessions-intro]', box).hidden = multi;
  box.classList.toggle('has-sessions', multi);
  box.dispatchEvent(new CustomEvent('sessions-change', { bubbles: true, detail: { sessions } }));
}

registerActions({
  'add-session-row': (el) => {
    const box = el.closest('#event-sessions');
    const form = box.closest('form');
    const rows = readSessionEditor(box);
    const last = rows[rows.length - 1];
    const type = el.dataset.type;
    // Erster Termin: Datum und Beginn aus dem Formular. Danach jeweils der
    // nächste Tag – viermal „+ Probe“ ergibt vier Probentage hintereinander.
    const date = last ? addDays(last.date || today(), 1) : form.elements.date.value || today();
    const sameType = [...rows].reverse().find((r) => r.type === type);
    const time = sameType?.time ?? (last ? '' : form.elements.time.value);
    $('.session-rows', box).insertAdjacentHTML('beforeend', sessionRow({ id: newId(), type, date, time, endTime: sameType?.endTime ?? '' }));
    updateForm(box);
    $$('.session-row', box).at(-1).querySelector('.session-date').focus();
  },
  'copy-session-row': (el) => {
    const row = el.closest('.session-row');
    const box = row.closest('#event-sessions');
    const s = readSessionEditor(box).find((x) => x.id === row.dataset.id);
    row.insertAdjacentHTML('afterend', sessionRow({ ...s, id: newId(), label: '', time: '', endTime: '' }));
    updateForm(box);
    row.nextElementSibling.querySelector('.session-time').focus();
  },
  'remove-session-row': (el) => {
    const box = el.closest('#event-sessions');
    el.closest('.session-row').remove();
    updateForm(box);
  },
});

document.addEventListener('input', (e) => {
  const box = e.target.closest?.('#event-sessions');
  if (box && e.target.closest('.session-row')) updateForm(box);
});

// ---------- Übersicht: Terminplan ----------

const dayName = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });

/** Terminplan nach Tagen, mit „Jetzt“ / „Als Nächstes“ und gespielten Shows. */
export function sessionPlan(event, { t = today(), clock = nowClock() } = {}) {
  const next = nextSession(event, t, clock);
  const day = ({ date, sessions }) => `
    <li class="session-day ${date === t ? 'is-today' : date < t ? 'past' : ''}">
      <span class="session-day-name">${esc(dayName(date))}${date === t ? ', heute' : ''}</span>
      <ul class="session-list">${sessions.map((s) => {
        const type = sessionType(s);
        const now = isNow(s, t, clock);
        const isNext = !now && next?.id === s.id;
        const done = s.date < t || (s.date === t && s.endTime && s.endTime <= clock);
        return `
          <li class="session-item type-${esc(s.type)} ${now ? 'now' : ''} ${done ? 'done' : ''}">
            <span class="session-time-text">${esc((timeRange(s) || 'ganztags').replace('–', ' bis ').replace(' Uhr', ''))}</span>
            <span class="session-main"><strong>${esc(sessionTitle(event, s))}</strong>${s.label ? ` <span class="muted small">${esc(type.label)}</span>` : ''}</span>
            ${now ? '<span class="pill pill-live">Jetzt</span>' : isNext ? '<span class="pill pill-label">Als Nächstes</span>' : ''}
            ${s.type !== 'show' || !s.liveAt ? '' : event.live?.status === 'running' && event.live.sessionId === s.id ? '<span class="pill pill-live">läuft</span>' : '<span class="pill pill-ok" title="Live-Script lief">gespielt</span>'}
          </li>`;
      }).join('')}</ul>
    </li>`;
  return `<ol class="session-plan">${sessionDays(event).map(day).join('')}</ol>`;
}
