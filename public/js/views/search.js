// Suche: Wo ist was – und wo gehört es hin?
// Findet Geräte, Material, Sets, Lagerorte und Anleitungen.
// Das Suchfeld steht auf der Startseite (views/home.js); getippt wird hier ausgewertet.

import { $, esc, registerChanges, plural, icon } from '../ui.js';
import { thumbHtml } from '../images.js';
import { itemMatches, itemSide } from './inventory.js';
import { articleMatches } from './knowledge.js';

export const searchState = { query: '' };
let ctx;

export function initSearch(context) { ctx = context; }

/** Das große Suchfeld. */
export const searchField = () => `
  <label class="search-field">
    ${icon('search')}
    <input type="search" id="global-search" data-input="global-search" placeholder="Suchen: Gerät, Nummer, Box, Anleitung …" aria-label="Suchen" value="${esc(searchState.query)}" enterkeyhint="search" autocomplete="off">
  </label>`;

/** Ergebnisliste für einen Suchbegriff. `data` = { items, locations, articles, place }. */
export function searchResults(q, { items, locations, articles, place }) {
  const loc = place.loc;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const foundItems = items.filter((i) => itemMatches(i, q, place)).slice(0, 100);
  const foundLocations = locations.filter((l) => words.every((w) => loc.path(l.id).toLowerCase().includes(w))).slice(0, 20);
  const foundArticles = articles.filter((a) => articleMatches(a, q)).slice(0, 20);
  if (!foundItems.length && !foundLocations.length && !foundArticles.length) {
    return `<p class="empty">Nichts gefunden für „${esc(q)}“.</p>`;
  }
  return `
    ${foundLocations.length ? `<h3>Lagerorte</h3><ul class="list">${foundLocations.map((l) => `
      <li><a class="card item" href="#/lager/${esc(l.id)}">
        <span class="thumb ph-icon">${icon('shelf')}</span>
        <div class="item-main"><strong>${esc(l.name)}</strong><span class="muted small">${esc(loc.path(l.id))}</span></div>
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
        <span class="thumb ph-icon">${icon('book')}</span>
        <div class="item-main"><strong>${esc(a.title)}</strong><span class="muted small">${esc(a.body.replace(/[#*`>-]/g, '').slice(0, 110))}</span></div>
        ${a.topic ? `<span class="pill pill-label">${esc(a.topic)}</span>` : ''}
      </a></li>`).join('')}</ul>` : ''}`;
}

registerChanges({
  'global-search': (el) => {
    searchState.query = el.value;
    const pos = el.selectionStart;
    ctx.render().then(() => { const s = $('#global-search'); s?.focus(); s?.setSelectionRange(pos, pos); });
  },
});
