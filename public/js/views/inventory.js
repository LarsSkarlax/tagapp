// Bereich „Inventar“: alle Geräte der AG, mit Detailseite pro Gerät.

import { CONDITIONS, CONDITION_LABEL, RETURN_STATUS_LABEL, MAX_IMAGES_PER_ITEM, locationIndex } from '../../shared/inventory.js';
import { thumbHtml } from '../images.js';
import { inventoryToXlsx } from '../../shared/excel-export.js';
import { saveFile } from '../storage/file-sync.js';
import {
  $, esc, fmtDate, today, toast, confirmDialog, registerActions, registerChanges,
  changedBy, locationOptions, locationLinks, historyHtml, loginHint,
} from '../ui.js';

const state = { search: '', category: '', locationId: '' };
let ctx; // { backend, render, handleError, canEdit }

const svc = () => ctx.backend.service;

export function initInventory(context) {
  ctx = context;
  $('#item-form').addEventListener('submit', saveItem);
  $('#item-delete').addEventListener('click', deleteItem);
  $('#notes-form').addEventListener('submit', saveNotes);
  $('#photo-input').addEventListener('change', uploadPhotos);
}

/** Passt ein Gerät zum Suchbegriff? Durchsucht auch die Namen der Lagerorte. */
export function itemMatches(item, query, loc) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [
    item.name, item.category, item.locationDetail, item.inventoryNumber, item.manufacturer,
    item.model, item.serialNumber, item.notes, item.locationId ? loc.path(item.locationId) : '',
  ].join(' ').toLowerCase();
  return words.every((w) => hay.includes(w));
}

// ---------- Liste ----------

