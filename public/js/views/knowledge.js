// Bereich „Wissen“: Anleitungen und Tipps der AG, z. B. „Mischpult einschalten“
// oder „Funkstrecken koppeln“. Jede Anleitung kann mit Geräten/Sets verknüpft
// werden und erscheint dann auch auf deren Seite.

import { SUGGESTED_TEAMS, placeIndex } from '../../shared/inventory.js';
import { renderMarkdown } from '../markdown.js';
import { thumbHtml } from '../images.js';
import {
  $, $$, esc, toast, confirmDialog, registerActions, registerChanges, groupBy, changedBy, historyHtml, loginHint, plural,
} from '../ui.js';
import { filterCheckList } from './inventory.js';

const state = { search: '', topic: '' };
let ctx; // { backend, render, handleError, canEdit }
const svc = () => ctx.backend.service;

export function initKnowledge(context) {
  ctx = context;
  $('#article-form').addEventListener('submit', saveArticle);
  $('#article-delete').addEventListener('click', deleteArticle);
}

/** Passt eine Anleitung zum Suchbegriff? */
export function articleMatches(article, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = [article.title, article.topic, article.body].join(' ').toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** Erste Zeilen als Vorschau, ohne Formatierungszeichen. */
const excerpt = (body) => body.replace(/```[\s\S]*?```/g, ' ').replace(/[#*`>]|^\s*[-•]\s|^\s*\d+[.)]\s/gm, '').replace(/\s+/g, ' ').trim().slice(0, 140);

// ---------- Liste ----------

export async function viewKnowledge(id) {
  if (id) return viewArticle(id);
  const articles = await svc().listArticles();
  const topics = [...new Set(articles.map((a) => a.topic).filter(Boolean))];
  const shown = articles.filter((a) => (!state.topic || a.topic === state.topic) && articleMatches(a, state.search));
  const groups = groupBy(shown, (a) => a.topic || 'Allgemein');
  return `
    <div class="toolbar">
      <h1>Wissen</h1>
      ${ctx.canEdit() ? '<button class="btn primary" data-action="new-article">+ Anleitung</button>' : ''}
    </div>
    <p class="muted small">Anleitungen und Tipps der AG: Wie wird das Pult eingeschaltet? Welche Szene für die Aula? Was tun, wenn der Beamer nicht will?</p>
    ${ctx.canEdit() ? '' : loginHint('Um Anleitungen zu schreiben,')}
    ${articles.length ? `
      <div class="filters">
        <input type="search" id="knowledge-search" data-input="knowledge-search" placeholder="In Anleitungen suchen …" value="${esc(state.search)}">
      </div>
      ${topics.length ? `<div class="chips">
        <button class="chip ${state.topic ? '' : 'on'}" data-action="knowledge-topic" data-topic="">Alle</button>
        ${topics.map((t) => `<button class="chip ${t === state.topic ? 'on' : ''}" data-action="knowledge-topic" data-topic="${esc(t)}">${esc(t)}</button>`).join('')}
      </div>` : ''}` : ''}
    ${!articles.length ? `<p class="empty">Noch keine Anleitungen.${ctx.canEdit() ? ' Schreib die erste, z. B. „Mischpult einschalten“ oder „Funkstrecken koppeln“.' : ''}</p>`
      : !shown.length ? '<p class="empty">Nichts gefunden.</p>'
        : [...groups].map(([topic, list]) => `
          <h3>${esc(topic)}</h3>
          <ul class="list">${list.map((a) => `
            <li><a class="card item" href="#/wissen/${esc(a.id)}">
              <div class="item-main">
                <strong>📖 ${esc(a.title)}</strong>
                ${a.body ? `<span class="muted small">${esc(excerpt(a.body))}</span>` : ''}
              </div>
              ${a.itemIds.length ? `<span class="muted small">${plural(a.itemIds.length, 'Gerät', 'Geräte')}</span>` : ''}
            </a></li>`).join('')}
          </ul>`).join('')}`;
}

// ---------- Eine Anleitung ----------

async function viewArticle(id) {
  const [article, items, locations] = await Promise.all([svc().getArticle(id), svc().listItems(), svc().listLocations()]);
  const place = placeIndex(items, locations);
  const linked = article.itemIds.map((x) => place.get(x)).filter(Boolean);
  const history = ctx.canEdit() ? await svc().listHistory({ entityId: id, limit: 20 }) : null;
  return `
    <p><a href="#/wissen">← Wissen</a></p>
    <div class="toolbar">
      <div>
        <h1>${esc(article.title)}</h1>
        <p class="muted small">${article.topic ? `<span class="pill pill-label">${esc(article.topic)}</span> ` : ''}${changedBy(article)}</p>
      </div>
      ${ctx.canEdit() ? `<button class="btn primary" data-action="edit-article" data-id="${esc(id)}">Bearbeiten</button>` : ''}
    </div>
    <article class="card pad prose">${article.body ? renderMarkdown(article.body) : '<p class="muted">Noch kein Text.</p>'}</article>
    ${linked.length ? `
      <h2>Geräte dazu</h2>
      <ul class="list">${linked.map((i) => `
        <li><a class="card item compact" href="#/inventar/${esc(i.id)}">
          ${thumbHtml(i, 'small')}
          <div class="item-main">
            <strong>${i.kind === 'set' ? '🧳 ' : ''}${esc(i.name)}</strong>
            <span class="where-inline small">📍 ${place.path(i) ? esc(place.path(i)) : '<span class="muted">kein Lagerort</span>'}</span>
          </div>
        </a></li>`).join('')}
      </ul>` : ''}
    <h2>Verlauf</h2>
    ${history ? historyHtml(history, { withEntity: false }) : loginHint('Um den Verlauf zu sehen,')}`;
}

// ---------- Schreiben ----------

function updateItemCount() {
  const n = $$('#article-items [name=itemIds]:checked').length;
  $('#article-item-count').textContent = n ? `(${n})` : '';
}

async function openArticleDialog(id, preset = {}) {
  const [article, items, articles] = await Promise.all([
    id ? svc().getArticle(id) : { title: '', topic: state.topic, body: '', itemIds: [], ...preset },
    svc().listItems(),
    svc().listArticles(),
  ]);
  const dlg = $('#article-dialog');
  const form = $('form', dlg);
  form.reset();
  $('h2', dlg).textContent = id ? 'Anleitung bearbeiten' : 'Neue Anleitung';
  $('#article-delete', dlg).hidden = !id;
  for (const f of ['title', 'topic', 'body']) form.elements[f].value = article[f] ?? '';
  // Vorschläge für den Bereich: Team-Labels plus alles, was es schon gibt.
  let teams = [];
  try { teams = (await svc().listUsers()).flatMap((u) => u.teams ?? []); } catch { /* ohne Anmeldung egal */ }
  const topics = [...new Set([...SUGGESTED_TEAMS, ...teams, ...articles.map((a) => a.topic).filter(Boolean)])];
  $('#topics').innerHTML = topics.map((t) => `<option value="${esc(t)}">`).join('');
  const place = placeIndex(items, []);
  const selected = new Set(article.itemIds);
  const groups = groupBy(items, (i) => (i.kind === 'set' ? 'Sets / Cases' : i.category || 'Ohne Kategorie'));
  $('#article-items', dlg).innerHTML = [...groups].map(([cat, list]) => `
    <fieldset>
      <legend>${esc(cat)}</legend>
      ${list.map((i) => `<label class="check-option" data-filter="${esc(`${i.name} ${i.inventoryNumber} ${i.model} ${i.manufacturer}`.toLowerCase())}">
        <input type="checkbox" name="itemIds" value="${esc(i.id)}" data-change="article-item" ${selected.has(i.id) ? 'checked' : ''}>
        ${i.kind === 'set' ? '🧳 ' : ''}${esc(i.name)}${place.setOf(i) ? ` <span class="muted">in ${esc(place.setOf(i).name)}</span>` : ''}</label>`).join('')}
    </fieldset>`).join('') || '<p class="muted small">Noch keine Geräte im Inventar.</p>';
  $('#article-item-filter', dlg).value = '';
  updateItemCount();
  // Von einem Gerät aus gestartet? Dann die Verknüpfung gleich zeigen.
  $('details', form).open = Boolean(preset.itemIds?.length);
  dlg.dataset.id = id ?? '';
  dlg.dataset.version = article.version ?? '';
  dlg.showModal();
  form.elements.title.focus();
}

async function saveArticle(e) {
  e.preventDefault();
  const dlg = $('#article-dialog');
  const data = new FormData(e.target);
  const input = { title: data.get('title'), topic: data.get('topic'), body: data.get('body'), itemIds: data.getAll('itemIds') };
  try {
    if (dlg.dataset.id) {
      await svc().updateArticle(dlg.dataset.id, input, Number(dlg.dataset.version));
    } else {
      const created = await svc().createArticle(input);
      location.hash = `#/wissen/${created.id}`;
    }
    dlg.close();
    toast('Gespeichert.');
  } catch (err) {
    if (err.status === 409) dlg.close();
    ctx.handleError(err);
  }
}

async function deleteArticle() {
  const dlg = $('#article-dialog');
  if (!(await confirmDialog('Diese Anleitung wirklich löschen?', 'Löschen', true))) return;
  try {
    await svc().deleteArticle(dlg.dataset.id, Number(dlg.dataset.version));
    dlg.close();
    toast('Gelöscht.');
    location.hash = '#/wissen';
  } catch (err) { dlg.close(); ctx.handleError(err); }
}

registerActions({
  'new-article': (el) => openArticleDialog(null, el.dataset.item ? { itemIds: [el.dataset.item], topic: '' } : {}),
  'edit-article': (el) => openArticleDialog(el.dataset.id),
  'knowledge-topic': (el) => { state.topic = el.dataset.topic; ctx.render(); },
});

registerChanges({
  'knowledge-search': (el) => {
    state.search = el.value;
    const pos = el.selectionStart;
    ctx.render().then(() => { const s = $('#knowledge-search'); s?.focus(); s?.setSelectionRange(pos, pos); });
  },
  'article-item-filter': (el) => filterCheckList($('#article-items'), el.value),
  'article-item': () => updateItemCount(),
});
