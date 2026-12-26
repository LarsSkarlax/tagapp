// Inventar › Lagerorte: Wagen, Schränke, Regale … mit ihren Boxen/Fächern.
// Auf jeder Seite sieht man, was dort hineingehört.

import { locationIndex, placeIndex } from '../../shared/inventory.js';
import {
  $, esc, toast, confirmDialog, registerActions, changedBy, locationOptions, locationLinks, loginHint, countText, icon, areaHead, AREA_TABS, trashToast, box, pageHead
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
  <li><a class="row-link" href="#/inventar/${esc(i.id)}">
    ${thumbHtml(i, 'small')}
    <span class="row-main"><strong>${esc(i.name)}</strong>
      ${i.locationDetail || i.inventoryNumber ? `<span class="sub">${esc([i.locationDetail, i.inventoryNumber].filter(Boolean).join(', '))}</span>` : ''}</span>
    <span class="row-side">${itemSide(i, place, { inventoryNumber: false })}</span>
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
    ${areaHead('Inventar', AREA_TABS.inventar, 'lager', ctx.canEdit() ? `<button class="btn primary" data-action="new-location">${icon('plus')} Lagerort</button>` : '',
    { sub: 'Wagen, Schränke oder Regale, darin Boxen oder Fächer' })}
    ${ctx.canEdit() ? '' : loginHint('Um Lagerorte anzulegen oder zu ändern,')}
    ${top.length ? `<div class="grid">${top.map((l) => {
      const c = counts(loc, place, map, l.id);
      const boxes = loc.children(l.id).length;
      return `<a class="card tile" href="#/lager/${esc(l.id)}">
        <span class="tile-ico">${icon('shelf')}</span>
        <strong>${esc(l.name)}</strong>
        <span class="muted">${boxes ? `${boxes} ${boxes === 1 ? 'Box/Fach' : 'Boxen/Fächer'}, ` : ''}${countText(c)}</span>
      </a>`;
    }).join('')}</div>` : `<p class="empty">Noch keine Lagerorte.${ctx.canEdit() ? ' Leg z. B. „Kabelwagen 1“ an und darin die Boxen.' : ''}</p>`}
    ${unassigned.length ? `
      <details class="unassigned" ${unassigned.length <= 8 ? 'open' : ''}>
        <summary><strong>Ohne Lagerort</strong> <span class="count open">${unassigned.length}</span>
          <span class="muted">Diese Einträge haben noch keinen festen Platz. Antippen und unter „Bearbeiten“ einen Lagerort wählen.</span></summary>
        <ul class="rows card-rows">${unassigned.map(itemRow(place)).join('')}</ul>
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
    return box(`<a href="#/lager/${esc(child.id)}">${esc(child.name)}</a> <span class="muted">${countText(cc)}</span>`, `
        ${child.notes ? `<p class="muted pre">${esc(child.notes)}</p>` : ''}
        ${own.length ? `<ul class="rows">${own.map(row).join('')}</ul>` : !deeper.length ? '<p class="panel-empty">Leer</p>' : ''}
        ${deeper.length ? `<p class="panel-foot">Enthält: ${deeper.map((d) => `<a href="#/lager/${esc(d.id)}">${esc(d.name)}</a>`).join(', ')}</p>` : ''}`,
    { more: edit ? `<button class="btn small" data-action="new-item" data-location="${esc(child.id)}">${icon('plus')} Gerät</button>` : '' });
  };

  const parent = here.parentId ? loc.get(here.parentId) : null;
  return `
    ${pageHead({
    title: here.name,
    sub: `${parent ? `in ${locationLinks(loc, parent.id)}, ` : ''}${countText(c)}${here.updatedBy ? `. ${changedBy(here)}` : ''}`,
    back: { href: parent ? `#/lager/${parent.id}` : '#/lager', label: parent?.name ?? 'Lagerorte', always: true },
    actions: edit ? `
        <button class="btn" data-action="edit-location" data-id="${esc(id)}">${icon('pencil')} Bearbeiten</button>
        <button class="btn primary" data-action="new-location" data-parent="${esc(id)}">${icon('plus')} Box/Fach</button>` : '',
  })}
    ${here.notes ? `<p class="pre">${esc(here.notes)}</p>` : ''}
    <div class="box-grid ${kids.length > 1 ? 'many' : ''}">
    ${kids.map(childSection).join('')}
    ${direct.length || !kids.length ? box(kids.length ? 'Direkt hier, ohne Box' : 'Inhalt', direct.length ? `<ul class="rows">${direct.map(row).join('')}</ul>` : '<p class="panel-empty">Leer</p>',
    { more: edit ? `<button class="btn small" data-action="new-item" data-location="${esc(id)}">${icon('plus')} Gerät</button>` : '' }) : ''}
    </div>`;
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
  $('[name=parentId]', form).innerHTML = locationOptions(loc, location.parentId, { exclude, emptyLabel: 'oberste Ebene' });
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
