// Bereich „Wissen“: Anleitungen und Tipps der AG, z. B. „Mischpult einschalten“
// oder „Funkstrecken koppeln“. Jede Anleitung kann mit Geräten/Sets verknüpft
// werden und erscheint dann auch auf deren Seite. An Anleitungen lassen sich
// Dateien hängen (PDF-Handbücher, Bilder, Szenen-Dateien …). Die erste
// Anleitung „So funktioniert die App“ ist schon dabei (shared/guide.js).

import { SUGGESTED_TEAMS, MAX_ATTACHMENTS_PER_ARTICLE, attachmentInfo, placeIndex } from '../../shared/inventory.js';
import { GUIDE_ID } from '../../shared/guide.js';
import { renderMarkdown } from '../markdown.js';
import { thumbHtml } from '../images.js';
import { attachmentIcon, canPreview, fmtBytes } from '../attachments.js';
import {
  $, $$, esc, fmtDate, toast, confirmDialog, registerActions, registerChanges, groupBy, changedBy, historyHtml, loginHint, plural, trashToast, icon, box, pageHead,
} from '../ui.js';
import { offerDraft, clearDraft, DRAFT_KEPT } from '../drafts.js';
import { filterCheckList } from './inventory.js';

const state = { search: '', topic: '' };
let ctx; // { backend, render, handleError, canEdit }
const svc = () => ctx.backend.service;

export function initKnowledge(context) {
  ctx = context;
  $('#article-form').addEventListener('submit', saveArticle);
  $('#article-delete').addEventListener('click', deleteArticle);
  $('#attachment-input').addEventListener('change', (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    if (attachTarget) uploadFiles(attachTarget, files);
  });
  $('#attachment-dialog').addEventListener('close', () => { $('#attachment-dialog .file-frame').innerHTML = ''; });
  initDropZone();
}

/** Am Computer: Dateien einfach auf die Seite einer Anleitung ziehen. */
function initDropZone() {
  const articleId = () => {
    const [, page, id] = location.hash.split('/');
    return page === 'wissen' && id && ctx.canEdit() ? decodeURIComponent(id) : null;
  };
  const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
  let depth = 0;
  document.addEventListener('dragenter', (e) => {
    if (!hasFiles(e) || !articleId()) return;
    depth += 1;
    document.body.classList.add('dragging');
  });
  document.addEventListener('dragleave', () => {
    depth = Math.max(0, depth - 1);
    if (!depth) document.body.classList.remove('dragging');
  });
  document.addEventListener('dragover', (e) => { if (hasFiles(e) && articleId()) e.preventDefault(); });
  document.addEventListener('drop', (e) => {
    depth = 0;
    document.body.classList.remove('dragging');
    const id = articleId();
    if (!id || !hasFiles(e)) return;
    e.preventDefault();
    uploadFiles(id, [...e.dataTransfer.files]);
  });
}

