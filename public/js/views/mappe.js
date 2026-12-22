// PDF-Mappe einer Veranstaltung (#/mappe/<id>): alles Wichtige zum Ausdrucken
// oder als PDF speichern, z. B. für Hausmeister, Lehrkraft oder die Crew.
//
// Inhalt (per Haken wählbar):
//   Termine und Angaben  – Datum/Uhrzeit bzw. alle Termine (Proben, Aufbau, Shows …), Ort, Notizen
//   Team               – Rollen und wer eingetragen ist
//   Geräteliste        – mit Lagerort und Kästchen zum Abhaken beim Packen
//   Kanalbelegung      – belegte Kanäle je Gerät (auf Wunsch auch freie)
//   Bühnenpläne        – Skizze mit Legende, falls vorhanden (views/stage.js: planSheetHtml)
//   Ablauf             – der ganze Ablauf, auf Wunsch mit Textbuch. Standardmäßig AUS.
//
// „Als PDF“ geht über den Druckdialog des Browsers („Als PDF speichern“) –
// so braucht es keine Bibliothek und funktioniert auf Mac, Windows, Android und iPad.

import { placeIndex, amountText } from '../../shared/inventory.js';
import { $, esc, fmtDate, fmtDateTime, groupBy, plural, icon, pageHead, registerActions, registerChanges } from '../ui.js';
import { hasSessions, sessionDays, sessionType, sessionTitle, timeRange, sessionsSummary, dateRangeText } from '../../shared/sessions.js';
import { shiftSummary } from '../../shared/shifts.js';
import { patchDevices, channelRows, channelUsed, deviceModel, patchUsedCount } from '../../shared/patch.js';
import { stagePlans } from '../../shared/stage.js';
import { CUE_TYPE, cueNumbers, plannedTimes, totalMinutes, isSection, cueSeconds, durationText, cueGroups } from '../../shared/script.js';
import { planSheetHtml } from './stage.js';
import { cueTypeIcon } from './script.js';

let ctx;
const svc = () => ctx.backend.service;

/** Was in die Mappe kommt. Der Ablauf ist absichtlich aus – nur per Haken. */
export const DEFAULT_OPTIONS = Object.freeze({
  termine: true, team: true, geraete: true, kanaele: true, kanaeleFrei: false, buehne: true, ablauf: false, textbuch: false,
});

// Gewählte Haken je Veranstaltung, solange die App offen ist (nicht dauerhaft,
// damit der Ablauf beim nächsten Mal wieder aus ist).
const chosen = new Map();
const optionsFor = (id) => chosen.get(id) ?? { ...DEFAULT_OPTIONS };

export function initMappe(context) {
  ctx = context;
  // Dateiname beim Speichern als PDF = Titel des Dokuments.
  let before = null;
  window.addEventListener('beforeprint', () => {
    const doc = $('.mappe-doc');
    if (!doc) return;
    before = document.title;
    document.title = doc.dataset.filename;
  });
  window.addEventListener('afterprint', () => { if (before !== null) { document.title = before; before = null; } });
}

// ---------- Inhalt ----------

/** Welche Teile gibt es überhaupt? (leere Teile lassen sich nicht anhaken) */
export function mappeParts(event) {
  const cues = event.cues ?? [];
  return [
    { id: 'termine', label: hasSessions(event) ? 'Termine und Angaben' : 'Datum und Angaben', available: true, sub: hasSessions(event) ? sessionsSummary(event) : '' },
    { id: 'team', label: 'Team', available: (event.shifts ?? []).length > 0, sub: (event.shifts ?? []).length ? plural(event.shifts.length, 'Rolle', 'Rollen') : 'keine Rollen' },
    { id: 'geraete', label: 'Geräteliste', available: event.items.length > 0, sub: event.items.length ? plural(event.items.length, 'Eintrag', 'Einträge') : 'nichts eingeplant' },
    { id: 'kanaele', label: 'Kanalbelegung', available: patchDevices(event).length > 0, sub: patchDevices(event).length ? plural(patchUsedCount(event), 'Kanal belegt', 'Kanäle belegt') : 'keine Kanalbelegung' },
    { id: 'buehne', label: 'Bühnenskizze', available: stagePlans(event).length > 0, sub: stagePlans(event).length ? plural(stagePlans(event).length, 'Plan', 'Pläne') : 'kein Bühnenplan' },
    { id: 'ablauf', label: 'Ganzer Ablauf', available: cues.length > 0, sub: cues.length ? plural(cues.filter((c) => !isSection(c)).length, 'Baustein', 'Bausteine') : 'kein Ablauf' },
  ];
}

