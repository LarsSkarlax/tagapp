// Bereich „Suche“: Wo ist was – und wo gehört es hin?
// Findet Geräte, Material, Sets, Lagerorte und Anleitungen.

import { placeIndex } from '../../shared/inventory.js';
import { $, esc, registerChanges, plural } from '../ui.js';
import { thumbHtml } from '../images.js';
import { itemMatches, itemSide, restockNotice } from './inventory.js';
import { articleMatches } from './knowledge.js';

const state = { query: '' };
let ctx;
const svc = () => ctx.backend.service;

export function initSearch(context) { ctx = context; }

export async function viewSearch() {
  const [items, locations, articles] = await Promise.all([svc().listItems(), svc().listLocations(), svc().listArticles()]);
  const place = placeIndex(items, locations);
  const loc = place.loc;
  const q = state.query.trim();

  let results = '';
  if (q) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const foundItems = items.filter((i) => itemMatches(i, q, place)).slice(0, 100);
    const foundLocations = locations.filter((l) => words.every((w) => loc.path(l.id).toLowerCase().includes(w))).slice(0, 20);
    const foundArticles = articles.filter((a) => articleMatches(a, q)).slice(0, 20);
    results = `
      ${foundLocations.length ? `<h3>Lagerorte</h3><ul class="list">${foundLocations.map((l) => `
        <li><a class="card item" href="#/lager/${esc(l.id)}">
          <div class="item-main"><strong>${esc(l.name)}</strong><span class="muted">${esc(loc.path(l.id))}</span></div>
          <span class="muted small">${plural(items.filter((i) => place.locationIdOf(i) === l.id).length, 'Eintrag', 'Einträge')}</span>
        </a></li>`).join('')}</ul>` : ''}
      ${foundItems.length ? `<h3>Inventar (${foundItems.length})</h3><ul class="list">${foundItems.map((i) => `
        <li><a class="card item result" href="#/inventar/${esc(i.id)}">
          ${thumbHtml(i, 'large')}
          <div class="item-main">
            <strong>${i.kind === 'set' ? '🧳 ' : ''}${esc(i.name)}</strong>
            <span class="where-inline">📍 ${place.path(i) ? esc(place.path(i)) : '<span class="muted">kein Lagerort</span>'}${i.locationDetail ? ` · ${esc(i.locationDetail)}` : ''}</span>
            ${[i.manufacturer, i.model, i.inventoryNumber].some(Boolean) ? `<span class="muted small">${esc([i.manufacturer, i.model, i.inventoryNumber].filter(Boolean).join(' · '))}</span>` : ''}
          </div>
          <div class="item-side">${itemSide(i, place, { inventoryNumber: false })}</div>
        </a></li>`).join('')}</ul>` : ''}
      ${foundArticles.length ? `<h3>Wissen</h3><ul class="list">${foundArticles.map((a) => `
        <li><a class="card item" href="#/wissen/${esc(a.id)}">
          <div class="item-main"><strong>📖 ${esc(a.title)}</strong><span class="muted small">${esc(a.body.replace(/[#*`>-]/g, '').slice(0, 110))}</span></div>
          ${a.topic ? `<span class="pill pill-label">${esc(a.topic)}</span>` : ''}
        </a></li>`).join('')}</ul>` : ''}
      ${!foundItems.length && !foundLocations.length && !foundArticles.length ? '<p class="empty">Nichts gefunden.</p>' : ''}`;
  } else {
    const top = loc.children(null);
    const sets = place.sets();
    results = `
      ${restockNotice(items)}
      ${top.length ? `
        <h3>Lager</h3>
        <div class="grid">${top.map((l) => `<a class="card tile" href="#/lager/${esc(l.id)}"><strong>${esc(l.name)}</strong><span class="muted small">${loc.children(l.id).length} Boxen/Fächer</span></a>`).join('')}</div>` : ''}
      ${sets.length ? `
        <h3>Sets / Cases</h3>
        <div class="grid">${sets.map((s) => `<a class="card tile" href="#/inventar/${esc(s.id)}"><strong>🧳 ${esc(s.name)}</strong><span class="muted small">${plural(place.contents(s.id).length, 'Teil', 'Teile')}${s.locationId ? ` · ${esc(loc.path(s.locationId))}` : ''}</span></a>`).join('')}</div>` : ''}
      ${!top.length && !sets.length ? '<p class="empty">Gib z. B. „XLR“, „Funk“ oder eine Inventarnummer ein.</p>' : ''}`;
  }

  return `
    <h1>Suche</h1>
    <p class="muted small">Finde jedes Gerät und sieh sofort, wo es hingehört.</p>
    <input type="search" id="global-search" class="big-search" data-input="global-search" placeholder="Was suchst du? (Name, Hersteller, Nummer, Box, Anleitung …)" value="${esc(state.query)}" autofocus>
    <div id="search-results">${results}</div>`;
}

registerChanges({
  'global-search': (el) => {
    state.query = el.value;
    const pos = el.selectionStart;
    ctx.render().then(() => { const s = $('#global-search'); s?.focus(); s?.setSelectionRange(pos, pos); });
  },
});
