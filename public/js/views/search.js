// Bereich „Suche“: Wo ist was – und wo gehört es hin?

import { CONDITION_LABEL, locationIndex } from '../../shared/inventory.js';
import { $, esc, registerChanges } from '../ui.js';
import { thumbHtml } from '../images.js';
import { itemMatches } from './inventory.js';

const state = { query: '' };
let ctx;
const svc = () => ctx.backend.service;

export function initSearch(context) { ctx = context; }

export async function viewSearch() {
  const [items, locations] = await Promise.all([svc().listItems(), svc().listLocations()]);
  const loc = locationIndex(locations);
  const q = state.query.trim();

  let results = '';
  if (q) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const foundItems = items.filter((i) => itemMatches(i, q, loc)).slice(0, 100);
    const foundLocations = locations.filter((l) => words.every((w) => loc.path(l.id).toLowerCase().includes(w))).slice(0, 20);
    results = `
      ${foundLocations.length ? `<h3>Lagerorte</h3><ul class="list">${foundLocations.map((l) => `
        <li><a class="card item" href="#/lager/${esc(l.id)}">
          <div class="item-main"><strong>${esc(l.name)}</strong><span class="muted">${esc(loc.path(l.id))}</span></div>
          <span class="muted small">${(items.filter((i) => i.locationId === l.id)).length} Geräte</span>
        </a></li>`).join('')}</ul>` : ''}
      ${foundItems.length ? `<h3>Geräte (${foundItems.length})</h3><ul class="list">${foundItems.map((i) => `
        <li><a class="card item result" href="#/inventar/${esc(i.id)}">
          ${thumbHtml(i, 'large')}
          <div class="item-main">
            <strong>${esc(i.name)}</strong>
            <span class="where-inline">📍 ${i.locationId ? esc(loc.path(i.locationId)) : '<span class="muted">kein Lagerort</span>'}${i.locationDetail ? ` · ${esc(i.locationDetail)}` : ''}</span>
            ${[i.manufacturer, i.model, i.inventoryNumber].some(Boolean) ? `<span class="muted small">${esc([i.manufacturer, i.model, i.inventoryNumber].filter(Boolean).join(' · '))}</span>` : ''}
          </div>
          <div class="item-side">
            ${i.condition !== 'ok' ? `<span class="pill pill-${esc(i.condition)}">${esc(CONDITION_LABEL[i.condition])}</span>` : ''}
            <span class="qty">${i.quantity}×</span>
          </div>
        </a></li>`).join('')}</ul>` : ''}
      ${!foundItems.length && !foundLocations.length ? '<p class="empty">Nichts gefunden.</p>' : ''}`;
  } else {
    const top = loc.children(null);
    results = top.length ? `
      <h3>Lager</h3>
      <div class="grid">${top.map((l) => `<a class="card tile" href="#/lager/${esc(l.id)}"><strong>${esc(l.name)}</strong><span class="muted small">${loc.children(l.id).length} Boxen/Fächer</span></a>`).join('')}</div>`
      : '<p class="empty">Gib z. B. „XLR“, „Funk“ oder eine Inventarnummer ein.</p>';
  }

  return `
    <h1>Suche</h1>
    <p class="muted small">Finde jedes Gerät und sieh sofort, wo es hingehört.</p>
    <input type="search" id="global-search" class="big-search" data-input="global-search" placeholder="Was suchst du? (Name, Hersteller, Nummer, Box …)" value="${esc(state.query)}" autofocus>
    <div id="search-results">${results}</div>`;
}

registerChanges({
  'global-search': (el) => {
    state.query = el.value;
    const pos = el.selectionStart;
    ctx.render().then(() => { const s = $('#global-search'); s?.focus(); s?.setSelectionRange(pos, pos); });
  },
});