/** „Mappe Weihnachtskonzert 2026-12-18“ – ohne Zeichen, die Dateisysteme nicht mögen. */
export const mappeFilename = (event) => `Mappe ${event.title}${event.date ? ` ${event.date}` : ''}`.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 120);

function whenText(event) {
  if (hasSessions(event)) return [dateRangeText(event), sessionsSummary(event)].filter(Boolean).join(', ');
  return [event.date ? fmtDate(event.date) : 'ohne Datum', event.time ? `${event.time}${event.endTime ? `–${event.endTime}` : ''} Uhr` : ''].filter(Boolean).join(', ');
}

const dayName = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

const shortDayName = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' });

function partTermine(event) {
  const multi = hasSessions(event);
  const sessionRows = multi ? sessionDays(event).map(({ date, sessions }) => sessions.map((s, i) => `
    <tr class="${i === 0 ? 'mp-day-start' : ''}">
      <td class="mp-nowrap">${i === 0 ? `<span class="mp-long">${esc(dayName(date))}</span><span class="mp-short">${esc(shortDayName(date))}</span>` : ''}</td>
      <td class="mp-nowrap">${esc(timeRange(s) || 'ganztags')}</td>
      <td><strong>${esc(sessionTitle(event, s))}</strong>${s.label ? ` <span class="mp-muted">${esc(sessionType(s).label)}</span>` : ''}</td>
    </tr>`).join('')).join('') : '';
  return `
    <section class="mp-part">
      <h2>${multi ? 'Termine' : 'Datum'} und Angaben</h2>
      ${multi ? `
      <table class="mp-table">
        <thead><tr><th>Tag</th><th>Uhrzeit</th><th>Termin</th></tr></thead>
        <tbody>${sessionRows}</tbody>
      </table>` : ''}
      <dl class="mp-details">
        ${multi
          ? `<dt>Zeitraum</dt><dd>${esc(fmtDate(event.date))}${event.endDate && event.endDate !== event.date ? ` – ${esc(fmtDate(event.endDate))}` : ''}</dd>`
          : `<dt>Datum</dt><dd>${event.date ? esc(dayName(event.date)) : '–'}</dd>
             <dt>Uhrzeit</dt><dd>${event.time ? `${esc(event.time)}${event.endTime ? ` – ${esc(event.endTime)}` : ''} Uhr` : '–'}</dd>`}
        <dt>Ort</dt><dd>${esc(event.location) || '–'}</dd>
        ${event.notes ? `<dt>Notizen</dt><dd class="pre">${esc(event.notes)}</dd>` : ''}
      </dl>
    </section>`;
}

function partTeam(event) {
  const { roles } = shiftSummary(event);
  const withSession = roles.some((r) => r.session);
  return `
    <section class="mp-part">
      <h2>Team</h2>
      <table class="mp-table">
        <thead><tr><th>Rolle</th>${withSession ? '<th>Termin</th>' : ''}<th class="mp-num">Plätze</th><th>Eingetragen</th></tr></thead>
        <tbody>${roles.map((r) => `
          <tr>
            <td><strong>${esc(r.role)}</strong></td>
            ${withSession ? `<td>${esc(r.session || 'alle Termine')}</td>` : ''}
            <td class="mp-num">${r.filled}/${r.needed}</td>
            <td>${r.people.map((p) => esc(p.name)).join(', ') || '<span class="mp-muted">–</span>'}${r.open ? ` <span class="mp-open">${r.open} frei</span>` : ''}</td>
          </tr>`).join('')}</tbody>
      </table>
    </section>`;
}

