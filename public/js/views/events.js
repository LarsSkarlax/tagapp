// Bereich „Veranstaltungen“.
//
// Eine Veranstaltung hat mehrere Abschnitte (Reiter). Neue Funktionen – z. B.
// Packliste, Team, Ablaufplan – werden einfach als weiterer Eintrag in
// SECTIONS ergänzt: { id, label, render(event) }.

import { CONDITION_LABEL, RETURN_STATUS_LABEL, summarizeReturnCheck } from '../../shared/inventory.js';
import {
  $, $$, esc, fmtDate, fmtDateTime, today, groupBy, toast, confirmDialog, textDialog, registerActions, registerChanges,
  changedBy, loginHint, historyHtml,
} from '../ui.js';

let ctx; // { backend, render, handleError, canEdit }
const state = { onlyOpen: false };

const SECTIONS = [
  { id: 'uebersicht', label: 'Übersicht', render: sectionOverview },
  { id: 'geraete', label: 'Geräte', render: sectionItems },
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

function returnCheckBadge(event) {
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

export async function viewEvents() {
  const events = await svc().listEvents();
  const t = today();
  const upcoming = events.filter((e) => (e.date || '9999') >= t).reverse();
  const past = events.filter((e) => (e.date || '9999') < t);
  const card = (e) => `
    <li><a class="card check" href="#/veranstaltungen/${esc(e.id)}">
      <div class="item-main">
        <strong>${esc(e.title)}</strong>
        <span class="muted">${esc([e.date ? fmtDate(e.date) : 'ohne Datum', e.location].filter(Boolean).join(' · '))}</span>
      </div>
      <div class="item-side">${returnCheckBadge(e)}</div>
    </a></li>`;
  return `
    <div class="toolbar">
      <h1>Veranstaltungen</h1>
      ${ctx.canEdit() ? '<button class="btn primary" data-action="new-event">+ Veranstaltung</button>' : ''}
    </div>
    ${ctx.canEdit() ? '' : loginHint('Um Veranstaltungen anzulegen oder Geräte abzuhaken,')}
    ${!events.length ? '<p class="empty">Noch keine Veranstaltungen. Leg eine an, plane die Geräte ein und hake sie danach bei der Rückkontrolle ab.</p>' : ''}
    ${upcoming.length ? `<h3>Anstehend</h3><ul class="list">${upcoming.map(card).join('')}</ul>` : ''}
    ${past.length ? `<h3>Vergangen</h3><ul class="list">${past.map(card).join('')}</ul>` : ''}`;
}

// ---------- Einzelne Veranstaltung ----------

export async function viewEvent(id, sectionId) {
  const event = await svc().getEvent(id);
  const section = SECTIONS.find((s) => s.id === sectionId) ?? SECTIONS[0];
  const s = summarizeReturnCheck(event);
  const tabBadge = {
    geraete: s.total ? `<span class="count">${s.total}</span>` : '',
    rueckkontrolle: event.returnCheck.completedAt ? '<span class="count">✓</span>' : s.total && s.offen < s.total ? `<span class="count">${s.total - s.offen}/${s.total}</span>` : '',
  };
  return `
    <p><a href="#/veranstaltungen">← Alle Veranstaltungen</a></p>
    <h1>${esc(event.title)}</h1>
    <p class="muted small">${esc([event.date ? fmtDate(event.date) : 'ohne Datum', event.location].filter(Boolean).join(' · '))}</p>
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
  const pieces = event.items.reduce((sum, e) => sum + e.quantity, 0);
  const check = !s.total ? 'Noch keine Geräte eingeplant.'
    : event.returnCheck.completedAt ? `Abgeschlossen am ${fmtDate(event.returnCheck.completedAt)}${event.returnCheck.completedBy ? ` von ${event.returnCheck.completedBy.name}` : ''}: ${s.vorhanden} vorhanden, ${s.fehlt} fehlt, ${s.beschaedigt} beschädigt.`
      : `${s.total - s.offen} von ${s.total} Geräten geprüft.`;
  return `
    <section class="card pad">
      <dl class="details">
        <dt>Datum</dt><dd>${event.date ? esc(fmtDate(event.date)) : '–'}</dd>
        <dt>Ort</dt><dd>${esc(event.location) || '–'}</dd>
        <dt>Geräte</dt><dd>${s.total ? `${s.total} Einträge, ${pieces} Teile <a href="#/veranstaltungen/${esc(event.id)}/geraete">ansehen</a>` : `– <a href="#/veranstaltungen/${esc(event.id)}/geraete">Geräte einplanen</a>`}</dd>
        <dt>Rückkontrolle</dt><dd>${esc(check)}</dd>
        <dt>Notizen</dt><dd class="pre">${esc(event.notes) || '–'}</dd>
      </dl>
      <p class="muted small">${changedBy(event)}</p>
      ${ctx.canEdit() ? `<button class="btn" data-action="edit-event">Bearbeiten</button>
      <button class="btn danger" data-action="delete-event">Löschen</button>` : ''}
    </section>`;
}

// --- Abschnitt: Geräte (was kommt mit?) ---

async function sectionItems(event) {
  const closed = Boolean(event.returnCheck.completedAt);
  const locked = closed || !ctx.canEdit();
  const inventory = new Map((await svc().listItems()).map((i) => [i.id, i]));
  const groups = groupBy(event.items, (e) => e.category || 'Ohne Kategorie');
  const row = (e) => {
    const current = inventory.get(e.itemId);
    const warn = !current ? '<span class="pill">nicht mehr im Inventar</span>'
      : current.condition !== 'ok' ? `<span class="pill pill-${esc(current.condition)}">${esc(CONDITION_LABEL[current.condition])}</span>` : '';
    return `
      <li class="card entry" data-item="${esc(e.itemId)}">
        <div class="item-main">
          <strong>${esc(e.name)}</strong>
          <span class="muted">${current ? `${current.quantity}× im Inventar` : ''}${e.inventoryNumber ? ` · <span class="mono">${esc(e.inventoryNumber)}</span>` : ''}</span>
        </div>
        <div class="entry-actions">
          ${warn}
          ${locked ? `<span class="qty">${e.quantity}×</span>` : `
            <label class="returned">Anzahl <input type="number" min="0" inputmode="numeric" value="${e.quantity}" data-change="event-item-quantity"></label>
            <button class="seg ghost" data-action="remove-event-item" title="Entfernen" aria-label="Entfernen">✕</button>`}
        </div>
      </li>`;
  };
  return `
    <div class="toolbar">
      <p class="muted small">Welche Geräte nehmt ihr mit? Diese Liste wird nach der Veranstaltung zur Rückkontrolle.</p>
      ${locked ? '' : '<button class="btn primary" data-action="choose-event-items">Geräte auswählen …</button>'}
    </div>
    ${!closed && !ctx.canEdit() ? loginHint('Um die Geräteliste zu ändern,') : ''}
    ${closed ? '<p class="muted small">Die Rückkontrolle ist abgeschlossen, die Geräteliste kann nicht mehr geändert werden.</p>' : ''}
    ${event.items.length
      ? [...groups].map(([cat, list]) => `<h3>${esc(cat)}</h3><ul class="list">${list.map(row).join('')}</ul>`).join('')
      : '<p class="empty">Noch keine Geräte eingeplant.</p>'}`;
}

async function openEventItemsDialog() {
  const view = $('#event-view');
  const event = await svc().getEvent(view.dataset.event);
  const all = await svc().listItems();
  // Noch nichts eingeplant? Dann sind erst mal alle einsatzbereiten Geräte vorausgewählt.
  const selected = new Set(event.items.length ? event.items.map((e) => e.itemId) : all.filter((i) => i.condition === 'ok').map((i) => i.id));
  const items = all.filter((i) => i.condition !== 'ausgemustert' || selected.has(i.id));
  if (!items.length) return toast('Erst Geräte im Inventar anlegen.', 'error');
  const dlg = $('#event-items-dialog');
  dlg.dataset.event = event.id;
  dlg.dataset.version = event.version;
  const groups = groupBy(items, (i) => i.category || 'Ohne Kategorie');
  $('#event-items', dlg).innerHTML = [...groups].map(([cat, list]) => `
    <fieldset>
      <legend><label><input type="checkbox" data-change="toggle-group" ${list.every((i) => selected.has(i.id)) ? 'checked' : ''}> ${esc(cat)}</label></legend>
      ${list.map((i) => `<label class="check-option"><input type="checkbox" name="itemIds" value="${esc(i.id)}" ${selected.has(i.id) ? 'checked' : ''}> ${esc(i.name)} <span class="muted">${i.quantity}×${i.condition !== 'ok' ? ` · ${esc(CONDITION_LABEL[i.condition])}` : ''}</span></label>`).join('')}
    </fieldset>`).join('');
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
  const groups = groupBy(entries, (e) => e.category || 'Ohne Kategorie');

  const entryHtml = (e) => `
    <li class="card entry status-${e.status}" data-item="${esc(e.itemId)}">
      <div class="item-main">
        <strong>${esc(e.name)}</strong>
        <span class="muted">${e.quantity}× mitgenommen${e.inventoryNumber ? ` · <span class="mono">${esc(e.inventoryNumber)}</span>` : ''}</span>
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
    ${locked ? '' : `<label class="toggle"><input type="checkbox" data-change="only-open" ${state.onlyOpen ? 'checked' : ''}> Nur offene zeigen</label>`}
    ${[...groups].map(([cat, list]) => `<h3>${esc(cat)}</h3><ul class="list">${list.map(entryHtml).join('')}</ul>`).join('')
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
  for (const f of ['title', 'date', 'location', 'notes']) form.elements[f].value = event[f] ?? '';
  dlg.dataset.id = id ?? '';
  dlg.dataset.version = event.version ?? '';
  dlg.showModal();
  form.elements.title.focus();
}

async function saveEvent(e) {
  e.preventDefault();
  const dlg = $('#event-dialog');
  const input = Object.fromEntries(new FormData(e.target));
  try {
    if (dlg.dataset.id) {
      await svc().updateEvent(dlg.dataset.id, input, Number(dlg.dataset.version));
      dlg.close();
    } else {
      const created = await svc().createEvent(input);
      dlg.close();
      location.hash = `#/veranstaltungen/${created.id}/geraete`;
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
});