export async function viewInventory(id) {
  if (id) return viewItem(id);
  const [items, locations] = await Promise.all([svc().listItems(), svc().listLocations()]);
  const loc = locationIndex(locations);
  const categories = [...new Set(items.map((i) => i.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
  const inLocation = state.locationId
    ? new Set([state.locationId, ...loc.descendants(state.locationId).map((l) => l.id)]) : null;
  const shown = items.filter((i) =>
    (!state.category || i.category === state.category) &&
    (!inLocation || inLocation.has(i.locationId)) &&
    itemMatches(i, state.search, loc));

  const totalPieces = items.reduce((s, i) => s + i.quantity, 0);
  const rows = shown.map((i) => `
    <li><a class="card item" href="#/inventar/${esc(i.id)}">
      ${thumbHtml(i)}
      <div class="item-main">
        <strong>${esc(i.name)}</strong>
        <span class="muted">${esc([i.category, i.locationId ? loc.path(i.locationId) : '', i.locationDetail].filter(Boolean).join(' · '))}</span>
      </div>
      <div class="item-side">
        ${i.inventoryNumber ? `<span class="muted mono">${esc(i.inventoryNumber)}</span>` : ''}
        ${i.condition !== 'ok' ? `<span class="pill pill-${esc(i.condition)}">${esc(CONDITION_LABEL[i.condition])}</span>` : ''}
        <span class="qty">${i.quantity}×</span>
      </div>
    </a></li>`).join('');

  return `
    <div class="toolbar">
      <h1>Inventar</h1>
      <div class="toolbar-actions">
        <button class="btn" data-action="export-excel" ${items.length ? '' : 'disabled'} title="Inventar als Excel-Datei speichern">Excel-Export</button>
        ${ctx.canEdit() ? '<button class="btn primary" data-action="new-item">+ Gerät</button>' : ''}
      </div>
    </div>
    ${ctx.canEdit() ? '' : loginHint('Um Geräte anzulegen oder zu ändern,')}
    <div class="filters">
      <input type="search" id="search" data-input="inventory-search" placeholder="Filtern (Name, Ort, Nummer …)" value="${esc(state.search)}">
      <select data-change="category-filter" aria-label="Kategorie">
        <option value="">Alle Kategorien</option>
        ${categories.map((c) => `<option ${c === state.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}
      </select>
      <select data-change="location-filter" aria-label="Lagerort">
        ${locationOptions(loc, state.locationId, { emptyLabel: 'Alle Lagerorte' })}
      </select>
    </div>
    <p class="muted small">${items.length} Einträge, ${totalPieces} Teile insgesamt${shown.length !== items.length ? ` · ${shown.length} angezeigt` : ''}</p>
    ${items.length === 0
      ? `<p class="empty">Noch keine Geräte erfasst.${ctx.canEdit() ? ' Leg mit „+ Gerät“ das erste an.' : ''}</p>`
      : `<ul class="list">${rows || '<p class="empty">Nichts gefunden.</p>'}</ul>`}`;
}

// ---------- Detailseite eines Geräts ----------

async function viewItem(id) {
  const [item, locations, events] = await Promise.all([svc().getItem(id), svc().listLocations(), svc().listEvents()]);
  const loc = locationIndex(locations);
  const history = ctx.canEdit() ? await svc().listHistory({ entityId: id, limit: 30 }) : null;
  const usedIn = events.filter((e) => e.items.some((x) => x.itemId === id)).slice(0, 10);
  // Leere Angaben weglassen, damit die Seite auf dem Handy kurz bleibt.
  const field = (label, value, cls = '') => (value ? `<dt>${label}</dt><dd class="${cls}">${value}</dd>` : '');
  return `
    <p><a href="#/inventar">← Inventar</a></p>
    <div class="toolbar">
      <div>
        <h1>${esc(item.name)}</h1>
        <p class="muted small">${changedBy(item)}</p>
      </div>
      ${ctx.canEdit() ? `<button class="btn primary" data-action="edit-item" data-id="${esc(item.id)}">Bearbeiten</button>` : ''}
    </div>
    <section class="card pad where">
      <span class="where-label">Gehört hierhin</span>
      <span class="where-path">${locationLinks(loc, item.locationId)}${item.locationDetail ? ` <span class="muted">· ${esc(item.locationDetail)}</span>` : ''}</span>
    </section>
    <section class="card pad">
      <dl class="details">
        ${field('Anzahl', `${item.quantity}×`)}
        ${field('Kategorie', esc(item.category))}
        ${field('Zustand', item.condition === 'ok' ? CONDITION_LABEL.ok : `<span class="pill pill-${esc(item.condition)}">${esc(CONDITION_LABEL[item.condition])}</span>`)}
        ${field('Inventarnummer', esc(item.inventoryNumber), 'mono')}
        ${field('Hersteller', esc(item.manufacturer))}
        ${field('Modell', esc(item.model))}
        ${field('Seriennummer', esc(item.serialNumber), 'mono')}
      </dl>
    </section>

    <div class="section-head">
      <h2>Notizen</h2>
      ${ctx.canEdit() ? `<button class="btn small" data-action="edit-notes" data-id="${esc(item.id)}">${item.notes ? 'Bearbeiten' : '+ Notiz'}</button>` : ''}
    </div>
    ${item.notes ? `<section class="card pad notes pre">${esc(item.notes)}</section>` : '<p class="muted small">Noch keine Notizen.</p>'}

    <div class="section-head">
      <h2>Fotos</h2>
      ${ctx.canEdit() && (item.images?.length ?? 0) < MAX_IMAGES_PER_ITEM
        ? `<button class="btn small" data-action="add-photo" data-id="${esc(item.id)}">+ Foto</button>` : ''}
    </div>
    ${item.images?.length ? `<div class="photos">${item.images.map((img, n) => `
      <button class="photo" data-action="show-photo" data-item="${esc(item.id)}" data-index="${n}" aria-label="Foto ${n + 1} groß anzeigen">
        <img data-image="${esc(img.id)}" data-variant="thumb" alt="Foto ${n + 1} von ${esc(item.name)}" loading="lazy">
      </button>`).join('')}</div>
      <p class="muted small">Fotos werden nur in der App gespeichert, nicht im Excel-Export und nicht in der Sicherung.</p>`
      : `<p class="muted small">Noch keine Fotos.${ctx.canEdit() ? ' Mit „+ Foto“ kannst du eins aufnehmen oder aus der Galerie wählen.' : ''}</p>`}
    ${usedIn.length ? `
      <h2>Veranstaltungen</h2>
      <ul class="list">${usedIn.map((e) => {
        const entry = e.items.find((x) => x.itemId === id);
        const done = Boolean(e.returnCheck.completedAt) || entry.status !== 'offen';
        return `<li><a class="card check" href="#/veranstaltungen/${esc(e.id)}/rueckkontrolle">
          <div class="item-main"><strong>${esc(e.title)}</strong><span class="muted">${esc(fmtDate(e.date))} · ${entry.quantity}× mitgenommen</span></div>
          ${done ? `<span class="pill pill-${esc(entry.status)}">${esc(RETURN_STATUS_LABEL[entry.status])}</span>` : ''}
        </a></li>`;
      }).join('')}</ul>` : ''}
    <h2>Verlauf</h2>
    ${history ? historyHtml(history, { withEntity: false }) : loginHint('Um den Verlauf zu sehen,')}`;
}

// ---------- Anlegen / Bearbeiten ----------

async function openItemDialog(id, preset = {}) {
  const [item, locations, items] = await Promise.all([
    id ? svc().getItem(id) : { quantity: 1, condition: 'ok', ...preset },
    svc().listLocations(),
    svc().listItems(),
  ]);
  const dlg = $('#item-dialog');
  const form = $('form', dlg);
  form.reset();
  $('h2', dlg).textContent = id ? 'Gerät bearbeiten' : 'Neues Gerät';
  $('#item-delete', dlg).hidden = !id;
  $('[name=condition]', form).innerHTML = CONDITIONS.map((c) => `<option value="${c}">${CONDITION_LABEL[c]}</option>`).join('');
  $('[name=locationId]', form).innerHTML = locationOptions(locationIndex(locations), item.locationId);
  $('#categories').innerHTML = [...new Set(items.map((i) => i.category).filter(Boolean))].map((c) => `<option value="${esc(c)}">`).join('');
  for (const f of ['name', 'category', 'quantity', 'locationDetail', 'inventoryNumber', 'manufacturer', 'model', 'serialNumber', 'condition', 'notes']) {
    form.elements[f].value = item[f] ?? '';
  }
  dlg.dataset.id = id ?? '';
  dlg.dataset.version = item.version ?? '';
  dlg.showModal();
  form.elements.name.focus();
}

async function saveItem(event) {
  event.preventDefault();
  const dlg = $('#item-dialog');
  const input = Object.fromEntries(new FormData(event.target));
  input.quantity = Number(input.quantity);
  try {
    if (dlg.dataset.id) {
      await svc().updateItem(dlg.dataset.id, input, Number(dlg.dataset.version));
    } else {
      const created = await svc().createItem(input);
      if (!location.hash.startsWith('#/lager')) location.hash = `#/inventar/${created.id}`;
    }
    dlg.close();
    toast('Gespeichert.');
  } catch (err) {
    if (err.status === 409) dlg.close();
    ctx.handleError(err);
  }
}

async function deleteItem() {
  const dlg = $('#item-dialog');
  if (!(await confirmDialog('Dieses Gerät wirklich löschen? Vergangene Veranstaltungen behalten ihren Eintrag.', 'Löschen', true))) return;
  try {
    const res = await svc().deleteItem(dlg.dataset.id, Number(dlg.dataset.version));
    await ctx.backend.images.purge(res.images);
    dlg.close();
    toast('Gelöscht.');
    if (location.hash.startsWith('#/inventar/')) location.hash = '#/inventar';
  } catch (err) { dlg.close(); ctx.handleError(err); }
}

// ---------- Notizen ----------

async function openNotesDialog(id) {
  const item = await svc().getItem(id);
  const dlg = $('#notes-dialog');
  $('h2', dlg).textContent = `Notizen: ${item.name}`;
  const ta = $('textarea', dlg);
  ta.value = item.notes ?? '';
  dlg.dataset.id = id;
  dlg.dataset.version = item.version;
  dlg.showModal();
  ta.focus();
}

async function saveNotes(e) {
  e.preventDefault();
  const dlg = $('#notes-dialog');
  try {
    await svc().updateItem(dlg.dataset.id, { notes: $('textarea', dlg).value }, Number(dlg.dataset.version));
    dlg.close();
    toast('Notizen gespeichert.');
  } catch (err) {
    if (err.status === 409) dlg.close();
    ctx.handleError(err);
  }
}

// ---------- Fotos ----------

let photoTarget = null;

function choosePhotos(id) {
  photoTarget = id;
  const input = $('#photo-input');
  input.value = '';
  input.click();
}

async function uploadPhotos(e) {
  const files = [...e.target.files];
  if (!files.length || !photoTarget) return;
  let done = 0;
  for (const file of files) {
    toast(files.length > 1 ? `Foto ${done + 1} von ${files.length} wird gespeichert …` : 'Foto wird gespeichert …');
    try {
      await ctx.backend.images.add(photoTarget, file);
      done += 1;
    } catch (err) {
      ctx.handleError(err);
      break;
    }
  }
  if (done) toast(done === 1 ? 'Foto gespeichert.' : `${done} Fotos gespeichert.`);
  ctx.render();
}

async function showPhoto(itemId, index) {
  const item = await svc().getItem(itemId);
  const img = item.images?.[index];
  if (!img) return;
  const dlg = $('#photo-dialog');
  const el = $('img', dlg);
  el.removeAttribute('src');
  el.alt = `Foto ${index + 1} von ${item.name}`;
  $('#photo-caption', dlg).textContent = `${item.name} · Foto ${index + 1} von ${item.images.length}${img.createdBy ? ` · von ${img.createdBy.name}` : ''}`;
  $('#photo-prev', dlg).disabled = index === 0;
  $('#photo-next', dlg).disabled = index >= item.images.length - 1;
  $('#photo-delete', dlg).hidden = !ctx.canEdit();
  dlg.dataset.item = itemId;
  dlg.dataset.index = index;
  if (!dlg.open) dlg.showModal();
  el.src = (await ctx.backend.images.url(img.id, 'full')) ?? '';
}

async function deletePhoto() {
  const dlg = $('#photo-dialog');
  const item = await svc().getItem(dlg.dataset.item);
  const img = item.images?.[Number(dlg.dataset.index)];
  if (!img) return;
  dlg.close();
  if (!(await confirmDialog('Dieses Foto löschen?', 'Löschen', true))) return;
  await ctx.backend.images.remove(item.id, img.id);
  toast('Foto gelöscht.');
}

async function exportExcel() {
  const [items, locations] = await Promise.all([svc().listItems(), svc().listLocations()]);
  const blob = new Blob([inventoryToXlsx(items, locations)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  await saveFile(blob, `Inventar-Technik-AG-${today()}.xlsx`);
}

registerActions({
  'new-item': (el) => openItemDialog(null, el.dataset.location ? { locationId: el.dataset.location } : {}),
  'edit-item': (el) => openItemDialog(el.dataset.id),
  'export-excel': exportExcel,
  'edit-notes': (el) => openNotesDialog(el.dataset.id),
  'add-photo': (el) => choosePhotos(el.dataset.id),
  'show-photo': (el) => showPhoto(el.dataset.item, Number(el.dataset.index)),
  'photo-prev': () => { const d = $('#photo-dialog'); return showPhoto(d.dataset.item, Number(d.dataset.index) - 1); },
  'photo-next': () => { const d = $('#photo-dialog'); return showPhoto(d.dataset.item, Number(d.dataset.index) + 1); },
  'photo-delete': deletePhoto,
});

registerChanges({
  'category-filter': (el) => { state.category = el.value; ctx.render(); },
  'location-filter': (el) => { state.locationId = el.value; ctx.render(); },
  'inventory-search': (el) => {
    state.search = el.value;
    const pos = el.selectionStart;
    ctx.render().then(() => { const s = $('#search'); s?.focus(); s?.setSelectionRange(pos, pos); });
  },
});
