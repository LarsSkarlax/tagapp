// Veranstaltung › Reiter „Kanäle“: Kanalbelegung von Mischpult, Stagebox & Co.
//
// Pro Gerät zwei Tabellen (Eingänge, Ausgänge). Jede Zeile ist ein Anschluss:
// Verwendung, Gerät/Quelle (mit Vorschlägen aus dem Inventar), 48 V und Notiz.
// Gespeichert wird beim Verlassen eines Feldes – nur die geänderte Spalte.
// Mit Enter geht es eine Zeile tiefer (wie in einer Tabelle).
//
// Beim Anlegen wählt man aus, welche Geräte dazugehören (Standard-Geräte aus
// den Vorlagen und feste Modelle wie das Allen&Heath SQ5 mit benannten
// Anschlüssen). Übersicht: Geräte-Leiste oben, Filter Ein-/Ausgänge,
// Geräte einklappbar, hoher Kontrast per Knopf (gilt für die ganze App).
//
// Welche Standard-Geräte es gibt, steht unter Veranstaltungen › Vorlagen
// (patchDefaultsCard, wird von views/templates.js eingebunden).

import {
  DIRECTION_LABEL, MAX_CHANNELS, DEVICE_KINDS, DEVICE_MODELS, channelRows, channelUsed, deviceSummary, deviceKind,
  deviceModel, deviceTemplates, modelSummary, patchDevices, patchItemIds, patchUsedCount,
} from '../../shared/patch.js';
import { $, $$, esc, toast, confirmDialog, registerActions, registerChanges, loginHint, plural, fmtDate, fmtDateTime, icon, trashToast } from '../ui.js';
import { isHighContrast } from '../theme.js';

let ctx;
const svc = () => ctx.backend.service;
const COLLAPSED_KEY = 'technik-inventar:patch-collapsed';
const VIEW_KEY = 'technik-inventar:patch-view';
const loadJson = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const saveJson = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* egal */ } };
const view = loadJson(VIEW_KEY, {});
const state = {
  // Am Handy zeigt die Kanalbelegung anfangs nur belegte Kanäle (sonst Dutzende leere Zeilen).
  onlyUsed: view.onlyUsed ?? Boolean(globalThis.matchMedia?.('(max-width: 600px)').matches),
  dir: ['in', 'out'].includes(view.dir) ? view.dir : 'all',
  collapsed: new Set(loadJson(COLLAPSED_KEY, [])),
  /** Auswahl beim Anlegen (key → Anzahl), bleibt beim Neuzeichnen erhalten. */
  picks: new Map(),
};
const saveView = () => saveJson(VIEW_KEY, { onlyUsed: state.onlyUsed, dir: state.dir });
/** Text im Feld „Gerät / Quelle“ → Inventar-Eintrag (für die aktuell gezeigte Tabelle). */
let itemByLabel = new Map();
/** Vorlagen für den Geräte-Dialog (key → Felder). */
let dialogTemplates = new Map();

const kindIcon = (device) => DEVICE_KINDS[deviceKind(device)].icon;
const countText = (d) => [d.inputs ? `${d.inputs} Ein` : '', d.outputs ? `${d.outputs} Aus` : ''].filter(Boolean).join(', ');