/** Passt eine Anleitung zum Suchbegriff? */
export function articleMatches(article, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = [article.title, article.topic, article.body, ...(article.attachments ?? []).map((a) => a.name)].join(' ').toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** Erste Zeilen als Vorschau, ohne Formatierungszeichen. */
const excerpt = (body) => body.replace(/```[\s\S]*?```/g, ' ').replace(/[#*`>]|^\s*[-•]\s|^\s*\d+[.)]\s/gm, '').replace(/\s+/g, ' ').trim().replace(/^(.{0,150})\s.*$/, (all, start) => (all.length > 150 ? `${start} …` : all));

/** Eine Anleitung als Zeile (auch in der Suche und bei Geräten). */
export const articleRow = (a, sub = '') => `
  <li><a class="row-link" href="#/wissen/${esc(a.id)}">
    <span class="row-ico">${icon(a.id === GUIDE_ID ? 'help' : 'book')}</span>
    <span class="row-main"><strong>${esc(a.title)}</strong>${sub ? `<span class="sub">${esc(sub)}</span>` : ''}</span>
    ${a.attachments?.length || a.itemIds.length ? `<span class="row-side muted">${[
    a.attachments?.length ? `<span class="with-ico">${icon('clip')} ${plural(a.attachments.length, 'Datei', 'Dateien')}</span>` : '',
    a.itemIds.length ? `<span class="with-ico">${icon('box')} ${plural(a.itemIds.length, 'Gerät', 'Geräte')}</span>` : ''].join('')}</span>` : ''}
  </a></li>`;

// ---------- Liste ----------

export async function viewKnowledge(id) {
  if (id) return viewArticle(id);
  const articles = await svc().listArticles();
  const topics = [...new Set(articles.map((a) => a.topic).filter(Boolean))];
  // „Allgemein“ = Anleitungen ohne Thema; als Chip, sobald es sie neben Themen gibt.
  const NONE = '__allgemein';
  const hasNone = topics.length && articles.some((a) => !a.topic);
  const topicOk = (a) => !state.topic || (state.topic === NONE ? !a.topic : a.topic === state.topic);
  const shown = articles.filter((a) => topicOk(a) && articleMatches(a, state.search));
  const groups = groupBy(shown, (a) => a.topic || 'Allgemein');
  return `
    ${pageHead({ title: 'Wissen', sub: 'Anleitungen und Tipps der AG', actions: ctx.canEdit() ? `<button class="btn primary" data-action="new-article">${icon('plus')} Anleitung</button>` : '' })}
    ${ctx.canEdit() ? '' : loginHint('Um Anleitungen zu schreiben,')}
    ${ctx.canEdit() && !articles.some((a) => a.id === GUIDE_ID) ? '<p class="muted small">Die Anleitung zur App wurde gelöscht. <button class="link" data-action="restore-guide">Wieder hinzufügen</button></p>' : ''}
    ${articles.length ? `
      <div class="filters">
        <div class="search-field">${icon('search')}<input type="search" id="knowledge-search" data-input="knowledge-search" placeholder="In Anleitungen suchen" aria-label="In Anleitungen suchen" value="${esc(state.search)}"></div>
      </div>
      ${topics.length ? `<div class="chips">
        <button class="chip ${state.topic ? '' : 'on'}" data-action="knowledge-topic" data-topic="">Alle</button>
        ${topics.map((t) => `<button class="chip ${t === state.topic ? 'on' : ''}" data-action="knowledge-topic" data-topic="${esc(t)}">${esc(t)}</button>`).join('')}
        ${hasNone ? `<button class="chip ${state.topic === NONE ? 'on' : ''}" data-action="knowledge-topic" data-topic="${NONE}">Allgemein</button>` : ''}
      </div>` : ''}` : ''}
    ${!articles.length ? `<p class="empty">Noch keine Anleitungen.${ctx.canEdit() ? ' Schreib die erste, z. B. „Mischpult einschalten“ oder „Funkstrecken koppeln“.' : ''}</p>`
      : !shown.length ? '<p class="empty">Nichts gefunden.</p>'
        : [...groups].map(([topic, list]) => `
          <section class="group"><h2>${esc(topic)}</h2>
          <ul class="rows card-rows">${list.map((a) => articleRow(a, excerpt(a.body))).join('')}</ul></section>`).join('')}`;
}

// ---------- Eine Anleitung ----------

async function viewArticle(id) {
  const [article, items, locations] = await Promise.all([svc().getArticle(id), svc().listItems(), svc().listLocations()]);
  const place = placeIndex(items, locations);
  const linked = article.itemIds.map((x) => place.get(x)).filter(Boolean);
  const history = ctx.canEdit() ? await svc().listHistory({ entityId: id, limit: 20 }) : null;
  return `
    ${pageHead({
    title: article.title, back: { href: '#/wissen', label: 'Wissen', always: true },
    sub: [esc(article.topic), article.builtin && !article.updatedBy ? 'Mit der App mitgeliefert' : changedBy(article)].filter(Boolean).join('. '),
    actions: ctx.canEdit() ? `<button class="btn primary" data-action="edit-article" data-id="${esc(id)}">${icon('pencil')} Bearbeiten</button>` : '',
  })}
    <div class="cols article">
      <article class="prose">${article.body ? renderMarkdown(article.body) : '<p class="muted">Noch kein Text.</p>'}</article>
      <div class="stack">
        ${attachmentsHtml(article)}
        ${linked.length ? box('Geräte dazu', `<ul class="rows">${linked.map((i) => `
          <li><a class="row-link" href="#/inventar/${esc(i.id)}">
            ${thumbHtml(i, 'small')}
            <span class="row-main"><strong>${esc(i.name)}</strong><span class="sub">${esc(place.path(i) || 'kein Lagerort')}</span></span>
          </a></li>`).join('')}</ul>`) : ''}
        ${box('Verlauf', history ? historyHtml(history, { withEntity: false }) : loginHint('Um den Verlauf zu sehen,'))}
      </div>
    </div>`;
}

// ---------- Dateien ----------

function attachmentsHtml(article) {
  const list = article.attachments ?? [];
  const edit = ctx.canEdit();
  if (!list.length && !edit) return '';
  const full = list.length >= MAX_ATTACHMENTS_PER_ARTICLE;
  return box(`Dateien${list.length ? ` <span class="count">${list.length}</span>` : ''}`, `
    ${list.length ? `<ul class="rows attachments">${list.map((att) => `
      <li data-attachment-row="${esc(att.id)}">
        <span class="row-ico">${icon(attachmentIcon(att))}</span>
        <div class="row-main">
          <strong>${esc(att.name)}</strong>
          <span class="sub">${esc(fmtBytes(att.size))}${att.createdBy ? `, von ${esc(att.createdBy.name)}` : ''}, ${esc(fmtDate(att.createdAt))}<span class="missing-file" hidden>, Datei fehlt auf diesem Gerät</span></span>
          <div class="file-actions">
            ${canPreview(att) ? `<button class="btn small" data-action="show-attachment" data-article="${esc(article.id)}" data-id="${esc(att.id)}">Ansehen</button>`
      : attachmentInfo(att.name).kind === 'pdf' ? `<a class="btn small" data-attachment="${esc(att.id)}" data-name="${esc(att.name)}" target="_blank" rel="noopener">Öffnen</a>` : ''}
            <a class="btn small" data-attachment="${esc(att.id)}" data-name="${esc(att.name)}" data-download aria-label="${esc(att.name)} herunterladen">${icon('download')} Laden</a>
            ${edit ? `<button class="btn small danger icon-only" data-action="delete-attachment" data-article="${esc(article.id)}" data-id="${esc(att.id)}" title="Löschen" aria-label="${esc(att.name)} löschen">${icon('trash')}</button>` : ''}
          </div>
        </div>
      </li>`).join('')}
    </ul>` : ''}
    ${edit && !full ? `<p class="drop-hint muted">PDF-Handbücher, Fotos, Szenen-Dateien …${matchMedia('(pointer: fine)').matches ? ' Einfach hierher ziehen oder hinzufügen.' : ''} Bis zu ${MAX_ATTACHMENTS_PER_ARTICLE} Dateien, je höchstens 25 MB.</p>` : ''}`,
  { more: edit && !full ? `<button class="btn small" data-action="add-attachment" data-id="${esc(article.id)}">${icon('plus')} Datei</button>` : '' });
}

/** Nach dem Zeichnen: Links auf die Dateien mit der richtigen Adresse versehen. */
export async function hydrateAttachments(root, api) {
  await Promise.all([...root.querySelectorAll('a[data-attachment]')].map(async (a) => {
    const att = { id: a.dataset.attachment, name: a.dataset.name };
    const download = a.hasAttribute('data-download');
    const url = await api.url(att, { download }).catch(() => null);
    if (!url) {
      a.closest('[data-attachment-row]')?.querySelector('.missing-file')?.removeAttribute('hidden');
      a.setAttribute('aria-disabled', 'true');
      a.classList.add('disabled');
      return;
    }
    a.href = url;
    if (download) a.download = att.name;
  }));
}

let attachTarget = null;

async function uploadFiles(articleId, files) {
  if (!files.length) return;
  let done = 0;
  for (const file of files) {
    try {
      toast(files.length > 1 ? `Lade ${done + 1} von ${files.length} hoch: ${file.name} …` : `Lade „${file.name}“ hoch …`);
      await ctx.backend.attachments.add(articleId, file);
      done += 1;
    } catch (err) { ctx.handleError(err); }
  }
  if (done) toast(done === 1 ? 'Datei hinzugefügt.' : `${done} Dateien hinzugefügt.`);
  await ctx.render();
}

async function showAttachment(articleId, attId) {
  const article = await svc().getArticle(articleId);
  const att = article.attachments.find((a) => a.id === attId);
  if (!att) return;
  const api = ctx.backend.attachments;
  const [url, downloadUrl] = await Promise.all([api.url(att), api.url(att, { download: true })]);
  if (!url) { toast('Diese Datei liegt nicht auf diesem Gerät.', 'error'); return; }
  const dlg = $('#attachment-dialog');
  const frame = $('.file-frame', dlg);
  const { kind } = attachmentInfo(att.name);
  if (kind === 'pdf') frame.innerHTML = `<iframe src="${esc(url)}" title="${esc(att.name)}"></iframe>`;
  else if (kind === 'image') frame.innerHTML = `<img src="${esc(url)}" alt="${esc(att.name)}">`;
  else if (kind === 'audio') frame.innerHTML = `<audio src="${esc(url)}" controls></audio>`;
  else if (kind === 'video') frame.innerHTML = `<video src="${esc(url)}" controls playsinline></video>`;
  else if (kind === 'text') {
    frame.innerHTML = '<pre></pre>';
    $('pre', frame).textContent = await fetch(url).then((r) => r.text()).catch(() => 'Die Datei konnte nicht gelesen werden.');
  } else frame.innerHTML = '<p class="empty">Diese Datei kann die App nicht anzeigen. Bitte herunterladen.</p>';
  $('#attachment-caption', dlg).textContent = `${att.name}, ${fmtBytes(att.size)}`;
  $('#attachment-open', dlg).href = url;
  const dl = $('#attachment-download', dlg);
  dl.href = downloadUrl;
  dl.download = att.name;
  dlg.showModal();
}

async function deleteAttachment(articleId, attId) {
  const article = await svc().getArticle(articleId);
  const att = article.attachments.find((a) => a.id === attId);
  if (!att || !(await confirmDialog(`„${att.name}“ wirklich löschen?`, 'Löschen', true))) return;
  await ctx.backend.attachments.remove(articleId, attId);
  toast('Datei gelöscht.');
}

// ---------- Schreiben ----------

function updateItemCount() {
  const n = $$('#article-items [name=itemIds]:checked').length;
  $('#article-item-count').textContent = n ? `(${n})` : '';
}

async function openArticleDialog(id, preset = {}) {
  const [article, items, articles] = await Promise.all([
    id ? svc().getArticle(id) : { title: '', topic: state.topic === '__allgemein' ? '' : state.topic, body: '', itemIds: [], ...preset },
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
        ${esc(i.name)}${place.setOf(i) ? ` <span class="muted">in ${esc(place.setOf(i).name)}</span>` : ''}</label>`).join('')}
    </fieldset>`).join('') || '<p class="muted small">Noch keine Geräte im Inventar.</p>';
  $('#article-item-filter', dlg).value = '';
  updateItemCount();
  // Von einem Gerät aus gestartet? Dann die Verknüpfung gleich zeigen.
  $('details', form).open = Boolean(preset.itemIds?.length);
  dlg.dataset.id = id ?? '';
  dlg.dataset.version = article.version ?? '';
  offerDraft(dlg, {
    id: id ?? 'neu',
    read: () => articleInput(form),
    write: (v) => {
      for (const f of ['title', 'topic', 'body']) form.elements[f].value = v[f] ?? '';
      for (const box of $$('[name=itemIds]', form)) box.checked = v.itemIds.includes(box.value);
      updateItemCount();
    },
  });
  dlg.showModal();
  form.elements.title.focus();
}

function articleInput(form) {
  const data = new FormData(form);
  return { title: data.get('title'), topic: data.get('topic'), body: data.get('body'), itemIds: data.getAll('itemIds') };
}

async function saveArticle(e) {
  e.preventDefault();
  const dlg = $('#article-dialog');
  const input = articleInput(e.target);
  try {
    const files = [...$('#article-files').files].filter((f) => f.size);
    let id = dlg.dataset.id;
    if (id) {
      await svc().updateArticle(id, input, Number(dlg.dataset.version));
    } else {
      id = (await svc().createArticle(input)).id;
      location.hash = `#/wissen/${id}`;
    }
    clearDraft(dlg);
    dlg.close();
    toast('Gespeichert.');
    if (files.length) await uploadFiles(id, files);
  } catch (err) {
    if (err.status === 409) { dlg.close(); err.message += ` ${DRAFT_KEPT}`; }
    ctx.handleError(err);
  }
}

async function deleteArticle() {
  const dlg = $('#article-dialog');
  if (!(await confirmDialog('Diese Anleitung löschen? Sie liegt danach 30 Tage im Papierkorb.', 'Löschen', true))) return;
  try {
    const id = dlg.dataset.id;
    const res = await svc().deleteArticle(id, Number(dlg.dataset.version));
    await ctx.backend.attachments.purge(res.attachments);
    clearDraft(dlg);
    dlg.close();
    trashToast(svc(), $('form', dlg).elements.title?.value ?? '', res.trashId ?? id, { onRestore: () => { location.hash = `#/wissen/${id}`; } });
    location.hash = '#/wissen';
  } catch (err) { dlg.close(); ctx.handleError(err); }
}

registerActions({
  'new-article': (el) => openArticleDialog(null, el.dataset.item ? { itemIds: [el.dataset.item], topic: '' } : {}),
  'edit-article': (el) => openArticleDialog(el.dataset.id),
  'knowledge-topic': (el) => { state.topic = el.dataset.topic; ctx.render(); },
  'add-attachment': (el) => { attachTarget = el.dataset.id; $('#attachment-input').click(); },
  'show-attachment': (el) => showAttachment(el.dataset.article, el.dataset.id),
  'delete-attachment': (el) => deleteAttachment(el.dataset.article, el.dataset.id),
  'restore-guide': async () => { const a = await svc().restoreGuide(); location.hash = `#/wissen/${a.id}`; },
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