async function partGeraete(event) {
  const [items, locations] = await Promise.all([svc().listItems(), svc().listLocations()]);
  const place = placeIndex(items, locations);
  const sets = event.items.filter((e) => e.kind === 'set');
  const setIds = new Set(sets.map((e) => e.itemId));
  const row = (e, { inSet = false } = {}) => {
    const item = place.get(e.itemId);
    return `
      <tr class="${inSet ? 'mp-in-set' : ''}">
        <td class="mp-box" aria-hidden="true">☐</td>
        <td class="mp-num mp-nowrap">${esc(amountText(e.quantity, e))}</td>
        <td>${e.kind === 'set' ? '' : ''}<strong>${esc(e.name)}</strong>${e.inventoryNumber ? ` <span class="mp-mono">${esc(e.inventoryNumber)}</span>` : ''}</td>
        <td class="mp-muted">${inSet ? '' : esc(item ? place.path(item) : 'nicht mehr im Inventar')}</td>
      </tr>`;
  };
  const head = '<thead><tr><th class="mp-box" title="Eingepackt"></th><th class="mp-num">Anzahl</th><th>Gerät</th><th>Lagerort</th></tr></thead>';
  const setTables = sets.map((set) => {
    const parts = event.items.filter((e) => e.setId === set.itemId && e.kind !== 'set');
    return `${row(set)}${parts.map((p) => row(p, { inSet: true })).join('')}`;
  }).join('');
  const rest = event.items.filter((e) => e.kind !== 'set' && !(e.setId && setIds.has(e.setId)));
  const cats = groupBy(rest, (e) => e.category || 'Ohne Kategorie');
  const pieces = event.items.reduce((sum, e) => sum + (e.kind === 'verbrauch' ? 0 : e.quantity), 0);
  return `
    <section class="mp-part">
      <h2>Geräteliste <span class="mp-muted mp-h-sub">${plural(event.items.length, 'Eintrag', 'Einträge')}, ${plural(pieces, 'Teil', 'Teile')}</span></h2>
      <table class="mp-table mp-items">
        ${head}
        ${sets.length ? `<tbody><tr class="mp-group"><th colspan="4">Sets / Cases</th></tr>${setTables}</tbody>` : ''}
        ${[...cats].map(([cat, list]) => `<tbody><tr class="mp-group"><th colspan="4">${esc(cat)}</th></tr>${list.map((e) => row(e)).join('')}</tbody>`).join('')}
      </table>
    </section>`;
}

function partKanaele(event, { frei = false } = {}) {
  const devices = patchDevices(event);
  const table = (device, dir) => {
    const all = channelRows(device, dir);
    const rows = frei ? all : all.filter(channelUsed);
    if (!rows.length) return '';
    const isIn = dir === 'in';
    return `
      <div class="mp-dir">
        <h4>${isIn ? 'Eingänge' : 'Ausgänge'} <span class="mp-muted">${all.filter(channelUsed).length}/${all.length} belegt</span></h4>
        <table class="mp-table mp-patch">
          <thead><tr><th class="mp-num">${device.model ? 'Anschl.' : 'Nr.'}</th><th>Verwendung</th><th>${isIn ? 'Quelle' : 'Ziel'}</th>${isIn ? '<th>48V</th>' : ''}<th>Notiz</th></tr></thead>
          <tbody>${rows.map((r) => `
            <tr class="${channelUsed(r) ? '' : 'mp-free'}">
              <td class="mp-num mp-nowrap"><strong>${esc(r.port.name)}</strong></td>
              <td>${esc(r.label)}</td>
              <td>${esc(r.device)}</td>
              ${isIn ? `<td>${r.phantom ? '48V' : ''}</td>` : ''}
              <td>${esc(r.note)}</td>
            </tr>`).join('')}</tbody>
        </table>
      </div>`;
  };
  return `
    <section class="mp-part mp-page">
      <h2>Kanalbelegung${frei ? '' : ' <span class="mp-muted mp-h-sub">nur belegte Kanäle</span>'}</h2>
      ${devices.filter((d) => frei || d.channels.some(channelUsed)).map((d) => {
        const model = d.model ? deviceModel(d.model) : null;
        const body = ['in', 'out'].map((dir) => table(d, dir)).join('');
        return `
          <div class="mp-device">
            <h3>${esc(d.name)}${model && model.name !== d.name ? ` <span class="mp-muted mp-h-sub">${esc(model.name)}</span>` : ''}</h3>
            ${body ? `<div class="mp-dirs">${body}</div>` : '<p class="mp-muted">Nichts belegt.</p>'}
          </div>`;
      }).join('')}
    </section>`;
}

