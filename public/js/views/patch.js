// Veranstaltung › Reiter „Kanäle“: Kanalbelegung von Mischpult, Stagebox & Co.
//
// Pro Gerät zwei Tabellen (Eingänge, Ausgänge). Jede Zeile ist ein Kanal:
// Verwendung, Gerät/Quelle (mit Vorschlägen aus dem Inventar), 48 V und Notiz.
// Gespeichert wird beim Verlassen eines Feldes – nur die geänderte Spalte.
// Mit Enter geht es eine Zeile tiefer (wie in einer Tabelle).
//
// Welche Geräte eine neue Kanalbelegung bekommt, steht in den Einstellungen
// (patchDefaultsCard, wird von views/settings.js eingebunden).

import {
  DIRECTION_LABEL, MAX_CHANNELS, channelRows, channelUsed, deviceSummary, patchDevices, patchItemIds, patchUsedCount,
} from '../../shared/patch.js';
import { $, $$, esc, toast, confirmDialog, registerActions, registerChanges, loginHint, plural, fmtDate, fmtDateTime, icon } from '../ui.js';

let ctx;
const svc = () => ctx.backend.service;
const state = { onlyUsed: false };
/** Text im Feld „Gerät / Quelle“ → Inventar-Eintrag (für die aktuell gezeigte Tabelle). */
let itemByLabel = new Map();

const DIALOG = `
  <dialog id="patch-device-dialog">
    <form id="patch-device-form">
      <h2>Gerät</h2>
      <label>Name *<input name="name" required maxlength="60" placeholder="z. B. Stagebox 2, In-Ear-Rack"></label>
      <div class="row">
        <label>Eingänge<input name="inputs" type="number" min="0" max="${MAX_CHANNELS}" inputmode="numeric" required></label>
        <label>Ausgänge<input name="outputs" type="number" min="0" max="${MAX_CHANNELS}" inputmode="numeric" required></label>
      </div>
      <p class="muted small" id="patch-device-hint"></p>
      <div class="dialog-actions">
        <button type="button" class="btn danger" data-action="delete-patch-device" id="patch-device-delete">Entfernen</button>
        <span class="spacer"></span>
        <button type="button" class="btn" data-close>Abbrechen</button>
        <button type="submit" class="btn primary">Speichern</button>
      </div>
    </form>
  </dialog>`;

export function initPatch(context) {
  ctx = context;
  // Der Dialog gehört nur zu diesem Reiter und wird deshalb hier eingefügt.
  $('#confirm').insertAdjacentHTML('beforebegin', DIALOG);
  $('#patch-device-form').addEventListener('submit', saveDevice);
  // Enter = nächste Zeile, gleiche Spalte (Umschalt+Enter = eine Zeile hoch).
  document.addEventListener('keydown', (e) => {
    const el = e.target;
    if (e.key !== 'Enter' || !el.matches?.('.patch-table input[data-field]') || el.type === 'checkbox') return;
    e.preventDefault();
    const rows = $$('tr[data-n]', el.closest('tbody'));
    const next = rows[rows.indexOf(el.closest('tr')) + (e.shiftKey ? -1 : 1)];
    const target = next && $(`input[data-field="${el.dataset.field}"]`, next);
    if (target) { target.focus(); target.select?.(); } else el.blur();
  });
}

const itemLabel = (i) => (i.inventoryNumber ? `${i.name} (${i.inventoryNumber})` : i.name);

// ---------- Reiter ----------

export async function sectionPatch(event) {
  const devices = patchDevices(event);
  return devices.length ? patchTables(event, devices) : patchEmpty(event);
}

