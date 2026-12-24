// Inventar › Geräte und Material: alle Einträge der AG, mit Detailseite pro Eintrag.
// Am großen Bildschirm öffnet ein Klick die Einzelheiten rechts neben der Liste,
// sonst die ganze Seite. Dazu „Nachkaufen“ (#/nachkaufen): Material, das knapp ist.
// (Die Unterseite „Lagerorte“ steht in views/storage.js.)
// Ein Eintrag ist ein Gerät, Verbrauchsmaterial (mit Bestand) oder ein Set/Case
// (mit festem Inhalt).

import {
  CONDITIONS, CONDITION_LABEL, RETURN_STATUS_LABEL, MAX_IMAGES_PER_ITEM, KIND_LABEL,
  locationIndex, placeIndex, needsRestock, stockStatus, amountText,
} from '../../shared/inventory.js';
import { thumbHtml } from '../images.js';
import { inventoryToXlsx } from '../../shared/excel-export.js';
import { articleRow } from './knowledge.js';
import { saveFile } from '../storage/file-sync.js';
import {
  $, $$, esc, fmtDate, today, toast, confirmDialog, registerActions, registerChanges, groupBy,
  changedBy, locationOptions, placeLinks, placeOptions, historyHtml, loginHint, amount, stockPill, plural, icon, areaHead, AREA_TABS, trashToast, box, pageHead, menuButton,
} from '../ui.js';
import { offerDraft, clearDraft, DRAFT_KEPT } from '../drafts.js';

const state = { search: '', category: '', locationId: '', kind: '', broken: false, filtersOpen: false, selected: null };
/** So breit muss das Fenster sein, damit die Einzelheiten neben die Liste passen (wie in style.css). */
const WIDE = window.matchMedia('(min-width: 1200px)');
let ctx; // { backend, render, handleError, canEdit }

const svc = () => ctx.backend.service;

const KIND_FILTERS = { geraet: 'Geräte', verbrauch: 'Verbrauchsmaterial', set: 'Sets / Cases' };
const DIALOG_TITLE = { geraet: 'Gerät', verbrauch: 'Verbrauchsmaterial', set: 'Set / Case' };
const KIND_PLURAL = { geraet: 'Geräte', verbrauch: 'Verbrauchsmaterialien', set: 'Sets / Cases' };
const NEW_TITLE = { geraet: 'Neues Gerät', verbrauch: 'Neues Verbrauchsmaterial', set: 'Neues Set / Case' };

export function initInventory(context) {
  ctx = context;
  WIDE.addEventListener('change', () => { if (state.selected && document.body.dataset.page === 'inventar') ctx.render(); });
  $('#item-form').addEventListener('submit', saveItem);
  $('#item-delete').addEventListener('click', deleteItem);
  $('#notes-form').addEventListener('submit', saveNotes);
  $('#photo-input').addEventListener('change', uploadPhotos);
  $('#stock-form').addEventListener('submit', submitStock);
  $('#set-add-form').addEventListener('submit', submitAddToSet);
}

/** Passt ein Eintrag zum Suchbegriff? Durchsucht auch Lagerort und Set. */
export function itemMatches(item, query, place) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [
    item.name, item.category, item.locationDetail, item.inventoryNumber, item.manufacturer,
    item.model, item.serialNumber, item.notes, place.path(item), KIND_LABEL[item.kind], item.unit,
  ].join(' ').toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** Rechte Seite einer Zeile: Zustand, Warnung, Menge bzw. Anzahl Teile im Set. */
export function itemSide(i, place, { inventoryNumber = true } = {}) {
  return `
    ${inventoryNumber && i.inventoryNumber ? `<span class="muted mono">${esc(i.inventoryNumber)}</span>` : ''}
    ${i.condition !== 'ok' ? `<span class="pill pill-${esc(i.condition)}">${esc(CONDITION_LABEL[i.condition])}</span>` : ''}
    ${stockPill(i)}
    ${i.kind === 'set' ? `<span class="pill pill-set">${plural(place.contents(i.id).length, 'Teil', 'Teile')}</span>` : `<span class="qty">${amount(i)}</span>`}`;
}

// ---------- Liste ----------