async function partBuehne(event) {
  const [venues, items] = await Promise.all([svc().listVenues(), svc().listItems()]);
  return stagePlans(event).map((plan) => `
    <section class="mp-part mp-page mp-stage">
      <h2>Bühne: ${esc(plan.name)}</h2>
      ${planSheetHtml(event, plan, { venues, items })}
    </section>`).join('');
}

function lineHtml(l) {
  if (l.kind === 'dialog') return `<li class="mp-line"><strong>${esc(l.speaker)}:</strong> ${esc(l.text)}</li>`;
  if (l.kind === 'direction') return `<li class="mp-line mp-direction">(${esc(l.text)})</li>`;
  return `<li class="mp-line mp-tech">${esc(l.team)}${l.ref ? ` ${esc(l.ref)}` : ''}: ${esc(l.text)}</li>`;
}

function partAblauf(event, { textbuch = false } = {}) {
  const cues = event.cues ?? [];
  const numbers = cueNumbers(cues);
  const times = plannedTimes(cues);
  const min = totalMinutes(cues);
  const rows = cues.map((c, i) => {
    if (isSection(c)) return `<tr class="mp-group"><th colspan="4">${esc(c.title)}${c.notes ? ` <span class="mp-muted">${esc(c.notes)}</span>` : ''}</th></tr>`;
    const type = CUE_TYPE[c.type];
    const time = times[i];
    const blocks = c.blocks ?? [];
    const lines = textbuch ? c.lines ?? [] : (c.lines ?? []).filter((l) => l.kind === 'tech');
    return `
      <tr class="mp-cue">
        <td class="mp-num"><strong>${numbers.get(c.id)}</strong></td>
        <td class="mp-nowrap">${time.time ? `${time.estimated ? 'ca. ' : ''}${esc(time.time)}` : ''}${cueSeconds(c) ? `<br><span class="mp-muted">${esc(durationText(cueSeconds(c)))}</span>` : ''}</td>
        <td>
          <strong>${type ? `${cueTypeIcon(c.type)} ` : ''}${esc(c.title)}</strong>
          ${c.notes ? `<div class="mp-muted pre">${esc(c.notes)}</div>` : ''}
          ${cueGroups(c).length ? `<div class="mp-muted">Auftritt: ${esc(cueGroups(c).join(', '))}</div>` : ''}
          ${lines.length ? `<ul class="mp-lines">${lines.map(lineHtml).join('')}</ul>` : ''}
        </td>
        <td>${blocks.map((b) => `<div class="mp-block"><strong>${esc(b.team)}</strong>${b.ref ? ` <span class="mp-mono">${esc(b.ref)}</span>` : ''}: ${esc(b.text)}</div>`).join('')}</td>
      </tr>`;
  }).join('');
  return `
    <section class="mp-part mp-page">
      <h2>Ablauf <span class="mp-muted mp-h-sub">${plural(cues.filter((c) => !isSection(c)).length, 'Baustein', 'Bausteine')}${min ? `, ca. ${min} min` : ''}${textbuch ? ', mit Textbuch' : ''}</span></h2>
      <table class="mp-table mp-script">
        <thead><tr><th class="mp-num">Nr.</th><th>Zeit</th><th>Was passiert</th><th>Technik</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </section>`;
}