async function patchEmpty(event) {
  if (!ctx.canEdit()) return `<p class="empty">Für diese Veranstaltung gibt es noch keine Kanalbelegung.</p>${loginHint('Um eine anzulegen,')}`;
  const [defaults, events] = await Promise.all([svc().getPatchDefaults(), svc().listEvents()]);
  const others = events.filter((e) => e.id !== event.id && patchDevices(e).length);
  return `
    <section class="card pad patch-start">
      <h2>Kanalbelegung anlegen</h2>
      <p class="muted">Tragt pro Gerät ein, welcher Eingang und Ausgang wofür benutzt wird – z. B. „Eingang 3: Gesang Lead, SM58, Stagebox 3“. Mikrofone und Kabel lassen sich mit dem Inventar verknüpfen.</p>
      ${defaults.length ? `<p>Neu mit: ${defaults.map((d) => `<strong>${esc(d.name)}</strong> <span class="muted">(${d.inputs} Eingänge, ${d.outputs} Ausgänge)</span>`).join(' · ')}</p>
        <button class="btn primary" data-action="create-patch">Kanalbelegung anlegen</button>`
      : '<p class="warn">In den Einstellungen sind keine Standard-Geräte eingetragen.</p><button class="btn" data-action="add-patch-device">+ Gerät hinzufügen</button>'}
      <p class="muted small">Anzahl der Ein- und Ausgänge ändern: <a href="#/vorlagen">Veranstaltungen › Vorlagen</a> (für neue Veranstaltungen) oder hier pro Gerät mit „Bearbeiten“.</p>
      ${others.length ? `
        <hr>
        <h3>Oder von einer anderen Veranstaltung übernehmen</h3>
        <div class="row patch-copy">
          <select id="patch-copy-from" aria-label="Veranstaltung">
            ${others.map((e) => `<option value="${esc(e.id)}">${esc(e.title)}${e.date ? ` – ${esc(fmtDate(e.date))}` : ''} (${plural(patchUsedCount(e), 'Kanal', 'Kanäle')} belegt)</option>`).join('')}
          </select>
          <button class="btn" data-action="copy-patch">Übernehmen</button>
        </div>` : ''}
    </section>`;
}

async function patchTables(event, devices) {
  const edit = ctx.canEdit();
  const items = await svc().listItems();
  const byId = new Map(items.map((i) => [i.id, i]));
  // Vorschläge: zuerst, was bei der Veranstaltung eingeplant ist, dann der Rest.
  const planned = new Set(event.items.map((e) => e.itemId));
  const choices = items.filter((i) => i.kind !== 'verbrauch' && (i.condition !== 'ausgemustert' || planned.has(i.id)))
    .sort((a, b) => (planned.has(b.id) - planned.has(a.id)) || a.name.localeCompare(b.name, 'de', { numeric: true }));
  itemByLabel = new Map(choices.map((i) => [itemLabel(i).toLowerCase(), i]));

  const linked = patchItemIds(event);
  const missing = linked.filter((id) => byId.has(id) && !planned.has(id));
  const closed = Boolean(event.returnCheck.completedAt);
  const used = patchUsedCount(event);

  return `
    <div class="toolbar patch-toolbar">
      <p class="muted small">${plural(used, 'Kanal', 'Kanäle')} belegt. ${edit ? 'Gespeichert wird beim Verlassen eines Feldes, Enter springt eine Zeile tiefer.' : ''}</p>
      <div class="patch-buttons">
        <label class="toggle"><input type="checkbox" data-change="patch-only-used" ${state.onlyUsed ? 'checked' : ''}> Nur belegte</label>
        <button class="btn" data-action="print-patch">Drucken</button>
        ${edit ? '<button class="btn" data-action="add-patch-device">+ Gerät</button>' : ''}
      </div>
    </div>
    ${edit ? '' : loginHint('Zum Eintragen')}
    ${missing.length && edit && !closed ? `
      <p class="patch-missing warn-notice">${plural(missing.length, 'verknüpftes Gerät steht', 'verknüpfte Geräte stehen')} noch nicht auf der Geräteliste: ${missing.map((id) => esc(byId.get(id).name)).join(', ')}.
        <button class="btn small" data-action="patch-add-items">Zur Geräteliste hinzufügen</button></p>` : ''}
    <div class="patch-print-head">
      <strong>Kanalbelegung · ${esc(event.title)}</strong>
      <span>${esc([event.date ? fmtDate(event.date) : '', event.location].filter(Boolean).join(' · '))}</span>
    </div>
    ${edit ? `<datalist id="patch-items">${choices.map((i) => `<option value="${esc(itemLabel(i))}"></option>`).join('')}</datalist>` : ''}
    ${devices.map((d) => deviceHtml(d, { edit, byId })).join('')}`;
}

