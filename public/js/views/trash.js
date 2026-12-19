// Einstellungen › Papierkorb: Gelöschtes 30 Tage lang wiederherstellen
// (Logik in shared/trash.js und InventoryService). Ansehen und zurückholen
// dürfen alle, die ändern dürfen. Endgültig löschen und leeren nur Admins.

import { TRASH_DAYS, TRASH_TYPES, trashTypeLabel, trashContext, trashDaysLeft } from '../../shared/trash.js';
import { esc, toast, confirmDialog, registerActions, loginHint, fmtDateTime, icon, plural } from '../ui.js';

let ctx;
const svc = () => ctx.backend.service;
const filter = { type: '' };

export function initTrash(context) { ctx = context; }

/** Wohin nach dem Wiederherstellen? */
function hrefFor(res) {
  switch (res.type) {
    case 'item': return `#/inventar/${res.id}`;
    case 'event': return `#/veranstaltungen/${res.id}`;
    case 'article': return `#/wissen/${res.id}`;
    case 'location': return `#/lager/${res.id}`;
    case 'venue': return `#/orte/${res.id}`;
    case 'cue': return `#/veranstaltungen/${res.eventId}/ablauf`;
    case 'stagePlan': return `#/veranstaltungen/${res.eventId}/buehne`;
    case 'patchDevice': return `#/veranstaltungen/${res.eventId}/kanaele`;
    default: return null;
  }
}

export async function sectionTrash() {
  const user = ctx.user();
  if (!ctx.canEdit()) return loginHint('Um den Papierkorb zu sehen,');
  const isAdmin = user?.role === 'admin';
  const all = await svc().listTrash();
  const types = Object.keys(TRASH_TYPES).filter((t) => all.some((e) => e.type === t));
  if (filter.type && !types.includes(filter.type)) filter.type = '';
  const list = filter.type ? all.filter((e) => e.type === filter.type) : all;
  return `
    <section class="card pad">
      <h2>Papierkorb</h2>
      <p class="muted small">Was gelöscht wird, liegt hier noch ${TRASH_DAYS} Tage und lässt sich mit allem Drum und Dran wiederherstellen (Fotos, Datei-Anhänge, Ablauf, Kanäle …). Danach wird es automatisch endgültig gelöscht.${isAdmin ? ' Als Admin kannst du einzelne Einträge oder alles schon vorher endgültig löschen.' : ''}</p>
      ${all.length && isAdmin ? `<button class="btn danger" data-action="trash-empty">${icon('trash')} Papierkorb leeren</button>` : ''}
    </section>
    ${types.length > 1 ? `
      <div class="chips trash-filter" role="group" aria-label="Nach Art filtern">
        <button class="chip ${filter.type ? '' : 'on'}" data-action="trash-filter" data-type="" aria-pressed="${!filter.type}">Alles (${all.length})</button>
        ${types.map((t) => `<button class="chip ${filter.type === t ? 'on' : ''}" data-action="trash-filter" data-type="${t}" aria-pressed="${filter.type === t}">${esc(trashTypeLabel(t))} (${all.filter((e) => e.type === t).length})</button>`).join('')}
      </div>` : ''}
    ${list.length ? `<ul class="list trash-list">${list.map((e) => entryHtml(e, isAdmin)).join('')}</ul>`
    : '<p class="empty">Der Papierkorb ist leer.</p>'}`;
}

function entryHtml(e, isAdmin) {
  const where = trashContext(e);
  const days = trashDaysLeft(e);
  return `
    <li class="card item trash-entry">
      <span class="trash-icon" aria-hidden="true">${icon(TRASH_TYPES[e.type]?.icon ?? 'box')}</span>
      <div class="item-main">
        <strong>${esc(e.name || '(ohne Namen)')}</strong>
        <span class="muted small">${esc(trashTypeLabel(e.type))}${where ? ` ${esc(where)}` : ''}${e.files ? ` · ${plural(e.files, 'Datei', 'Dateien')}` : ''}</span>
        <span class="muted small">Gelöscht ${esc(fmtDateTime(e.deletedAt))}${e.deletedBy ? ` von ${esc(e.deletedBy.name)}` : ''} · ${days <= 1 ? '<strong>wird morgen endgültig gelöscht</strong>' : `noch ${days} Tage`}</span>
      </div>
      <div class="item-side">
        <button class="btn small primary" data-action="trash-restore" data-id="${esc(e.id)}">Wiederherstellen</button>
        ${isAdmin ? `<button class="btn small danger" data-action="trash-delete" data-id="${esc(e.id)}" data-name="${esc(e.name)}" aria-label="„${esc(e.name)}“ endgültig löschen">Endgültig löschen</button>` : ''}
      </div>
    </li>`;
}

/** Lokal liegen Fotos und Anhänge im Browser – die räumt die Oberfläche weg. */
async function dropFiles(res) {
  await ctx.backend.images.purge(res.images ?? []);
  await ctx.backend.attachments.purge(res.attachments ?? []);
}

registerActions({
  'trash-filter': (el) => { filter.type = el.dataset.type; ctx.render(); },
  'trash-restore': async (el) => {
    const res = await svc().restoreTrash(el.dataset.id);
    const href = hrefFor(res);
    toast(`„${res.name}“ ist wieder da.`, 'info', href ? { action: { label: 'Öffnen', run: () => { location.hash = href; } } } : {});
    ctx.render();
  },
  'trash-delete': async (el) => {
    if (!(await confirmDialog(`„${el.dataset.name}“ endgültig löschen? Das lässt sich nicht rückgängig machen.`, 'Endgültig löschen', true))) return;
    await dropFiles(await svc().deleteFromTrash(el.dataset.id));
    toast('Endgültig gelöscht.');
    ctx.render();
  },
  'trash-empty': async () => {
    const n = (await svc().listTrash()).length;
    if (!(await confirmDialog(`Alle ${plural(n, 'Eintrag', 'Einträge')} im Papierkorb endgültig löschen? Das lässt sich nicht rückgängig machen.`, 'Papierkorb leeren', true))) return;
    await dropFiles(await svc().deleteFromTrash());
    toast('Papierkorb geleert.');
    ctx.render();
  },
});