/** Das Dokument selbst (Bildschirm-Vorschau = Druck). */
export async function mappeHtml(event, options = DEFAULT_OPTIONS) {
  const parts = mappeParts(event);
  const on = (id) => options[id] && parts.find((p) => p.id === id)?.available;
  const body = [
    on('termine') ? partTermine(event) : '',
    on('team') ? partTeam(event) : '',
    on('geraete') ? await partGeraete(event) : '',
    on('kanaele') ? partKanaele(event, { frei: options.kanaeleFrei }) : '',
    on('buehne') ? await partBuehne(event) : '',
    on('ablauf') ? partAblauf(event, { textbuch: options.textbuch }) : '',
  ].join('');
  const contents = parts.filter((p) => on(p.id)).map((p) => p.label);
  return `
    <article class="mappe-doc" data-filename="${esc(mappeFilename(event))}">
      <div class="mp-cover">
        <p class="mp-kicker">Technik AG, AEG Sankt Augustin</p>
        <h1>${esc(event.title)}</h1>
        <p class="mp-when">${esc([whenText(event), event.location].filter(Boolean).join(', '))}</p>
        <p class="mp-muted mp-small">Inhalt: ${esc(contents.join(', ') || 'leer')}. Stand ${esc(fmtDateTime(new Date().toISOString()))}</p>
      </div>
      ${body || '<p class="mp-muted">Nichts ausgewählt.</p>'}
    </article>`;
}

// ---------- Seite ----------

export async function viewMappe(id) {
  const event = await svc().getEvent(id);
  const options = optionsFor(event.id);
  const parts = mappeParts(event);
  const hasLines = (event.cues ?? []).some((c) => c.lines?.some((l) => l.kind !== 'tech'));
  const check = (p) => `
    <label class="mp-opt ${p.available ? '' : 'disabled'}">
      <input type="checkbox" data-change="mappe-option" data-opt="${p.id}" ${options[p.id] && p.available ? 'checked' : ''} ${p.available && p.id !== 'termine' ? '' : 'disabled'}>
      <span><strong>${esc(p.label)}</strong><span class="muted small">${esc(p.sub)}</span></span>
    </label>`;
  const sub = (opt, label, show) => (show ? `
    <label class="mp-opt mp-subopt"><input type="checkbox" data-change="mappe-option" data-opt="${opt}" ${options[opt] ? 'checked' : ''}><span>${label}</span></label>` : '');
  const kanaele = parts.find((p) => p.id === 'kanaele');
  const ablauf = parts.find((p) => p.id === 'ablauf');
  return `
    <div class="mappe-screen">
      ${pageHead({
    title: 'PDF-Mappe', sub: esc(event.title), back: { href: `#/veranstaltungen/${encodeURIComponent(event.id)}`, label: event.title, always: true },
    actions: `<button class="btn primary" data-action="mappe-print">${icon('printer')} Drucken oder als PDF</button>`,
  })}
      <section class="panel filled mappe-options">
        <p class="muted">Was soll in die Mappe? Die Vorschau unten zeigt genau, was gedruckt wird. Als PDF: im Druckfenster „Als PDF speichern“ wählen (iPad und iPhone: Teilen, dann Drucken und wieder Teilen).</p>
        <div class="mp-opts">
          ${parts.filter((p) => p.id !== 'ablauf').map((p) => `${check(p)}${p.id === 'kanaele' ? sub('kanaeleFrei', 'auch freie Kanäle', kanaele.available && options.kanaele) : ''}`).join('')}
        </div>
        <div class="mp-opts mp-opts-extra">
          ${check(ablauf)}
          ${sub('textbuch', 'mit Textbuch (Dialoge und Regieanweisungen)', ablauf.available && options.ablauf && hasLines)}
        </div>
      </section>
      <h2>Vorschau</h2>
    </div>
    ${await mappeHtml(event, options)}`;
}

registerChanges({
  'mappe-option': (el) => {
    const id = location.hash.split('/')[2];
    if (!id) return;
    const eventId = decodeURIComponent(id);
    chosen.set(eventId, { ...optionsFor(eventId), [el.dataset.opt]: el.checked });
    ctx.render();
  },
});

registerActions({
  'mappe-print': () => window.print(),
});