function deviceHtml(device, { edit, byId }) {
  const sum = deviceSummary(device);
  const parts = [
    device.inputs ? `${sum.usedIn}/${device.inputs} Eingänge` : '',
    device.outputs ? `${sum.usedOut}/${device.outputs} Ausgänge` : '',
  ].filter(Boolean).join(' · ');
  return `
    <section class="card pad patch-device" data-device="${esc(device.id)}" data-version="${device.version}">
      <div class="box-head">
        <h2>${icon('sliders')}${esc(device.name)}</h2>
        <span class="muted small">${parts} belegt</span>
        ${edit ? '<button class="btn small" data-action="edit-patch-device">Bearbeiten</button>' : ''}
      </div>
      ${sum.outside ? `<p class="warn small">${plural(sum.outside, 'Eintrag liegt', 'Einträge liegen')} hinter dem letzten Anschluss (Anzahl wurde verkleinert). Sie bleiben erhalten, bis du sie leerst.</p>` : ''}
      <div class="patch-dirs">
        ${['in', 'out'].filter((dir) => device[dir === 'in' ? 'inputs' : 'outputs'] || device.channels.some((c) => c.dir === dir))
          .map((dir) => tableHtml(device, dir, { edit, byId })).join('')}
      </div>
    </section>`;
}

function tableHtml(device, dir, { edit, byId }) {
  let rows = channelRows(device, dir);
  const total = rows.length;
  if (state.onlyUsed) rows = rows.filter(channelUsed);
  const isIn = dir === 'in';
  const key = (r, f) => `patch:${device.id}:${dir}:${r.n}:${f}`;
  const cell = (r, field, placeholder, max) => (edit
    ? `<input data-field="${field}" data-change="patch-cell" data-focus-key="${esc(key(r, field))}" value="${esc(r[field])}" maxlength="${max}" placeholder="${esc(placeholder)}" aria-label="${esc(`${isIn ? 'Eingang' : 'Ausgang'} ${r.n}: ${placeholder}`)}"${field === 'device' ? ' list="patch-items" autocomplete="off"' : ''}>`
    : `<span>${esc(r[field])}</span>`);
  const itemLink = (r) => {
    if (!r.itemId) return '';
    const item = byId.get(r.itemId);
    return item ? `<a class="patch-link" href="#/inventar/${esc(item.id)}" title="Im Inventar öffnen: ${esc(item.name)}" aria-label="Im Inventar öffnen">↗</a>`
      : '<span class="pill" title="Der verknüpfte Eintrag wurde gelöscht">nicht mehr im Inventar</span>';
  };
  const rowHtml = (r) => `
    <tr data-n="${r.n}" class="${channelUsed(r) ? 'used' : ''} ${r.outside ? 'outside' : ''}" ${r.updatedBy ? `title="${esc(`Zuletzt: ${r.updatedBy.name}, ${fmtDateTime(r.updatedAt)}`)}"` : ''}>
      <th scope="row" class="patch-n">${r.n}</th>
      <td class="patch-label">${cell(r, 'label', isIn ? 'Verwendung, z. B. Gesang Lead' : 'Verwendung, z. B. Monitor links', 80)}</td>
      <td class="patch-device-cell"><div class="patch-device-wrap">${cell(r, 'device', isIn ? 'Mikrofon / Quelle' : 'Ziel / Gerät', 120)}${itemLink(r)}</div></td>
      ${isIn ? `<td class="patch-phantom">${edit
        ? `<label title="Phantomspeisung (48 V)"><input type="checkbox" data-field="phantom" data-change="patch-cell" data-focus-key="${esc(key(r, 'phantom'))}" ${r.phantom ? 'checked' : ''}><span>48V</span></label>`
        : r.phantom ? '<span class="pill">48V</span>' : ''}</td>` : ''}
      <td class="patch-note">${cell(r, 'note', 'Notiz', 300)}</td>
    </tr>`;
  return `
    <div class="patch-dir">
      <h3>${DIRECTION_LABEL[dir]} <span class="muted small">${total}</span></h3>
      ${rows.length ? `
      <table class="patch-table ${isIn ? 'is-in' : 'is-out'} ${edit ? 'editable' : ''}">
        <thead><tr>
          <th scope="col" class="patch-n">Nr.</th><th scope="col">Verwendung</th><th scope="col">${isIn ? 'Gerät / Quelle' : 'Ziel / Gerät'}</th>
          ${isIn ? '<th scope="col" class="patch-phantom">48V</th>' : ''}<th scope="col">Notiz</th>
        </tr></thead>
        <tbody>${rows.map(rowHtml).join('')}</tbody>
      </table>` : '<p class="muted small">Nichts belegt.</p>'}
    </div>`;
}

