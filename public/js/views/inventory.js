// Bereich „Inventar“: alle Geräte der AG.

import { CONDITIONS, CONDITION_LABEL } from '../../shared/inventory.js';
import { inventoryToXlsx } from '../../shared/excel-export.js';
import { saveFile } from '../storage/file-sync.js';
import { $, esc, today, toast, confirmDialog, registerActions, registerChanges } from '../ui.js';

const state = { search: '', category: '' };
let ctx; // { backend, render, handleError }

export function initInventory(context) {
  ctx = context;
  $('#item-form').addEventListener('submit', saveItem);
  $('#item-delete').addEventListener('click', deleteItem);
}

export async function viewInventory() {
  const items = await ctx.backend.service.listItems();
  const categories = [...new Set(items.map((i) => i.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
  const q = state.search.toLowerCase();
  const shown = items.filter((i) =>
    (!state.category || i.category === state.category) &&
    (!q || [i.name, i.category, i.location, i.inventoryNumber, i.notes].some((f) => f?.toLowerCase().includes(q))));

  const totalPieces = items.reduce((s, i) => s + i.quantity, 0);
  const rows = shown.map((i) => `
    <li class="card item" data-action="edit-item" data-id="${esc(i.id)}" tabindex="0">
      <div class="item-main">
        <strong>${esc(i.name)}</strong>
        <span class="muted">${esc([i.category, i.location].filter(Boolean).join(' · '))}</span>
      </div>
      <div class="item-side">
        ${i.inventoryNumber ? `<span class="muted mono">${esc(i.inventoryNumber)}</span>` : ''}
        ${i.condition !== 'ok' ? `<span class="pill pill-${esc(i.condition)}">${esc(CONDITION_LABEL[i.condition])}</span>` : ''}
        <span class="qty">${i.quantity}×</span>
      </div>
    </li>`).join('');

  return `
    <div class="toolbar">
      <h1>Inventar</h1>
      <div class="toolbar-actions">
        <button class="btn" data-action="export-excel" ${items.length ? '' : 'disabled'} title="Inventar als Excel-Datei speichern">Excel-Export</button>
        <button class="btn primary" data-action="new-item">+ Gerät</button>
      </div>
    </div>
    <div class="filters">
      <input type="search" id="search" data-input="search" placeholder="Suchen (Name, Ort, Nummer …)" value="${esc(state.search)}">
      <select data-change="category-filter">
        <option value="">Alle Kategorien</option>
        ${categories.map((c) => `<option ${c === state.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}
      </select>
    </div>
    <p class="muted small">${items.length} Einträge, ${totalPieces} Teile insgesamt${shown.length !== items.length ? ` · ${shown.length} angezeigt` : ''}</p>
    ${items.length === 0
      ? '<p class="empty">Noch keine Geräte erfasst. Leg mit „+ Gerät“ das erste an.</p>'
      : `<ul class="list">${rows || '<p class="empty">Nichts gefunden.</p>'}</ul>`}
    <datalist id="categories">${categories.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>`;
}

async function openItemDialog(id) {
  const item = id ? await ctx.backend.service.getItem(id) : { quantity: 1, condition: 'ok' };
  const dlg = $('#item-dialog');
  const form = $('form', dlg);
  form.reset();
  $('h2', dlg).textContent = id ? 'Gerät bearbeiten' : 'Neues Gerät';
  $('#item-delete', dlg).hidden = !id;
  $('[name=condition]', form).innerHTML = CONDITIONS.map((c) => `<option value="${c}">${CONDITION_LABEL[c]}</option>`).join('');
  for (const field of ['name', 'category', 'quantity', 'location', 'inventoryNumber', 'condition', 'notes']) {
    form.elements[field].value = item[field] ?? '';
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
    if (dlg.dataset.id) await ctx.backend.service.updateItem(dlg.dataset.id, input, Number(dlg.dataset.version));
    else await ctx.backend.service.createItem(input);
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
    await ctx.backend.service.deleteItem(dlg.dataset.id, Number(dlg.dataset.version));
    dlg.close();
    toast('Gelöscht.');
  } catch (err) { dlg.close(); ctx.handleError(err); }
}

async function exportExcel() {
  const items = await ctx.backend.service.listItems();
  const bytes = inventoryToXlsx(items);
  const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  await saveFile(blob, `Inventar-Technik-AG-${today()}.xlsx`);
}

registerActions({
  'new-item': () => openItemDialog(),
  'edit-item': (el) => openItemDialog(el.dataset.id),
  'export-excel': exportExcel,
});

registerChanges({
  'category-filter': (el) => { state.category = el.value; ctx.render(); },
  search: (el) => {
    state.search = el.value;
    const pos = el.selectionStart;
    ctx.render().then(() => { const s = $('#search'); s?.focus(); s?.setSelectionRange(pos, pos); });
  },
});
