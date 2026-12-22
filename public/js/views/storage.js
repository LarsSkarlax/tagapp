// Inventar › Lagerorte: Wagen, Schränke, Regale … mit ihren Boxen/Fächern.
// Auf jeder Seite sieht man, was dort hineingehört.

import { locationIndex, placeIndex } from '../../shared/inventory.js';
import {
  $, esc, toast, confirmDialog, registerActions, changedBy, locationOptions, locationLinks, loginHint, countText, icon, areaHead, AREA_TABS, trashToast
} from '../ui.js';
import { thumbHtml } from '../images.js';
import { itemSide } from './inventory.js';

let ctx; // { backend, render, handleError, canEdit }
const svc = () => ctx.backend.service;

export function initStorage(context) {
  ctx = context;
  $('#location-form').addEventListener('submit', saveLocation);
  $('#location-delete').addEventListener('click', deleteLocation);
}

const itemRow = (place) => (i) => `
  <li><a class="card item compact" href="#/inventar/${esc(i.id)}">
    ${thumbHtml(i, 'small')}
    <div class="item-main">
      <strong>${i.kind === 'set' ? '🧳 ' : ''}${esc(i.name)}</strong>
      ${i.locationDetail || i.inventoryNumber ? `<span class="muted small">${esc([i.locationDetail, i.inventoryNumber].filter(Boolean).join(' · '))}</span>` : ''}
    </div>
    <div class="item-side">${itemSide(i, place, { inventoryNumber: false })}</div>
  </a></li>`;

/**
 * Wie viele Einträge/Teile gehören in diesen Lagerort (mit allen Boxen darin)?
 * Ein Set zählt als ein Eintrag, seine Geräte als Teile. Verbrauchsmaterial
 * zählt nicht als Teil (sonst wären 40 Batterien „40 Teile“).
 */
function counts(loc, place, itemsByLocation, id) {
  const ids = [id, ...loc.descendants(id).map((l) => l.id)];
  const items = ids.flatMap((x) => itemsByLocation.get(x) ?? []);
  const pieces = (i) => (i.kind === 'set' ? place.contents(i.id).reduce((s, c) => s + pieces(c), 0) : i.kind === 'verbrauch' ? 0 : i.quantity);
  return { entries: items.length, pieces: items.reduce((s, i) => s + pieces(i), 0) };
}

/** Einträge je Lagerort. Teile eines Sets stehen nicht einzeln da, sondern im Set. */
function byLocation(items, place) {
  const map = new Map();
  for (const i of items) {
    if (place.setOf(i)) continue;
    const k = i.locationId ?? null;
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(i);
  }
  for (const list of map.values()) list.sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return map;
}

// ---------- Übersicht ----------

export async function viewStorage(id) {
  if (id) return viewLocation(id);
  const [locations, items] = await Promise.all([svc().listLocations(), svc().listItems()]);
  const place = placeIndex(items, locations);
  const loc = place.loc;
  const map = byLocation(items, place);
  const top = loc.children(null);
  const unassigned = map.get(null) ?? [];
  return `
    ${areaHead('Inventar', AREA_TABS.inventar, 'lager', ctx.canEdit() ? '<button class="btn primary" data-action="new-location">+ Lagerort</button>' : '')}
    <p class="muted small">Wagen, Schränke oder Regale – und darin Boxen oder Fächer. Tippe auf einen Lagerort, um zu sehen, was dort hineingehört.</p>
    ${ctx.canEdit() ? '' : loginHint('Um Lagerorte anzulegen oder zu ändern,')}
    ${top.length ? `<div class="grid">${top.map((l) => {
      const c = counts(loc, place, map, l.id);
      const boxes = loc.children(l.id).length;
      return `<a class="card tile" href="#/lager/${esc(l.id)}">
        <strong>${esc(l.name)}</strong>
        <span class="muted small">${boxes ? `${boxes} ${boxes === 1 ? 'Box/Fach' : 'Boxen/Fächer'} · ` : ''}${countText(c)}</span>
      </a>`;
    }).join('')}</div>` : `<p class="empty">Noch keine Lagerorte.${ctx.canEdit() ? ' Leg z. B. „Kabelwagen 1“ an und darin die Boxen.' : ''}</p>`}
    ${unassigned.length ? `
      <details class="unassigned" ${unassigned.length <= 8 ? 'open' : ''}>
        <summary><strong>Ohne Lagerort</strong> <span class="count open">${unassigned.length}</span>
          <span class="muted small">Diese Einträge haben noch keinen festen Platz. Antippen und unter „Bearbeiten“ einen Lagerort wählen.</span></summary>
        <ul class="list">${unassigned.map(itemRow(place)).join('')}</ul>
      </details>` : ''}`;
}

// ---------- Ein Lagerort (z. B. ein Wagen mit seinen Boxen) ----------