// ---------- Gerät anlegen / bearbeiten ----------

async function openDeviceDialog(deviceId) {
  const event = await svc().getEvent(eventId());
  const device = deviceId ? patchDevices(event).find((d) => d.id === deviceId) : null;
  const dlg = $('#patch-device-dialog');
  const form = $('form', dlg);
  form.reset();
  $('h2', dlg).textContent = device ? 'Gerät bearbeiten' : 'Gerät hinzufügen';
  form.elements.name.value = device?.name ?? '';
  form.elements.inputs.value = device?.inputs ?? 16;
  form.elements.outputs.value = device?.outputs ?? 8;
  $('#patch-device-hint', dlg).textContent = device
    ? 'Wird die Anzahl verkleinert, bleiben Einträge dahinter erhalten.'
    : 'z. B. eine zweite Stagebox, ein Funk-Rack oder eine Stagebox mit anderer Anzahl Anschlüsse.';
  $('#patch-device-delete', dlg).hidden = !device;
  dlg.dataset.device = device?.id ?? '';
  dlg.dataset.version = device?.version ?? '';
  dlg.showModal();
  form.elements.name.focus();
}

async function saveDevice(e) {
  e.preventDefault();
  const dlg = $('#patch-device-dialog');
  const input = Object.fromEntries(new FormData(e.target));
  input.inputs = Number(input.inputs);
  input.outputs = Number(input.outputs);
  try {
    if (dlg.dataset.device) await svc().updatePatchDevice(eventId(), dlg.dataset.device, input, Number(dlg.dataset.version));
    else await svc().addPatchDevice(eventId(), input);
    dlg.close();
  } catch (err) {
    if (err.status === 409) dlg.close();
    ctx.handleError(err);
  }
}

// ---------- Einstellungen: Standard-Geräte ----------

/** Karte für Veranstaltungen › Vorlagen. */
export async function patchDefaultsCard() {
  const defaults = await svc().getPatchDefaults();
  const isAdmin = ctx.user()?.role === 'admin';
  const row = (d, i) => `
    <div class="row patch-default" data-index="${i}">
      <label>Gerät<input name="name" value="${esc(d.name)}" maxlength="60" required ${isAdmin ? '' : 'disabled'}></label>
      <label class="narrow">Eingänge<input name="inputs" type="number" min="0" max="${MAX_CHANNELS}" inputmode="numeric" value="${d.inputs}" required ${isAdmin ? '' : 'disabled'}></label>
      <label class="narrow">Ausgänge<input name="outputs" type="number" min="0" max="${MAX_CHANNELS}" inputmode="numeric" value="${d.outputs}" required ${isAdmin ? '' : 'disabled'}></label>
      ${isAdmin ? '<button type="button" class="seg ghost" data-action="remove-patch-default" title="Entfernen" aria-label="Entfernen">✕</button>' : ''}
    </div>`;
  return `
    <section class="card pad" id="patch-defaults">
      <h2>Kanalbelegung</h2>
      <p class="muted small">Diese Geräte bekommt jede neue Kanalbelegung einer Veranstaltung (Reiter „Kanäle“). Bei einer einzelnen Veranstaltung lässt sich die Anzahl trotzdem noch ändern oder ein Gerät ergänzen.</p>
      <form id="patch-defaults-form">
        <div id="patch-default-rows">${defaults.map(row).join('')}</div>
        ${isAdmin ? `<div class="dialog-actions">
          <button type="button" class="btn" data-action="add-patch-default">+ Gerät</button>
          <span class="spacer"></span>
          <button type="button" class="btn primary" data-action="save-patch-defaults">Speichern</button>
        </div>` : '<p class="muted small">Ändern dürfen nur Admins.</p>'}
      </form>
    </section>`;
}

