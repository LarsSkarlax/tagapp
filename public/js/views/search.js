// Suche: Wo ist was, und wo gehört es hin?
// Findet Geräte, Material, Sets, Lagerorte und Anleitungen.
// Das Suchfeld steht auf der Startseite (views/home.js); getippt wird hier ausgewertet.

import { $, esc, registerChanges, plural, icon, box } from '../ui.js';
import { thumbHtml } from '../images.js';
import { itemMatches, itemSide } from './inventory.js';
import { articleMatches, articleRow } from './knowledge.js';

export const searchState = { query: '' };
let ctx;

export function initSearch(context) { ctx = context; }

/** Das große Suchfeld. */
export const searchField = () => `
  <label class="search-field">
    ${icon('search')}
    <input type="search" id="global-search" data-input="global-search" placeholder="Gerät, Box, Veranstaltung oder Befehl" aria-label="Suchen" value="${esc(searchState.query)}" enterkeyhint="search" autocomplete="off">
    <kbd class="d-only">Strg K</kbd>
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
    ${foundLocations.length ? box('Lagerorte', `<ul class="rows">${foundLocations.map((l) => `
      <li><a class="row-link" href="#/lager/${esc(l.id)}">
        <span class="row-ico">${icon('shelf')}</span>
        <span class="row-main"><strong>${esc(l.name)}</strong><span class="sub">${esc(loc.path(l.id))}</span></span>
        <span class="muted">${plural(items.filter((i) => place.locationIdOf(i) === l.id).length, 'Eintrag', 'Einträge')}</span>
      </a></li>`).join('')}</ul>`) : ''}
    ${foundItems.length ? box(`Inventar <span class="count">${foundItems.length}</span>`, `<ul class="rows">${foundItems.map((i) => `
      <li><a class="row-link" href="#/inventar/${esc(i.id)}">
        ${thumbHtml(i)}
        <span class="row-main">
          <strong>${esc(i.name)}</strong>
          <span class="where-inline">${icon('pin')} ${place.path(i) ? esc(place.path(i)) : '<span class="muted">kein Lagerort</span>'}${i.locationDetail ? `, ${esc(i.locationDetail)}` : ''}</span>
          ${[i.manufacturer, i.model, i.inventoryNumber].some(Boolean) ? `<span class="sub">${esc([i.manufacturer, i.model, i.inventoryNumber].filter(Boolean).join(', '))}</span>` : ''}
        </span>
        <span class="row-side">${itemSide(i, place, { inventoryNumber: false })}</span>
      </a></li>`).join('')}</ul>`) : ''}
    ${foundArticles.length ? box('Wissen', `<ul class="rows">${foundArticles.map((a) => articleRow(a, a.body.replace(/[#*`>-]/g, '').slice(0, 110))).join('')}</ul>`) : ''}`;
}

registerChanges({
  'global-search': (el) => {
    searchState.query = el.value;
    const pos = el.selectionStart;
    ctx.render().then(() => { const s = $('#global-search'); s?.focus(); s?.setSelectionRange(pos, pos); });
  },
});
