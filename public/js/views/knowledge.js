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
  $, $$, esc, fmtDate, toast, confirmDialog, registerActions, registerChanges, groupBy, changedBy, historyHtml, loginHint, plural, trashToast
} from '../ui.js';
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
const excerpt = (body) => body.replace(/```[\s\S]*?```/g, ' ').replace(/[#*`>]|^\s*[-•]\s|^\s*\d+[.)]\s/gm, '').replace(/\s+/g, ' ').trim().slice(0, 140);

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
    <div class="toolbar">
      <h1>Wissen</h1>
      ${ctx.canEdit() ? '<button class="btn primary" data-action="new-article">+ Anleitung</button>' : ''}
    </div>
    <p class="muted small">Anleitungen und Tipps der AG: Wie wird das Pult eingeschaltet? Welche Szene für die Aula? Was tun, wenn der Beamer nicht will?</p>
    ${ctx.canEdit() ? '' : loginHint('Um Anleitungen zu schreiben,')}
    ${ctx.canEdit() && !articles.some((a) => a.id === GUIDE_ID) ? '<p class="muted small">Die Anleitung zur App wurde gelöscht. <button class="link" data-action="restore-guide">Wieder hinzufügen</button></p>' : ''}
    ${articles.length ? `
      <div class="filters">
        <input type="search" id="knowledge-search" data-input="knowledge-search" placeholder="In Anleitungen suchen …" value="${esc(state.search)}">
      </div>
      ${topics.length ? `<div class="chips">
        <button class="chip ${state.topic ? '' : 'on'}" data-action="knowledge-topic" data-topic="">Alle</button>
        ${topics.map((t) => `<button class="chip ${t === state.topic ? 'on' : ''}" data-action="knowledge-topic" data-topic="${esc(t)}">${esc(t)}</button>`).join('')}
        ${hasNone ? `<button class="chip ${state.topic === NONE ? 'on' : ''}" data-action="knowledge-topic" data-topic="${NONE}">Allgemein</button>` : ''}
      </div>` : ''}` : ''}
    ${!articles.length ? `<p class="empty">Noch keine Anleitungen.${ctx.canEdit() ? ' Schreib die erste, z. B. „Mischpult einschalten“ oder „Funkstrecken koppeln“.' : ''}</p>`
      : !shown.length ? '<p class="empty">Nichts gefunden.</p>'
        : [...groups].map(([topic, list]) => `
          <h3>${esc(topic)}</h3>
          <ul class="list">${list.map((a) => `
            <li><a class="card item" href="#/wissen/${esc(a.id)}">
              <div class="item-main">
                <strong>${a.id === GUIDE_ID ? '❓' : '📖'} ${esc(a.title)}</strong>
                ${a.body ? `<span class="muted small">${esc(excerpt(a.body))}</span>` : ''}
              </div>
              ${a.attachments?.length ? `<span class="muted small" title="${esc(plural(a.attachments.length, 'Datei', 'Dateien'))}">📎 ${a.attachments.length}</span>` : ''}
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
        <p class="muted small">${article.topic ? `<span class="pill pill-label">${esc(article.topic)}</span> ` : ''}${article.builtin && !article.updatedBy ? '<span class="pill pill-builtin">Mitgeliefert</span>' : changedBy(article)}</p>
      </div>
      ${ctx.canEdit() ? `<button class="btn primary" data-action="edit-article" data-id="${esc(id)}">Bearbeiten</button>` : ''}
    </div>
    <article class="card pad prose">${article.body ? renderMarkdown(article.body) : '<p class="muted">Noch kein Text.</p>'}</article>
    ${attachmentsHtml(article)}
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

// ---------- Dateien ----------

function attachmentsHtml(article) {
  const list = article.attachments ?? [];
  const edit = ctx.canEdit();
  if (!list.length && !edit) return '';
  const full = list.length >= MAX_ATTACHMENTS_PER_ARTICLE;
  return `
    <div class="toolbar">
      <h2>Dateien${list.length ? ` <span class="muted small">(${list.length})</span>` : ''}</h2>
      ${edit && !full ? `<button class="btn small" data-action="add-attachment" data-id="${esc(article.id)}">+ Datei</button>` : ''}
    </div>
    ${list.length ? `<ul class="list attachments">${list.map((att) => `
      <li class="card item compact" data-attachment-row="${esc(att.id)}">
        <span class="file-ico" aria-hidden="true">${attachmentIcon(att)}</span>
        <div class="item-main">
          <strong>${esc(att.name)}</strong>
          <span class="muted small">${esc(fmtBytes(att.size))}${att.createdBy ? ` · von ${esc(att.createdBy.name)}` : ''} · ${esc(fmtDate(att.createdAt))}<span class="missing-file" hidden> · Datei fehlt auf diesem Gerät</span></span>
        </div>
        <div class="file-actions">
          ${canPreview(att) ? `<button class="btn small" data-action="show-attachment" data-article="${esc(article.id)}" data-id="${esc(att.id)}">Ansehen</button>`
            : attachmentInfo(att.name).kind === 'pdf' ? `<a class="btn small" data-attachment="${esc(att.id)}" data-name="${esc(att.name)}" target="_blank" rel="noopener">Öffnen</a>` : ''}
          <a class="btn small" data-attachment="${esc(att.id)}" data-name="${esc(att.name)}" data-download aria-label="${esc(att.name)} herunterladen">⬇︎</a>
          ${edit ? `<button class="btn small danger" data-action="delete-attachment" data-article="${esc(article.id)}" data-id="${esc(att.id)}" aria-label="${esc(att.name)} löschen">✕</button>` : ''}
        </div>
      </li>`).join('')}
    </ul>` : ''}
    ${edit && !full ? `<p class="drop-hint muted small">PDF-Handbücher, Fotos, Szenen-Dateien … mit „+ Datei“ hinzufügen${matchMedia('(pointer: fine)').matches ? ' oder einfach hierher ziehen' : ''}. Bis zu ${MAX_ATTACHMENTS_PER_ARTICLE} Dateien, je höchstens 25 MB.</p>` : ''}`;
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
  $('#attachment-caption', dlg).textContent = `${att.name} · ${fmtBytes(att.size)}`;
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
    const files = [...$('#article-files').files].filter((f) => f.size);
    let id = dlg.dataset.id;
    if (id) {
      await svc().updateArticle(id, input, Number(dlg.dataset.version));
    } else {
      id = (await svc().createArticle(input)).id;
      location.hash = `#/wissen/${id}`;
    }
    dlg.close();
    toast('Gespeichert.');
    if (files.length) await uploadFiles(id, files);
  } catch (err) {
    if (err.status === 409) dlg.close();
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