export async function viewInventory(id, { restock = false } = {}) {
  if (restock) return viewRestock();
  if (id) return viewItem(id);
  const [items, locations] = await Promise.all([svc().listItems(), svc().listLocations()]);
  const place = placeIndex(items, locations);
  const loc = place.loc;
  const edit = ctx.canEdit();
  const categories = [...new Set(items.map((i) => i.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
  const inLocation = state.locationId
    ? new Set([state.locationId, ...loc.descendants(state.locationId).map((l) => l.id)]) : null;
  const shown = items.filter((i) =>
    (!state.kind || i.kind === state.kind) &&
    (!state.broken || i.condition !== 'ok') &&
    (!state.category || i.category === state.category) &&
    (!inLocation || inLocation.has(place.locationIdOf(i))) &&
    itemMatches(i, state.search, place));
  const low = items.filter(needsRestock).length;
  const broken = items.filter((i) => i.condition !== 'ok').length;
  if (!broken) state.broken = false;
  const perKind = Object.keys(KIND_FILTERS).map((k) => [k, items.filter((i) => i.kind === k).length]).filter(([, n]) => n);
  const selected = WIDE.matches ? items.find((i) => i.id === state.selected) ?? null : null;

  const row = (i) => {
    const where = [place.path(i), i.locationDetail].filter(Boolean).join(', ');
    return `
    <li><a class="inv-row ${i.id === selected?.id ? 'sel' : ''}" href="#/inventar/${esc(i.id)}" data-action="peek-item" data-id="${esc(i.id)}">
      ${thumbHtml(i)}
      <strong class="row-main">${esc(i.name)}</strong>
      <span class="inv-place ${where ? '' : 'none'}">${where ? esc(where) : 'kein Lagerort'}</span>
      <span class="item-side">${itemSide(i, place)}</span>
    </a></li>`;
  };
  // Mit Zwischenüberschriften je Kategorie (außer es ist schon nach Kategorie gefiltert).
  const byCategory = [...groupBy(shown, (i) => i.category || '')]
    .sort(([a], [b]) => (a ? (b ? a.localeCompare(b, 'de') : -1) : 1));
  const listHtml = !shown.length ? '<p class="empty">Nichts gefunden.</p>'
    : !state.category
      ? byCategory.map(([cat, list]) => `
        <h2 class="cat-head">${esc(cat || 'Ohne Kategorie')} <span class="count">${list.length}</span></h2>
        <ul class="inv-list">${list.map(row).join('')}</ul>`).join('')
      : `<ul class="inv-list">${shown.map(row).join('')}</ul>`;
  const activeFilters = [state.kind, state.category, state.locationId, state.broken].filter(Boolean).length;
  const total = `${plural(items.length, 'Eintrag', 'Einträge')}${perKind.length > 1 ? `: ${perKind.map(([k, n]) => `${n} ${n === 1 ? DIALOG_TITLE[k] : KIND_PLURAL[k]}`).join(', ')}` : ''}`;

  return `
    ${areaHead('Inventar', AREA_TABS.inventar, 'liste', `
      <button class="btn" data-action="export-excel" ${items.length ? '' : 'disabled'} title="Inventar als Excel-Datei speichern">${icon('download')} Excel-Export</button>
      ${edit ? menuButton(`${icon('plus')} Neu ${icon('down')}`, Object.entries(NEW_TITLE).map(([k, label]) => `<button class="menu-item" data-action="new-item" data-kind="${k}">${icon({ geraet: 'box', verbrauch: 'tape', set: 'case' }[k])} ${label}</button>`).join(''), { button: 'btn primary' }) : ''}`,
  { sub: items.length ? total : '' })}
    ${edit ? '' : loginHint('Um Geräte anzulegen oder zu ändern,')}
    <div class="with-side">
      <div>
        <div class="filters ${state.filtersOpen || activeFilters ? 'open' : ''}">
          <div class="search-field">${icon('search')}<input type="search" id="search" data-input="inventory-search" placeholder="Name, Ort oder Nummer" aria-label="Inventar filtern" value="${esc(state.search)}"></div>
          <button class="btn filter-toggle" data-action="toggle-filters" aria-expanded="${state.filtersOpen || activeFilters ? 'true' : 'false'}">${icon('filter')} Filter${activeFilters ? ` <span class="count">${activeFilters}</span>` : ''}</button>
          <select data-change="kind-filter" aria-label="Art">
            <option value="">Alle Arten</option>
            ${Object.entries(KIND_FILTERS).map(([k, label]) => `<option value="${k}" ${k === state.kind ? 'selected' : ''}>${label}</option>`).join('')}
          </select>
          <select data-change="category-filter" aria-label="Kategorie">
            <option value="">Alle Kategorien</option>
            ${categories.map((c) => `<option ${c === state.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}
          </select>
          <select data-change="location-filter" aria-label="Lagerort">
            ${locationOptions(loc, state.locationId, { emptyLabel: 'Alle Lagerorte' })}
          </select>
          ${broken ? `<button class="btn f-more ${state.broken ? 'on' : ''}" data-action="broken-filter" aria-pressed="${state.broken}" title="Nur was defekt, beschädigt oder in Reparatur ist">${icon('wrench')} Nicht in Ordnung ${broken}</button>` : ''}
          ${low ? `<a class="btn f-more" href="#/nachkaufen">${icon('alert')} Nachkaufen ${low}</a>` : ''}
        </div>
        ${shown.length !== items.length ? `<p class="muted">${shown.length} von ${items.length} angezeigt</p>` : ''}
        ${items.length === 0
    ? `<p class="empty">Noch nichts erfasst.${edit ? ' Leg mit „Neu“ das erste Gerät, Material oder Set an.' : ''}</p>`
    : listHtml}
      </div>
      ${selected ? await itemPanel(selected.id) : ''}
    </div>`;
}

// ---------- Nachkaufen ----------

async function viewRestock() {
  const [items, locations] = await Promise.all([svc().listItems(), svc().listLocations()]);
  const place = placeIndex(items, locations);
  const edit = ctx.canEdit();
  const all = items.filter((i) => i.kind === 'verbrauch');
  const low = all.filter(needsRestock);
  const rest = all.filter((i) => !needsRestock(i));
  const row = (i) => `
    <li>
      <a class="row-link" href="#/inventar/${esc(i.id)}">${thumbHtml(i)}
        <span class="row-main"><strong>${esc(i.name)}</strong><span class="sub">${esc([place.path(i), i.minStock !== null ? `Mindestbestand ${amountText(i.minStock, i)}` : 'kein Mindestbestand'].filter(Boolean).join(', '))}</span></span></a>
      <div class="row-side">${stockPill(i)}<span class="qty">${amount(i)}</span>
        ${edit ? `<button class="btn small" data-action="stock-book" data-id="${esc(i.id)}">Buchen …</button>` : ''}</div>
    </li>`;
  return `
    ${areaHead('Inventar', AREA_TABS.inventar, 'nachkaufen', edit ? `<button class="btn primary" data-action="new-item" data-kind="verbrauch">${icon('plus')} Verbrauchsmaterial</button>` : '',
    { sub: low.length ? `${plural(low.length, 'Material ist', 'Materialien sind')} knapp oder leer` : 'Material, das knapp oder leer ist' })}
    ${low.length ? `<ul class="rows card-rows">${low.map(row).join('')}</ul>` : `<p class="empty">Nichts nachzukaufen.${all.length ? '' : ' Verbrauchsmaterial wie Gaffa oder Batterien bekommt einen Bestand und einen Mindestbestand. Wird es knapp, steht es hier.'}</p>`}
    ${rest.length ? `<h2>Genug da</h2><ul class="rows card-rows">${rest.map(row).join('')}</ul>` : ''}`;
}

// ---------- Detailseite ----------

function stockCard(item) {
  const st = stockStatus(item);
  const unit = item.unit || 'Stück';
  return `
    <section class="panel filled stock stock-${st}">
      <div class="stock-main">
        <span class="muted">Bestand</span>
        <span class="stock-amount">${amount(item)}</span>
        <span class="muted">${item.minStock !== null ? `Mindestbestand ${esc(amountText(item.minStock, item))}` : 'Kein Mindestbestand festgelegt'}</span>
        ${st !== 'ok' ? `<span>${stockPill(item)}</span>` : ''}
      </div>
      ${ctx.canEdit() ? `<div class="stock-actions">
        <button class="btn icon-only" data-action="stock-change" data-id="${esc(item.id)}" data-change-by="-1" title="1 ${esc(unit)} entnommen" aria-label="1 entnommen" ${item.quantity ? '' : 'disabled'}>−1</button>
        <button class="btn icon-only" data-action="stock-change" data-id="${esc(item.id)}" data-change-by="1" title="1 ${esc(unit)} dazu" aria-label="1 dazu">+1</button>
        <button class="btn" data-action="stock-book" data-id="${esc(item.id)}">Buchen …</button>
      </div>` : ''}
    </section>`;
}

function setContents(item, place) {
  const contents = place.contents(item.id);
  const edit = ctx.canEdit();
  return box(`Inhalt <span class="count">${contents.length}</span>`, contents.length ? `<ul class="rows">${contents.map((c) => `
      <li><a class="row-link" href="#/inventar/${esc(c.id)}">
        ${thumbHtml(c, 'small')}
        <span class="row-main"><strong>${esc(c.name)}</strong>
          ${c.locationDetail || c.inventoryNumber ? `<span class="sub">${esc([c.locationDetail, c.inventoryNumber].filter(Boolean).join(', '))}</span>` : ''}</span>
        <span class="row-side">${itemSide(c, place, { inventoryNumber: false })}</span>
      </a></li>`).join('')}</ul>`
    : `<p class="panel-empty">Noch leer.${edit ? ' Leg neue Teile an oder lege vorhandene Geräte hinein.' : ''}</p>`,
  { more: edit ? `
        <button class="btn small" data-action="add-to-set" data-id="${esc(item.id)}">Vorhandene hineinlegen …</button>
        <button class="btn small soft" data-action="new-item" data-set="${esc(item.id)}">${icon('plus')} Neues Teil</button>` : '' });
}

/** Alles zu einem Eintrag, in Kästen: für die ganze Seite und die Tafel neben der Liste. */
async function itemParts(id) {
  const [item, items, locations, events, articles] = await Promise.all([
    svc().getItem(id), svc().listItems(), svc().listLocations(), svc().listEvents(), svc().listArticles(),
  ]);
  const place = placeIndex(items, locations);
  const edit = ctx.canEdit();
  const history = edit ? await svc().listHistory({ entityId: id, limit: 30 }) : null;
  const usedIn = events.filter((e) => e.items.some((x) => x.itemId === id)).slice(0, 10);
  const guides = articles.filter((a) => a.itemIds.includes(id) || (item.setId && a.itemIds.includes(item.setId)));
  const more = (action, text, attrs = '') => (edit ? `<button class="more" data-action="${action}" data-id="${esc(item.id)}" ${attrs}>${text}</button>` : '');
  // Leere Angaben weglassen, damit die Seite auf dem Handy kurz bleibt.
  const field = (label, value, cls = '') => (value ? `<dt>${label}</dt><dd class="${cls}">${value}</dd>` : '');
  const photos = item.images?.length ?? 0;
  const homeless = !place.locationIdOf(item) && !place.setOf(item);
  return {
    item, place,
    where: `
    <section class="panel filled where">
      <span class="where-label">${icon('pin')} ${item.kind === 'set' ? 'Das Set steht hier' : 'Gehört hierhin'}</span>
      <span class="where-path">${placeLinks(place, item)}${item.locationDetail ? `<span class="muted">, ${esc(item.locationDetail)}</span>` : ''}</span>
      ${homeless && edit ? `<button class="btn small" data-action="edit-item" data-id="${esc(item.id)}">Lagerort festlegen</button>` : ''}
    </section>`,
    stock: item.kind === 'verbrauch' ? stockCard(item) : '',
    details: `
    <section class="panel filled">
      <dl class="details lined">
        ${item.kind === 'geraet' ? field('Anzahl', String(item.quantity)) : ''}
        ${field('Kategorie', esc(item.category))}
        ${field('Zustand', item.condition === 'ok' ? CONDITION_LABEL.ok : `<span class="pill pill-${esc(item.condition)}">${esc(CONDITION_LABEL[item.condition])}</span>`)}
        ${field('Inventarnummer', esc(item.inventoryNumber) || (edit ? more('edit-item', 'Eintragen') : ''))}
        ${field('Hersteller', esc(item.manufacturer))}
        ${field('Modell', esc(item.model))}
        ${field('Seriennummer', esc(item.serialNumber))}
      </dl>
    </section>`,
    contents: item.kind === 'set' ? setContents(item, place) : '',
    notes: box('Notizen', item.notes ? `<p class="notes pre">${esc(item.notes)}</p>` : '<p class="panel-empty">Noch keine Notizen</p>', { more: more('edit-notes', item.notes ? 'Bearbeiten' : 'Notiz schreiben') }),
    photos: box('Fotos', photos ? `<div class="photos">${item.images.map((img, n) => `
      <button class="photo" data-action="show-photo" data-item="${esc(item.id)}" data-index="${n}" aria-label="Foto ${n + 1} groß anzeigen">
        <img data-image="${esc(img.id)}" data-variant="thumb" alt="Foto ${n + 1} von ${esc(item.name)}" loading="lazy">
      </button>`).join('')}</div>
      <p class="panel-foot muted">Nur in der App gespeichert, nicht im Excel-Export und nicht in der Sicherung als Datei.</p>`
      : '<p class="panel-empty">Noch keine Fotos</p>', { more: photos < MAX_IMAGES_PER_ITEM ? more('add-photo', 'Foto hinzufügen') : '' }),
    guides: box('Anleitungen', guides.length ? `<ul class="rows">${guides.map((a) => articleRow(a, a.itemIds.includes(id) ? '' : `zum Set ${place.setOf(item)?.name ?? ''}`)).join('')}</ul>` : '<p class="panel-empty">Noch keine Anleitung dazu</p>',
      { more: more('new-article', 'Anleitung schreiben', `data-item="${esc(item.id)}"`) }),
    events: box('Veranstaltungen', usedIn.length ? `<ul class="rows">${usedIn.map((e) => {
      const entry = e.items.find((x) => x.itemId === id);
      const done = Boolean(e.returnCheck.completedAt) || entry.status !== 'offen';
      const used = entry.kind === 'verbrauch' && entry.returned !== null ? `, ${amountText(Math.max(0, entry.quantity - entry.returned), entry)} verbraucht` : '';
      return `<li><a class="row-link" href="#/veranstaltungen/${esc(e.id)}/rueckkontrolle">
          <span class="row-main"><strong>${esc(e.title)}</strong><span class="sub">${esc(fmtDate(e.date))}, ${esc(`${amountText(entry.quantity, entry)} mitgenommen${used}`)}</span></span>
          ${done && entry.kind !== 'verbrauch' ? `<span class="pill pill-${esc(entry.status)}">${esc(RETURN_STATUS_LABEL[entry.status])}</span>` : ''}
        </a></li>`;
    }).join('')}</ul>` : '<p class="panel-empty">Bisher bei keiner eingeplant</p>'),
    history: box('Verlauf', history ? `${historyHtml(history.slice(0, 5), { withEntity: false })}
      ${history.length > 5 ? `<details class="more-history"><summary>Ältere Einträge anzeigen (${history.length - 5}${history.length >= 30 ? '+' : ''})</summary>${historyHtml(history.slice(5), { withEntity: false })}</details>` : ''}` : loginHint('Um den Verlauf zu sehen,')),
  };
}

const kindText = (item) => [item.kind !== 'geraet' ? KIND_LABEL[item.kind] : '', changedBy(item)].filter(Boolean).join('. ');

/** Tafel rechts neben der Liste. */
async function itemPanel(id) {
  const p = await itemParts(id);
  return `
    <aside class="side-panel" aria-label="${esc(p.item.name)}">
      <div class="sp-head">
        <div><h2>${esc(p.item.name)}</h2><p class="muted">${kindText(p.item)}</p></div>
        <button class="icon-btn small" data-action="peek-close" title="Schließen" aria-label="Schließen">${icon('x')}</button>
      </div>
      <div class="sp-actions">
        ${ctx.canEdit() ? `<button class="btn primary" data-action="edit-item" data-id="${esc(id)}">${icon('pencil')} Bearbeiten</button>` : ''}
        <a class="btn" href="#/inventar/${esc(id)}">Ganze Seite</a>
      </div>
      ${p.where}${p.stock}${p.details}${p.contents}${p.notes}${p.photos}${p.guides}${p.events}${p.history}
    </aside>`;
}

async function viewItem(id) {
  const p = await itemParts(id);
  const { item } = p;
  return `
    ${pageHead({
    title: item.name, sub: kindText(item), back: { href: '#/inventar', label: 'Inventar', always: true },
    actions: ctx.canEdit() ? `<button class="btn primary" data-action="edit-item" data-id="${esc(item.id)}">${icon('pencil')} Bearbeiten</button>` : '',
  })}
    <div class="cols">
      <div class="stack">${p.where}${p.stock}${p.contents}${p.notes}${p.photos}${p.events}</div>
      <div class="stack">${p.details}${p.guides}${p.history}</div>
    </div>`;
}

// ---------- Anlegen / Bearbeiten ----------

let dialogData = null; // { loc, sets } für die Ortsauswahl im offenen Dialog

function fillPlaceSelect(form, kind, selection) {
  const sets = kind === 'set' ? [] : dialogData.sets; // Sets liegen nie in Sets
  form.elements.place.innerHTML = placeOptions(dialogData.loc, sets, selection);
}

function applyKind(form, kind, { isNew }) {
  form.dataset.kind = kind;
  $('h2', form).textContent = isNew ? NEW_TITLE[kind] : `${DIALOG_TITLE[kind]} bearbeiten`;
  if (kind === 'set') form.elements.quantity.value = 1;
}

async function openItemDialog(id, preset = {}) {
  const [item, locations, items] = await Promise.all([
    id ? svc().getItem(id) : { quantity: 1, condition: 'ok', kind: 'geraet', ...preset },
    svc().listLocations(),
    svc().listItems(),
  ]);
  const dlg = $('#item-dialog');
  const form = $('form', dlg);
  form.reset();
  dialogData = { loc: locationIndex(locations), sets: items.filter((i) => i.kind === 'set' && i.id !== id) };
  $('#item-delete', dlg).hidden = !id;
  $('[name=condition]', form).innerHTML = CONDITIONS.map((c) => `<option value="${c}">${CONDITION_LABEL[c]}</option>`).join('');
  $('#categories').innerHTML = [...new Set(items.map((i) => i.category).filter(Boolean))].map((c) => `<option value="${esc(c)}">`).join('');
  for (const f of ['name', 'category', 'quantity', 'unit', 'minStock', 'locationDetail', 'inventoryNumber', 'manufacturer', 'model', 'serialNumber', 'condition', 'notes']) {
    form.elements[f].value = item[f] ?? '';
  }
  const kind = item.kind ?? 'geraet';
  for (const r of form.elements.kind) r.checked = r.value === kind;
  // Ein Set mit Inhalt bleibt ein Set (sonst wüssten die Teile nicht mehr, wo sie hingehören).
  const hasContents = Boolean(id) && items.some((i) => i.setId === id);
  for (const r of form.elements.kind) r.disabled = hasContents && r.value !== 'set';
  fillPlaceSelect(form, kind, item);
  applyKind(form, kind, { isNew: !id });
  dlg.dataset.id = id ?? '';
  dlg.dataset.version = item.version ?? '';
  dlg.showModal();
  form.elements.name.focus();
}

async function saveItem(event) {
  event.preventDefault();
  const dlg = $('#item-dialog');
  const input = Object.fromEntries(new FormData(event.target));
  const placeValue = input.place ?? '';
  delete input.place;
  input.setId = placeValue.startsWith('set:') ? placeValue.slice(4) : null;
  input.locationId = placeValue.startsWith('loc:') ? placeValue.slice(4) : null;
  input.quantity = Number(input.quantity);
  input.minStock = input.minStock === '' || input.minStock === undefined ? null : Number(input.minStock);
  try {
    if (dlg.dataset.id) {
      await svc().updateItem(dlg.dataset.id, input, Number(dlg.dataset.version));
    } else {
      const created = await svc().createItem(input);
      // Vom Lager oder vom Set aus angelegt? Dann dort bleiben.
      const stay = location.hash.startsWith('#/lager') || (input.setId && location.hash === `#/inventar/${input.setId}`);
      if (!stay) location.hash = `#/inventar/${created.id}`;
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
  const items = await svc().listItems();
  const contents = items.filter((i) => i.setId === dlg.dataset.id).length;
  const question = contents
    ? `Dieses Set löschen? Die ${contents} Teile darin bleiben erhalten und gehören danach dorthin, wo das Set stand. Das Set liegt danach 30 Tage im Papierkorb.`
    : 'Diesen Eintrag löschen? Er liegt danach 30 Tage im Papierkorb. Vergangene Veranstaltungen behalten ihren Eintrag.';
  if (!(await confirmDialog(question, 'Löschen', true))) return;
  try {
    const res = await svc().deleteItem(dlg.dataset.id, Number(dlg.dataset.version));
    await ctx.backend.images.purge(res.images);
    dlg.close();
    const name = $('form', dlg).elements.name?.value ?? '';
    const back = location.hash;
    trashToast(svc(), name, res.trashId ?? dlg.dataset.id, { onRestore: () => { if (back.startsWith('#/inventar/')) location.hash = back; } });
    if (location.hash.startsWith('#/inventar/')) location.hash = '#/inventar';
  } catch (err) { dlg.close(); ctx.handleError(err); }
}

// ---------- Bestand buchen ----------

async function openStockDialog(id) {
  const item = await svc().getItem(id);
  const dlg = $('#stock-dialog');
  const form = $('form', dlg);
  form.reset();
  form.dataset.mode = 'take';
  $('h2', dlg).textContent = `Bestand: ${item.name}`;
  $('#stock-current', dlg).textContent = `Jetzt da: ${amountText(item.quantity, item)}${item.minStock !== null ? `, Mindestbestand ${amountText(item.minStock, item)}` : ''}`;
  dlg.dataset.id = id;
  dlg.showModal();
  form.elements.amount.focus();
}

async function submitStock(e) {
  e.preventDefault();
  const dlg = $('#stock-dialog');
  const f = e.target.elements;
  const n = Number(f.amount.value);
  const mode = f.mode.value;
  const input = mode === 'count' ? { counted: n } : { change: mode === 'take' ? -n : n };
  try {
    const item = await svc().adjustStock(dlg.dataset.id, { ...input, note: f.note.value });
    dlg.close();
    toast(`Gebucht. Jetzt da: ${amountText(item.quantity, item)}`);
  } catch (err) { ctx.handleError(err); }
}

// ---------- Vorhandene Einträge in ein Set legen ----------

async function openAddToSetDialog(setId) {
  const [items, locations] = await Promise.all([svc().listItems(), svc().listLocations()]);
  const place = placeIndex(items, locations);
  const set = place.get(setId);
  const candidates = items.filter((i) => i.kind !== 'set' && i.setId !== setId);
  if (!candidates.length) return toast('Es gibt keine weiteren Einträge, die in das Set passen.', 'error');
  const dlg = $('#set-add-dialog');
  $('h2', dlg).textContent = `In „${set.name}“ legen`;
  $('#set-add-filter', dlg).value = '';
  const groups = groupBy(candidates, (i) => i.category || 'Ohne Kategorie');
  $('#set-add-items', dlg).innerHTML = [...groups].map(([cat, list]) => `
    <fieldset>
      <legend>${esc(cat)}</legend>
      ${list.map((i) => `<label class="check-option" data-filter="${esc(`${i.name} ${i.inventoryNumber} ${place.path(i)}`.toLowerCase())}">
        <input type="checkbox" name="itemIds" value="${esc(i.id)}"> ${esc(i.name)}
        <span class="muted">${esc(amountText(i.quantity, i))}${place.path(i) ? `, ${esc(place.path(i))}` : ''}</span></label>`).join('')}
    </fieldset>`).join('');
  dlg.dataset.set = setId;
  dlg.showModal();
}

async function submitAddToSet(e) {
  e.preventDefault();
  const dlg = $('#set-add-dialog');
  const itemIds = new FormData(e.target).getAll('itemIds');
  if (!itemIds.length) return toast('Bitte mindestens einen Eintrag auswählen.', 'error');
  try {
    const res = await svc().addToSet(dlg.dataset.set, itemIds);
    dlg.close();
    toast(res.moved === 1 ? '1 Eintrag hineingelegt.' : `${res.moved} Einträge hineingelegt.`);
  } catch (err) { ctx.handleError(err); }
}

/** Blendet in einer Checkbox-Liste alles aus, was nicht zum Filter passt. */
export function filterCheckList(root, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  for (const label of $$('[data-filter]', root)) {
    label.hidden = !words.every((w) => label.dataset.filter.includes(w));
  }
  for (const fs of $$('fieldset', root)) fs.hidden = $$('[data-filter]', fs).every((l) => l.hidden);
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
  offerDraft(dlg, { id, read: () => ({ notes: ta.value }), write: (v) => { ta.value = v.notes ?? ''; } });
  dlg.showModal();
  ta.focus();
}

async function saveNotes(e) {
  e.preventDefault();
  const dlg = $('#notes-dialog');
  try {
    await svc().updateItem(dlg.dataset.id, { notes: $('textarea', dlg).value }, Number(dlg.dataset.version));
    clearDraft(dlg);
    dlg.close();
    toast('Notizen gespeichert.');
  } catch (err) {
    if (err.status === 409) { dlg.close(); err.message += ` ${DRAFT_KEPT}`; }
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
  $('#photo-caption', dlg).textContent = `${item.name}, Foto ${index + 1} von ${item.images.length}${img.createdBy ? `, von ${img.createdBy.name}` : ''}`;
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
  // Handy: Art/Kategorie/Lagerort aufklappen (am Computer stehen sie immer da).
  'toggle-filters': () => { state.filtersOpen = !state.filtersOpen; ctx.render(); },
  'new-item': (el) => {
    const preset = el.dataset.kind ? { kind: el.dataset.kind } : {};
    if (el.dataset.location) preset.locationId = el.dataset.location;
    if (el.dataset.set) preset.setId = el.dataset.set;
    // In der gefilterten Liste „Verbrauchsmaterial“ gleich die passende Art vorschlagen.
    if (!el.dataset.location && !el.dataset.set && !el.dataset.kind && state.kind) preset.kind = state.kind;
    return openItemDialog(null, preset);
  },
  'edit-item': (el) => openItemDialog(el.dataset.id),
  'export-excel': exportExcel,
  'edit-notes': (el) => openNotesDialog(el.dataset.id),
  'add-photo': (el) => choosePhotos(el.dataset.id),
  'show-photo': (el) => showPhoto(el.dataset.item, Number(el.dataset.index)),
  'photo-prev': () => { const d = $('#photo-dialog'); return showPhoto(d.dataset.item, Number(d.dataset.index) - 1); },
  'photo-next': () => { const d = $('#photo-dialog'); return showPhoto(d.dataset.item, Number(d.dataset.index) + 1); },
  'photo-delete': deletePhoto,
  'stock-change': async (el) => {
    const item = await svc().adjustStock(el.dataset.id, { change: Number(el.dataset.changeBy) });
    toast(`Jetzt da: ${amountText(item.quantity, item)}`);
  },
  'stock-book': (el) => openStockDialog(el.dataset.id),
  'add-to-set': (el) => openAddToSetDialog(el.dataset.id),
  'show-restock': () => { location.hash = '#/nachkaufen'; },
  'broken-filter': () => { state.broken = !state.broken; ctx.render(); },
  // Großer Bildschirm: Einzelheiten rechts neben der Liste (Strg/Cmd-Klick öffnet weiter die Seite).
  'peek-item': (el, event) => {
    if (!WIDE.matches || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    state.selected = state.selected === el.dataset.id ? null : el.dataset.id;
    ctx.render();
  },
  'peek-close': () => { state.selected = null; ctx.render(); },
});

registerChanges({
  'kind-filter': (el) => { state.kind = el.value; ctx.render(); },
  'category-filter': (el) => { state.category = el.value; ctx.render(); },
  'location-filter': (el) => { state.locationId = el.value; ctx.render(); },
  'inventory-search': (el) => {
    state.search = el.value;
    const pos = el.selectionStart;
    ctx.render().then(() => { const s = $('#search'); s?.focus(); s?.setSelectionRange(pos, pos); });
  },
  'item-kind': (el) => {
    const form = el.form;
    const value = form.elements.place.value;
    const selection = value.startsWith('set:') ? { setId: value.slice(4) } : { locationId: value.slice(4) || null };
    fillPlaceSelect(form, el.value, el.value === 'set' && selection.setId ? {} : selection);
    applyKind(form, el.value, { isNew: !$('#item-dialog').dataset.id });
  },
  'stock-mode': (el) => { el.form.dataset.mode = el.value; el.form.elements.amount.focus(); },
  'set-add-filter': (el) => filterCheckList($('#set-add-items'), el.value),
});