async function viewLocation(id) {
  const [locations, items] = await Promise.all([svc().listLocations(), svc().listItems()]);
  const place = placeIndex(items, locations);
  const loc = place.loc;
  const here = loc.get(id);
  if (!here) throw new Error('Lagerort nicht gefunden.');
  const map = byLocation(items, place);
  const direct = map.get(id) ?? [];
  const kids = loc.children(id);
  const c = counts(loc, place, map, id);
  const row = itemRow(place);
  const edit = ctx.canEdit();

  const childSection = (child) => {
    const own = map.get(child.id) ?? [];
    const deeper = loc.children(child.id);
    const cc = counts(loc, place, map, child.id);
    return `
      <section class="box">
        <div class="box-head">
          <a href="#/lager/${esc(child.id)}"><strong>${esc(child.name)}</strong></a>
          <span class="muted small">${countText(cc)}</span>
          ${edit ? `<button class="btn small" data-action="new-item" data-location="${esc(child.id)}">+ Gerät</button>` : ''}
        </div>
        ${child.notes ? `<p class="muted small pre">${esc(child.notes)}</p>` : ''}
        ${own.length ? `<ul class="list">${own.map(row).join('')}</ul>` : !deeper.length ? '<p class="muted small">Leer.</p>' : ''}
        ${deeper.length ? `<p class="small">Enthält: ${deeper.map((d) => `<a href="#/lager/${esc(d.id)}">${esc(d.name)}</a>`).join(', ')}</p>` : ''}
      </section>`;
  };

  return `
    <p class="crumbs"><a href="#/lager">${icon('arrow-left')} Lagerorte</a>${here.parentId ? ` <span class="muted">›</span> ${locationLinks(loc, here.parentId)}` : ''}</p>
    <div class="toolbar">
      <div>
        <h1>${esc(here.name)}</h1>
        <p class="muted small">${countText(c)}${here.updatedBy ? ` · ${changedBy(here)}` : ''}</p>
      </div>
      ${edit ? `<div class="toolbar-actions">
        <button class="btn" data-action="edit-location" data-id="${esc(id)}">Bearbeiten</button>
        <button class="btn primary" data-action="new-location" data-parent="${esc(id)}">+ Box/Fach</button>
      </div>` : ''}
    </div>
    ${here.notes ? `<p class="pre">${esc(here.notes)}</p>` : ''}
    ${kids.map(childSection).join('')}
    ${direct.length || !kids.length ? `
      <section class="box">
        <div class="box-head">
          <strong>${kids.length ? 'Direkt hier (ohne Box)' : 'Inhalt'}</strong>
          ${edit ? `<button class="btn small" data-action="new-item" data-location="${esc(id)}">+ Gerät</button>` : ''}
        </div>
        ${direct.length ? `<ul class="list">${direct.map(row).join('')}</ul>` : '<p class="muted small">Leer.</p>'}
      </section>` : ''}`;
}

// ---------- Anlegen / Bearbeiten / Löschen ----------

async function openLocationDialog(id, parentId = null) {
  const locations = await svc().listLocations();
  const loc = locationIndex(locations);
  const location = id ? loc.get(id) : { parentId };
  const dlg = $('#location-dialog');
  const form = $('form', dlg);
  form.reset();
  $('h2', dlg).textContent = id ? 'Lagerort bearbeiten' : parentId ? `Neue Box/Fach in „${loc.get(parentId)?.name ?? ''}“` : 'Neuer Lagerort';
  $('#location-delete', dlg).hidden = !id;
  const exclude = id ? new Set([id, ...loc.descendants(id).map((l) => l.id)]) : new Set();
  $('[name=parentId]', form).innerHTML = locationOptions(loc, location.parentId, { exclude, emptyLabel: '– oberste Ebene –' });
  form.elements.name.value = location.name ?? '';
  form.elements.notes.value = location.notes ?? '';
  dlg.dataset.id = id ?? '';
  dlg.dataset.version = location.version ?? '';
  dlg.showModal();
  form.elements.name.focus();
}

async function saveLocation(e) {
  e.preventDefault();
  const dlg = $('#location-dialog');
  const input = Object.fromEntries(new FormData(e.target));
  try {
    if (dlg.dataset.id) await svc().updateLocation(dlg.dataset.id, input, Number(dlg.dataset.version));
    else {
      const created = await svc().createLocation(input);
      if (!created.parentId) location.hash = `#/lager/${created.id}`;
    }
    dlg.close();
    toast('Gespeichert.');
  } catch (err) {
    if (err.status === 409) dlg.close();
    ctx.handleError(err);
  }
}

async function deleteLocation() {
  const dlg = $('#location-dialog');
  if (!(await confirmDialog('Diesen Lagerort löschen? Geräte darin werden eine Ebene höher eingeordnet. Der Lagerort liegt danach 30 Tage im Papierkorb, beim Wiederherstellen kommen die Geräte zurück.', 'Löschen', true))) return;
  try {
    const locations = await svc().listLocations();
    const parent = locations.find((l) => l.id === dlg.dataset.id)?.parentId;
    const res = await svc().deleteLocation(dlg.dataset.id, Number(dlg.dataset.version));
    dlg.close();
    const name = $('form', dlg).elements.name?.value ?? '';
    if (res.movedItems) toast(`${res.movedItems} Geräte wurden eine Ebene höher eingeordnet.`);
    trashToast(svc(), name, res.trashId ?? dlg.dataset.id);
    if (location.hash === `#/lager/${dlg.dataset.id}`) location.hash = parent ? `#/lager/${parent}` : '#/lager';
  } catch (err) { ctx.handleError(err); }
}

registerActions({
  'new-location': (el) => openLocationDialog(null, el.dataset.parent ?? null),
  'edit-location': (el) => openLocationDialog(el.dataset.id),
});