function readDefaults() {
  return $$('#patch-default-rows .patch-default').map((r) => ({
    name: $('[name=name]', r).value,
    inputs: Number($('[name=inputs]', r).value),
    outputs: Number($('[name=outputs]', r).value),
  }));
}

// ---------- Aktionen ----------

const eventId = () => $('#event-view').dataset.event;
const deviceOf = (el) => el.closest('[data-device]').dataset.device;

registerActions({
  'create-patch': async () => { await svc().createPatch(eventId()); toast('Kanalbelegung angelegt.'); },
  'copy-patch': async () => {
    const from = $('#patch-copy-from').value;
    await svc().createPatch(eventId(), { fromEventId: from });
    toast('Kanalbelegung übernommen.');
  },
  'add-patch-device': () => openDeviceDialog(null),
  'edit-patch-device': (el) => openDeviceDialog(deviceOf(el)),
  'delete-patch-device': async () => {
    const dlg = $('#patch-device-dialog');
    const name = $('form', dlg).elements.name.value;
    dlg.close();
    if (!(await confirmDialog(`„${name}“ mit allen Einträgen aus der Kanalbelegung entfernen?`, 'Entfernen', true))) return;
    await svc().deletePatchDevice(eventId(), dlg.dataset.device);
  },
  'print-patch': () => window.print(),
  'patch-add-items': async () => {
    const event = await svc().getEvent(eventId());
    const ids = [...new Set([...event.items.map((e) => e.itemId), ...patchItemIds(event)])];
    const known = new Set((await svc().listItems()).map((i) => i.id));
    await svc().setEventItems(event.id, ids.filter((id) => known.has(id)), event.version);
    toast('Zur Geräteliste hinzugefügt.');
  },
  'add-patch-default': () => {
    const rows = $('#patch-default-rows');
    const n = rows.children.length + 1;
    rows.insertAdjacentHTML('beforeend', `
      <div class="row patch-default">
        <label>Gerät<input name="name" maxlength="60" required value="Gerät ${n}"></label>
        <label class="narrow">Eingänge<input name="inputs" type="number" min="0" max="${MAX_CHANNELS}" inputmode="numeric" value="16" required></label>
        <label class="narrow">Ausgänge<input name="outputs" type="number" min="0" max="${MAX_CHANNELS}" inputmode="numeric" value="8" required></label>
        <button type="button" class="seg ghost" data-action="remove-patch-default" title="Entfernen" aria-label="Entfernen">✕</button>
      </div>`);
    $('#patch-default-rows .patch-default:last-child input').select();
  },
  'remove-patch-default': (el) => el.closest('.patch-default').remove(),
  'save-patch-defaults': async () => {
    const form = $('#patch-defaults-form');
    if (!form.reportValidity()) return;
    await svc().setPatchDefaults(readDefaults());
    toast('Standard-Geräte gespeichert.');
  },
});

registerChanges({
  'patch-only-used': (el) => { state.onlyUsed = el.checked; ctx.render(); },
  'patch-cell': async (el) => {
    const row = el.closest('tr[data-n]');
    const dir = el.closest('table').classList.contains('is-in') ? 'in' : 'out';
    const field = el.dataset.field;
    let input;
    if (field === 'phantom') input = { phantom: el.checked };
    else if (field === 'device') {
      const item = itemByLabel.get(el.value.trim().toLowerCase());
      input = { device: el.value, itemId: item?.id ?? null };
    } else input = { [field]: el.value };
    try {
      await svc().setPatchChannel(eventId(), deviceOf(el), dir, Number(row.dataset.n), input);
    } catch (err) {
      ctx.handleError(err);
    }
  },
});
