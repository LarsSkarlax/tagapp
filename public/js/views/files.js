// Dateien an einer Anleitung (Wissen) oder einer Veranstaltung (Reiter
// „Dateien“): Liste, Hochladen, Ansehen, Löschen. Gespeichert wird über
// backend.attachments (js/attachments.js).
//
// `owner` sagt, woran die Datei hängt: { type: 'article' | 'event', id }.

import { ATTACHMENT_OWNERS, attachmentInfo } from '../../shared/inventory.js';
import { attachmentIcon, canPreview, fmtBytes } from '../attachments.js';
import { $, esc, fmtDate, toast, confirmDialog, registerActions, icon, box } from '../ui.js';

let ctx; // { backend, render, handleError, canEdit }
const svc = () => ctx.backend.service;

const EXAMPLES = {
  article: 'PDF-Handbücher, Fotos, Szenen-Dateien …',
  event: 'Playbacks, Präsentationen, Rider, Raumplan …',
};

export function initFiles(context) {
  ctx = context;
  $('#attachment-input').addEventListener('change', (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    if (attachTarget) uploadFiles(attachTarget, files);
  });
  $('#attachment-dialog').addEventListener('close', () => { $('#attachment-dialog .file-frame').innerHTML = ''; });
  initDropZone();
}

const ownerOf = (el) => ({ type: el.dataset.owner, id: el.dataset.ownerId });
const attachmentsOf = async ({ type, id }) => (await (type === 'event' ? svc().getEvent(id) : svc().getArticle(id))).attachments ?? [];

/** Am Computer: Dateien einfach auf die Seite ziehen. */
function initDropZone() {
  const target = () => {
    const [, page, id, section] = location.hash.split('/');
    if (!id || !ctx.canEdit()) return null;
    if (page === 'wissen') return { type: 'article', id: decodeURIComponent(id) };
    return page === 'veranstaltungen' && section === 'dateien' ? { type: 'event', id: decodeURIComponent(id) } : null;
  };
  const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
  let depth = 0;
  document.addEventListener('dragenter', (e) => {
    if (!hasFiles(e) || !target()) return;
    depth += 1;
    document.body.classList.add('dragging');
  });
  document.addEventListener('dragleave', () => {
    depth = Math.max(0, depth - 1);
    if (!depth) document.body.classList.remove('dragging');
  });
  document.addEventListener('dragover', (e) => { if (hasFiles(e) && target()) e.preventDefault(); });
  document.addEventListener('drop', (e) => {
    depth = 0;
    document.body.classList.remove('dragging');
    const owner = target();
    if (!owner || !hasFiles(e)) return;
    e.preventDefault();
    uploadFiles(owner, [...e.dataTransfer.files]);
  });
}

/** Kasten „Dateien“ mit Liste, Ansehen, Laden, Löschen und Hinzufügen. */
export function filesBox(owner, list = []) {
  const edit = ctx.canEdit();
  if (!list.length && !edit) return '';
  const { count, bytes } = ATTACHMENT_OWNERS[owner.type];
  const full = list.length >= count;
  const of = `data-owner="${owner.type}" data-owner-id="${esc(owner.id)}"`;
  return box(`Dateien${list.length ? ` <span class="count">${list.length}</span>` : ''}`, `
    ${list.length ? `<ul class="rows attachments">${list.map((att) => `
      <li data-attachment-row="${esc(att.id)}">
        <span class="row-ico">${icon(attachmentIcon(att))}</span>
        <div class="row-main">
          <strong>${esc(att.name)}</strong>
          <span class="sub">${esc(fmtBytes(att.size))}${att.createdBy ? `, von ${esc(att.createdBy.name)}` : ''}, ${esc(fmtDate(att.createdAt))}<span class="missing-file" hidden>, Datei fehlt auf diesem Gerät</span></span>
          <div class="file-actions">
            ${canPreview(att) ? `<button class="btn small" data-action="show-attachment" ${of} data-id="${esc(att.id)}">${['audio', 'video'].includes(attachmentInfo(att.name).kind) ? 'Abspielen' : 'Ansehen'}</button>`
      : attachmentInfo(att.name).kind === 'pdf' ? `<a class="btn small" data-attachment="${esc(att.id)}" data-name="${esc(att.name)}" target="_blank" rel="noopener">Öffnen</a>` : ''}
            <a class="btn small" data-attachment="${esc(att.id)}" data-name="${esc(att.name)}" data-download aria-label="${esc(att.name)} herunterladen">${icon('download')} Laden</a>
            ${edit ? `<button class="btn small danger icon-only" data-action="delete-attachment" ${of} data-id="${esc(att.id)}" title="Löschen" aria-label="${esc(att.name)} löschen">${icon('trash')}</button>` : ''}
          </div>
        </div>
      </li>`).join('')}
    </ul>` : ''}
    ${edit && !full ? `<p class="drop-hint muted">${EXAMPLES[owner.type]}${matchMedia('(pointer: fine)').matches ? ' Einfach hierher ziehen oder hinzufügen.' : ''} Bis zu ${count} Dateien, je höchstens ${bytes / 1024 / 1024} MB.</p>` : ''}`,
  { more: edit && !full ? `<button class="btn small" data-action="add-attachment" ${of}>${icon('plus')} Datei</button>` : '' });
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

export async function uploadFiles(owner, files) {
  if (!files.length) return;
  let done = 0;
  for (const file of files) {
    try {
      toast(files.length > 1 ? `Lade ${done + 1} von ${files.length} hoch: ${file.name} …` : `Lade „${file.name}“ hoch …`);
      await ctx.backend.attachments.add(owner, file);
      done += 1;
    } catch (err) { ctx.handleError(err); }
  }
  if (done) toast(done === 1 ? 'Datei hinzugefügt.' : `${done} Dateien hinzugefügt.`);
  await ctx.render();
}

async function showAttachment(owner, attId) {
  const att = (await attachmentsOf(owner)).find((a) => a.id === attId);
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

async function deleteAttachment(owner, attId) {
  const att = (await attachmentsOf(owner)).find((a) => a.id === attId);
  if (!att || !(await confirmDialog(`„${att.name}“ wirklich löschen?`, 'Löschen', true))) return;
  await ctx.backend.attachments.remove(owner, attId);
  toast('Datei gelöscht.');
}

registerActions({
  'add-attachment': (el) => { attachTarget = ownerOf(el); $('#attachment-input').click(); },
  'show-attachment': (el) => showAttachment(ownerOf(el), el.dataset.id),
  'delete-attachment': (el) => deleteAttachment(ownerOf(el), el.dataset.id),
});