const DIALOG = `
  <dialog id="patch-device-dialog">
    <form id="patch-device-form">
      <h2>Gerät</h2>
      <label id="patch-template-row">Vorlage
        <select name="template" data-change="patch-template"></select>
      </label>
      <label>Name *<input name="name" required maxlength="60" placeholder="z. B. Stagebox 2, In-Ear-Rack"></label>
      <label>Gerätetyp
        <select name="kind">${Object.entries(DEVICE_KINDS).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('')}</select>
      </label>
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

/** Kachel zum Auswählen eines Geräts beim Anlegen. */
function templateTile(t) {
  const model = t.model ? deviceModel(t.model) : null;
  const count = state.picks.get(t.key);
  return `
    <label class="patch-pick" data-key="${esc(t.key)}">
      <input type="checkbox" name="pick" value="${esc(t.key)}" data-change="patch-pick" ${count ? 'checked' : ''}>
      <span class="patch-pick-ico">${icon(DEVICE_KINDS[t.kind]?.icon ?? 'box')}</span>
      <span class="patch-pick-text">
        <strong>${esc(t.name)}</strong>
        <span class="muted small">${esc([DEVICE_KINDS[t.kind]?.label !== t.name ? DEVICE_KINDS[t.kind]?.label : '', model ? 'Vorlage mit benannten Anschlüssen' : ''].filter(Boolean).join(', '))}</span>
        <span class="small">${model ? `<b>Ein:</b> ${esc(modelSummary(model, 'in'))}<br><b>Aus:</b> ${esc(modelSummary(model, 'out'))}` : esc(`${t.inputs} Eingänge, ${t.outputs} Ausgänge`)}</span>
      </span>
      <span class="patch-pick-count" title="Wie viele davon?">
        <span class="small muted">Anzahl</span>
        <input type="number" name="count" min="1" max="4" value="${count ?? 1}" inputmode="numeric" data-change="patch-pick" aria-label="Anzahl ${esc(t.name)}">
      </span>
    </label>`;
}

async function patchEmpty(event) {
  if (!ctx.canEdit()) return `<p class="empty">Für diese Veranstaltung gibt es noch keine Kanalbelegung.</p>${loginHint('Um eine anzulegen,')}`;
  const [defaults, events] = await Promise.all([svc().getPatchDefaults(), svc().listEvents()]);
  const others = events.filter((e) => e.id !== event.id && patchDevices(e).length);
  const templates = deviceTemplates(defaults);
  return `
    <section class="panel start-box">
      <h2>Kanalbelegung anlegen</h2>
      <p class="muted">Tragt pro Gerät ein, welcher Eingang und Ausgang wofür benutzt wird, z. B. „Eingang 3: Gesang Lead, SM58, Stagebox 3“. Mikrofone und Kabel lassen sich mit dem Inventar verknüpfen.</p>
      <h3>1. Welche Geräte gehören dazu?</h3>
      <form id="patch-pick-form" class="patch-picks">
        ${templates.map(templateTile).join('')}
      </form>
      <div class="patch-pick-actions">
        <button class="btn primary" data-action="create-patch">Kanalbelegung anlegen</button>
        <button class="btn" data-action="add-patch-device">Eigenes Gerät …</button>
        <span class="muted small" id="patch-pick-status">${pickStatus()}</span>
      </div>
      <p class="muted small">Weitere Geräte lassen sich später mit „Gerät“ ergänzen. Standard-Geräte ändern: <a href="#/vorlagen">Veranstaltungen › Vorlagen</a>.</p>
      ${others.length ? `
        <hr>
        <h3>Oder von einer anderen Veranstaltung übernehmen</h3>
        <div class="row patch-copy">
          <select id="patch-copy-from" aria-label="Veranstaltung">
            ${others.map((e) => `<option value="${esc(e.id)}">${esc(e.title)}${e.date ? `, ${esc(fmtDate(e.date))}` : ''} (${plural(patchUsedCount(e), 'Kanal', 'Kanäle')} belegt)</option>`).join('')}
          </select>
          <button class="btn" data-action="copy-patch">Übernehmen</button>
        </div>` : ''}
    </section>`;
}

/** Ausgewählte Kacheln → Geräteliste für createPatch. */
async function pickedDevices() {
  const templates = new Map(deviceTemplates(await svc().getPatchDefaults()).map((t) => [t.key, t]));
  const out = [];
  for (const tile of $$('#patch-pick-form .patch-pick')) {
    if (!$('input[name=pick]', tile).checked) continue;
    const t = templates.get(tile.dataset.key);
    if (!t) continue;
    const count = Math.min(4, Math.max(1, Number($('input[name=count]', tile).value) || 1));
    for (let i = 1; i <= count; i += 1) {
      const { key, ...fields } = t;
      out.push({ ...fields, name: count > 1 ? `${t.name} ${i}` : t.name });
    }
  }
  return out;
}

function usageMeter(used, total, label) {
  if (!total) return '';
  const pct = Math.round((used / total) * 100);
  return `<span class="patch-meter" title="${esc(`${label}: ${used} von ${total} belegt`)}">
    <span class="patch-meter-label">${label}</span>
    <span class="patch-meter-bar"><span style="width:${pct}%"></span></span>
    <span class="patch-meter-num"><b>${used}</b>/${total}</span>
  </span>`;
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
  const hc = isHighContrast();
  const seg = (value, label) => `<button type="button" class="${state.dir === value ? 'on' : ''}" data-action="patch-dir" data-dir="${value}" aria-pressed="${state.dir === value}">${label}</button>`;

  return `
    <div class="tools-row">
      <div class="switch" role="group" aria-label="Anzeigen">${seg('all', 'Alle')}${seg('in', 'Eingänge')}${seg('out', 'Ausgänge')}</div>
      <label class="toggle"><input type="checkbox" data-change="patch-only-used" ${state.onlyUsed ? 'checked' : ''}> Nur belegte</label>
      <span class="spacer"></span>
      <button class="btn ${hc ? 'on' : ''}" data-action="toggle-contrast" aria-pressed="${hc}" title="Hoher Kontrast (hell und dunkel), gilt für die ganze App auf diesem Gerät">${icon('sun')}<span>Kontrast${hc ? ': hoch' : ''}</span></button>
      <button class="btn" data-action="print-patch">${icon('printer')} Drucken</button>
      ${edit ? `<button class="btn soft" data-action="add-patch-device">${icon('plus')} Gerät</button>` : ''}
    </div>
    <p class="muted small patch-hint">${plural(used, 'Kanal', 'Kanäle')} belegt. ${edit ? 'Gespeichert wird beim Verlassen eines Feldes, Enter springt eine Zeile tiefer.' : ''}</p>
    ${edit ? '' : loginHint('Zum Eintragen')}
    ${missing.length && edit && !closed ? `
      <p class="patch-missing warn-notice">${plural(missing.length, 'verknüpftes Gerät steht', 'verknüpfte Geräte stehen')} noch nicht auf der Geräteliste: ${missing.map((id) => esc(byId.get(id).name)).join(', ')}.
        <button class="btn small" data-action="patch-add-items">Zur Geräteliste hinzufügen</button></p>` : ''}
    ${devices.length > 1 ? `
      <nav class="patch-nav" aria-label="Geräte">
        ${devices.map((d) => {
          const sum = deviceSummary(d);
          return `<button type="button" class="patch-nav-item" data-action="patch-jump" data-target="${esc(d.id)}">
            ${icon(kindIcon(d))}<span><strong>${esc(d.name)}</strong>
            <span class="small muted">${[d.inputs ? `${sum.usedIn}/${d.inputs} Ein` : '', d.outputs ? `${sum.usedOut}/${d.outputs} Aus` : ''].filter(Boolean).join(', ')}</span></span>
          </button>`;
        }).join('')}
      </nav>` : ''}
    <div class="patch-print-head">
      <strong>Kanalbelegung, ${esc(event.title)}</strong>
      <span>${esc([event.date ? fmtDate(event.date) : '', event.location].filter(Boolean).join(', '))}</span>
    </div>
    ${edit ? `<datalist id="patch-items">${choices.map((i) => `<option value="${esc(itemLabel(i))}"></option>`).join('')}</datalist>` : ''}
    ${devices.map((d) => deviceHtml(d, { edit, byId })).join('')}`;
}

function deviceHtml(device, { edit, byId }) {
  const sum = deviceSummary(device);
  const model = device.model ? deviceModel(device.model) : null;
  const collapsed = state.collapsed.has(device.id);
  const dirs = ['in', 'out']
    .filter((dir) => state.dir === 'all' || state.dir === dir)
    .filter((dir) => device[dir === 'in' ? 'inputs' : 'outputs'] || device.channels.some((c) => c.dir === dir));
  return `
    <section class="panel patch-device ${collapsed ? 'collapsed' : ''}" id="patch-dev-${esc(device.id)}" data-device="${esc(device.id)}" data-version="${device.version}">
      <div class="patch-device-head">
        <button type="button" class="patch-collapse" data-action="patch-collapse" aria-expanded="${!collapsed}" title="${collapsed ? 'Aufklappen' : 'Einklappen'}" aria-label="${collapsed ? 'Aufklappen' : 'Einklappen'}">${icon('chevron')}</button>
        <h2>${icon(kindIcon(device))}<span>${esc(device.name)}</span></h2>
        ${model && model.name !== device.name ? `<span class="pill">${esc(model.name)}</span>` : ''}
        <span class="patch-meters">${usageMeter(sum.usedIn, device.inputs, 'Ein')}${usageMeter(sum.usedOut, device.outputs, 'Aus')}</span>
        ${edit ? `<button class="btn small" data-action="edit-patch-device">${icon('pencil')} Bearbeiten</button>` : ''}
      </div>
      ${collapsed ? '' : `
      ${sum.outside ? `<p class="warn small">${plural(sum.outside, 'Eintrag liegt', 'Einträge liegen')} hinter dem letzten Anschluss (Anzahl wurde verkleinert). Sie bleiben erhalten, bis du sie leerst.</p>` : ''}
      <div class="patch-dirs ${dirs.length === 1 ? 'single' : ''}">
        ${dirs.map((dir) => tableHtml(device, dir, { edit, byId })).join('') || '<p class="muted small">Keine Anschlüsse in dieser Richtung.</p>'}
      </div>`}
    </section>`;
}

function tableHtml(device, dir, { edit, byId }) {
  let rows = channelRows(device, dir);
  const total = rows.length;
  const usedCount = rows.filter(channelUsed).length;
  if (state.onlyUsed) rows = rows.filter(channelUsed);
  const isIn = dir === 'in';
  const named = Boolean(device.model);
  const key = (r, f) => `patch:${device.id}:${dir}:${r.n}:${f}`;
  const cell = (r, field, placeholder, max) => (edit
    ? `<input data-field="${field}" data-change="patch-cell" data-focus-key="${esc(key(r, field))}" value="${esc(r[field])}" maxlength="${max}" placeholder="${esc(placeholder)}" aria-label="${esc(`${isIn ? 'Eingang' : 'Ausgang'} ${r.port.name}: ${placeholder}`)}"${field === 'device' ? ' list="patch-items" autocomplete="off"' : ''}>`
    : `<span>${esc(r[field])}</span>`);
  const itemLink = (r) => {
    if (!r.itemId) return '';
    const item = byId.get(r.itemId);
    return item ? `<a class="patch-link" href="#/inventar/${esc(item.id)}" title="Im Inventar öffnen: ${esc(item.name)}" aria-label="Im Inventar öffnen">${icon('chevron')}</a>`
      : '<span class="pill" title="Der verknüpfte Eintrag wurde gelöscht">nicht mehr im Inventar</span>';
  };
  const phantomCell = (r) => {
    if (!r.port.phantom && !r.phantom) return '<td class="patch-phantom"></td>';
    return `<td class="patch-phantom">${edit
      ? `<label title="Phantomspeisung (48 V)"><input type="checkbox" data-field="phantom" data-change="patch-cell" data-focus-key="${esc(key(r, 'phantom'))}" ${r.phantom ? 'checked' : ''}><span>48V</span></label>`
      : r.phantom ? '<span class="pill pill-48">48V</span>' : ''}</td>`;
  };
  const cols = isIn ? 5 : 4;
  let lastConn = null;
  const rowHtml = (r) => {
    // Bei Modellen mit benannten Anschlüssen: Überschrift je Anschluss-Art (XLR, Klinke …).
    let group = '';
    if (named && r.port.conn !== lastConn) {
      group = `<tr class="patch-group"><th colspan="${cols}" scope="rowgroup">${esc(r.port.conn || 'Weitere')}</th></tr>`;
      lastConn = r.port.conn;
    }
    // Ohne Modell: alle 8 Kanäle ein kräftigerer Strich (wie die Blöcke auf Pult und Stagebox).
    const block = !named && r.n > 1 && (r.n - 1) % 8 === 0 && !state.onlyUsed ? 'block-start' : '';
    return `${group}
    <tr data-n="${r.n}" class="${channelUsed(r) ? 'used' : ''} ${r.outside ? 'outside' : ''} ${block}" ${r.updatedBy ? `title="${esc(`Zuletzt: ${r.updatedBy.name}, ${fmtDateTime(r.updatedAt)}`)}"` : ''}>
      <th scope="row" class="patch-n ${r.port.name.length > 3 ? 'long' : ''}"><span>${esc(r.port.name)}</span></th>
      <td class="patch-label">${cell(r, 'label', isIn ? 'Verwendung, z. B. Gesang Lead' : 'Verwendung, z. B. Monitor links', 80)}</td>
      <td class="patch-device-cell"><div class="patch-device-wrap">${cell(r, 'device', isIn ? 'Mikrofon / Quelle' : 'Ziel / Gerät', 120)}${itemLink(r)}</div></td>
      ${isIn ? phantomCell(r) : ''}
      <td class="patch-note">${cell(r, 'note', 'Notiz', 300)}</td>
    </tr>`;
  };
  return `
    <div class="patch-dir patch-dir-${dir}">
      <h3><span class="patch-dir-tag">${icon(isIn ? 'arrow-down' : 'arrow-up')}</span>${DIRECTION_LABEL[dir]} <span class="muted small">${usedCount}/${total} belegt</span></h3>
      ${rows.length ? `
      <table class="patch-table ${isIn ? 'is-in' : 'is-out'} ${edit ? 'editable' : ''} ${named ? 'named' : ''}">
        <thead><tr>
          <th scope="col" class="patch-n">${named ? 'Anschluss' : 'Nr.'}</th><th scope="col">Verwendung</th><th scope="col">${isIn ? 'Gerät / Quelle' : 'Ziel / Gerät'}</th>
          ${isIn ? '<th scope="col" class="patch-phantom">48V</th>' : ''}<th scope="col">Notiz</th>
        </tr></thead>
        <tbody>${rows.map(rowHtml).join('')}</tbody>
      </table>` : '<p class="muted small">Nichts belegt.</p>'}
    </div>`;
}

// ---------- Gerät anlegen / bearbeiten ----------

function applyTemplateToDialog(t) {
  const form = $('#patch-device-form');
  const model = t?.model ? deviceModel(t.model) : null;
  form.elements.name.value = t?.name ?? '';
  form.elements.kind.value = t?.kind ?? 'sonstiges';
  form.elements.inputs.value = t?.inputs ?? 16;
  form.elements.outputs.value = t?.outputs ?? 8;
  form.elements.inputs.disabled = Boolean(model);
  form.elements.outputs.disabled = Boolean(model);
  $('#patch-device-hint').innerHTML = model
    ? `Anschlüsse aus der Vorlage <strong>${esc(model.name)}</strong>. <b>Ein:</b> ${esc(modelSummary(model, 'in'))}. <b>Aus:</b> ${esc(modelSummary(model, 'out'))}.`
    : 'z. B. eine zweite Stagebox, ein Funk-Rack oder eine Stagebox mit anderer Anzahl Anschlüsse.';
}

async function openDeviceDialog(deviceId) {
  const event = await svc().getEvent(eventId());
  const device = deviceId ? patchDevices(event).find((d) => d.id === deviceId) : null;
  const dlg = $('#patch-device-dialog');
  const form = $('form', dlg);
  form.reset();
  $('h2', dlg).textContent = device ? 'Gerät bearbeiten' : 'Gerät hinzufügen';
  $('#patch-template-row', dlg).style.display = device ? 'none' : '';
  if (device) {
    const model = device.model ? deviceModel(device.model) : null;
    form.elements.name.value = device.name;
    form.elements.kind.value = deviceKind(device);
    form.elements.inputs.value = device.inputs;
    form.elements.outputs.value = device.outputs;
    form.elements.inputs.disabled = Boolean(model);
    form.elements.outputs.disabled = Boolean(model);
    $('#patch-device-hint', dlg).textContent = model
      ? `Die Anschlüsse kommen aus der Vorlage „${model.name}“ und lassen sich nicht ändern.`
      : 'Wird die Anzahl verkleinert, bleiben Einträge dahinter erhalten.';
  } else {
    const templates = deviceTemplates(await svc().getPatchDefaults());
    dialogTemplates = new Map(templates.map((t) => [t.key, t]));
    form.elements.template.innerHTML = `<option value="">Eigenes Gerät</option>${templates.map((t) => `<option value="${esc(t.key)}">${esc(t.name)} (${esc(countText(t))})</option>`).join('')}`;
    applyTemplateToDialog(null);
    form.elements.name.value = '';
  }
  $('#patch-device-delete', dlg).style.display = device ? '' : 'none';
  dlg.dataset.device = device?.id ?? '';
  dlg.dataset.version = device?.version ?? '';
  dlg.showModal();
  (device ? form.elements.name : form.elements.template).focus();
}

async function saveDevice(e) {
  e.preventDefault();
  const dlg = $('#patch-device-dialog');
  const form = e.target;
  const t = dialogTemplates.get(form.elements.template.value);
  const input = { name: form.elements.name.value, kind: form.elements.kind.value };
  if (!form.elements.inputs.disabled) {
    input.inputs = Number(form.elements.inputs.value);
    input.outputs = Number(form.elements.outputs.value);
  }
  if (!dlg.dataset.device && t?.model) input.model = t.model;
  try {
    if (dlg.dataset.device) await svc().updatePatchDevice(eventId(), dlg.dataset.device, input, Number(dlg.dataset.version));
    else await svc().addPatchDevice(eventId(), input);
    dlg.close();
  } catch (err) {
    if (err.status === 409) dlg.close();
    ctx.handleError(err);
  }
}

// ---------- Vorlagen: Standard-Geräte ----------

/** Karte für Veranstaltungen › Vorlagen. */
export async function patchDefaultsCard() {
  const defaults = await svc().getPatchDefaults();
  const isAdmin = ctx.user()?.role === 'admin';
  const kindSelect = (value, enabled) => `<select name="kind" ${enabled ? '' : 'disabled'}>${Object.entries(DEVICE_KINDS)
    .map(([k, v]) => `<option value="${k}" ${k === value ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select>`;
  const row = (d, i) => `
    <div class="row patch-default" data-index="${i}">
      <label><span class="pd-label">Gerät</span><input name="name" value="${esc(d.name)}" maxlength="60" required ${isAdmin ? '' : 'disabled'}></label>
      <label class="narrow-wide"><span class="pd-label">Typ</span>${kindSelect(deviceKind(d), isAdmin)}</label>
      <label class="narrow"><span class="pd-label">Eingänge</span><input name="inputs" type="number" min="0" max="${MAX_CHANNELS}" inputmode="numeric" value="${d.inputs}" required ${isAdmin ? '' : 'disabled'}></label>
      <label class="narrow"><span class="pd-label">Ausgänge</span><input name="outputs" type="number" min="0" max="${MAX_CHANNELS}" inputmode="numeric" value="${d.outputs}" required ${isAdmin ? '' : 'disabled'}></label>
      ${isAdmin ? `<button type="button" class="seg ghost" data-action="remove-patch-default" title="Entfernen" aria-label="Entfernen">${icon('x')}</button>` : ''}
    </div>`;
  return `
    <section class="panel" id="patch-defaults">
      <h2>Kanalbelegung</h2>
      <p class="muted small">Aus diesen Geräten wählt man beim Anlegen einer Kanalbelegung aus (Reiter „Kanäle“ einer Veranstaltung). Bei einer einzelnen Veranstaltung lässt sich die Anzahl trotzdem noch ändern oder ein Gerät ergänzen.</p>
      <form id="patch-defaults-form">
        <div id="patch-default-rows">${defaults.map(row).join('')}</div>
        ${isAdmin ? `<div class="dialog-actions">
          <button type="button" class="btn" data-action="add-patch-default">${icon('plus')} Gerät</button>
          <span class="spacer"></span>
          <button type="button" class="btn primary" data-action="save-patch-defaults">Speichern</button>
        </div>` : '<p class="muted small">Ändern dürfen nur Admins.</p>'}
      </form>
      <h3>Feste Gerätevorlagen</h3>
      <p class="muted small">Stehen immer zur Auswahl, mit den echten Namen der Anschlüsse.</p>
      ${DEVICE_MODELS.map((m) => `
        <div class="patch-model">
          <strong>${icon(DEVICE_KINDS[m.kind].icon)} ${esc(m.name)}</strong>
          <div class="small"><b>Eingänge (${m.ports.in.length}):</b> ${esc(modelSummary(m, 'in'))}</div>
          <div class="small"><b>Ausgänge (${m.ports.out.length}):</b> ${esc(modelSummary(m, 'out'))}</div>
        </div>`).join('')}
    </section>`;
}

function readDefaults() {
  return $$('#patch-default-rows .patch-default').map((r) => ({
    name: $('[name=name]', r).value,
    kind: $('[name=kind]', r).value,
    inputs: Number($('[name=inputs]', r).value),
    outputs: Number($('[name=outputs]', r).value),
  }));
}

// ---------- Aktionen ----------

const eventId = () => $('#event-view').dataset.event;
const deviceOf = (el) => el.closest('[data-device]').dataset.device;

registerActions({
  'create-patch': async () => {
    const devices = await pickedDevices();
    if (!devices.length) { toast('Bitte mindestens ein Gerät auswählen.', 'error'); return; }
    await svc().createPatch(eventId(), { devices });
    state.picks.clear();
    toast('Kanalbelegung angelegt.');
  },
  'patch-dir': (el) => { state.dir = el.dataset.dir; saveView(); ctx.render(); },
  'patch-jump': (el) => {
    const id = el.dataset.target;
    if (state.collapsed.delete(id)) { saveJson(COLLAPSED_KEY, [...state.collapsed]); ctx.render(); }
    requestAnimationFrame(() => document.getElementById(`patch-dev-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  },
  'patch-collapse': (el) => {
    const id = deviceOf(el);
    if (!state.collapsed.delete(id)) state.collapsed.add(id);
    saveJson(COLLAPSED_KEY, [...state.collapsed]);
    ctx.render();
  },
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
    if (!(await confirmDialog(`„${name}“ mit allen Einträgen aus der Kanalbelegung entfernen? Es liegt danach 30 Tage im Papierkorb.`, 'Entfernen', true))) return;
    await svc().deletePatchDevice(eventId(), dlg.dataset.device);
    trashToast(svc(), name, dlg.dataset.device);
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
        <label><span class="pd-label">Gerät</span><input name="name" maxlength="60" required value="Gerät ${n}"></label>
        <label class="narrow-wide"><span class="pd-label">Typ</span><select name="kind">${Object.entries(DEVICE_KINDS).map(([k, v]) => `<option value="${k}" ${k === 'sonstiges' ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select></label>
        <label class="narrow"><span class="pd-label">Eingänge</span><input name="inputs" type="number" min="0" max="${MAX_CHANNELS}" inputmode="numeric" value="16" required></label>
        <label class="narrow"><span class="pd-label">Ausgänge</span><input name="outputs" type="number" min="0" max="${MAX_CHANNELS}" inputmode="numeric" value="8" required></label>
        <button type="button" class="seg ghost" data-action="remove-patch-default" title="Entfernen" aria-label="Entfernen">${icon('x')}</button>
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
  'patch-only-used': (el) => { state.onlyUsed = el.checked; saveView(); ctx.render(); },
  'patch-template': (el) => applyTemplateToDialog(dialogTemplates.get(el.value) ?? null),
  'patch-pick': () => updatePickStatus(),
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

function pickStatus() {
  const n = [...state.picks.values()].reduce((a, b) => a + b, 0);
  return n ? `${plural(n, 'Gerät', 'Geräte')} ausgewählt.` : 'Noch nichts ausgewählt.';
}

/** Kacheln → state.picks, „2 Geräte ausgewählt“ unter den Kacheln. */
function updatePickStatus() {
  state.picks.clear();
  for (const tile of $$('#patch-pick-form .patch-pick')) {
    const count = Math.min(4, Math.max(1, Number($('input[name=count]', tile).value) || 1));
    if ($('input[name=pick]', tile).checked) state.picks.set(tile.dataset.key, count);
  }
  const status = $('#patch-pick-status');
  if (status) status.textContent = pickStatus();
}
