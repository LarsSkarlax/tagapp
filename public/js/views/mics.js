// Veranstaltung › Reiter „Mikrofone“: Wer trägt welches Mikrofon?
//
// Für größere Theaterstücke mit vielen Funkmikrofonen. Der Reiter erscheint
// nur, wenn die Mikrofon-Belegung bei der Veranstaltung eingeschaltet ist
// (Haken beim Anlegen oder unter „Bearbeiten“).
//
// Eine Tabelle: Mikrofon (mit Vorschlägen aus dem Inventar), Kanal am Pult,
// Person, Rolle (Vorschläge aus dem Textbuch), Szenen und Notiz. Gespeichert
// wird beim Verlassen eines Feldes – nur das geänderte Feld. Mit Enter geht
// es eine Zeile tiefer (wie in der Kanalbelegung).
//
// Teilen sich mehrere Personen ein Mikrofon (Wechsel zwischen Szenen), trägt
// man es einfach in mehrere Zeilen ein; die App markiert es als „geteilt“.
//
// Fachlogik: shared/mics.js

import {
  micRows, micsEnabled, micSummary, micAssigned, micRowUsed, rolesWithoutMic, doubleBooked, numberedMics, nextMicName,
  MIC_FIELDS, MIC_PREFIXES, MAX_MIC_ROWS,
} from '../../shared/mics.js';
import { scriptRoles } from '../../shared/script.js';
import { $, $$, esc, toast, confirmDialog, registerActions, registerChanges, loginHint, plural, fmtDate, fmtDateTime } from '../ui.js';

let ctx;
const svc = () => ctx.backend.service;
/** Text im Feld „Mikrofon“ → Inventar-Eintrag (für die gerade gezeigte Tabelle). */
let itemByLabel = new Map();

const itemLabel = (i) => (i.inventoryNumber ? `${i.name} (${i.inventoryNumber})` : i.name);
const MIC_WORDS = /mikro|mic|headset|funk|sender|ansteck|lavalier|shure|sennheiser|beyer|akg|rode|taschen/i;
const norm = (t = '') => t.trim().toLowerCase();

export function initMics(context) {
  ctx = context;
  // Enter = nächste Zeile, gleiche Spalte (Umschalt+Enter = eine Zeile hoch).
  document.addEventListener('keydown', (e) => {
    const el = e.target;
    if (e.key !== 'Enter' || !el.matches?.('.mic-table input[data-field]')) return;
    e.preventDefault();
    const rows = $$('tr[data-row]', el.closest('tbody'));
    const next = rows[rows.indexOf(el.closest('tr')) + (e.shiftKey ? -1 : 1)];
    const target = next && $(`input[data-field="${el.dataset.field}"]`, next);
    if (target) { target.focus(); target.select?.(); } else el.blur();
  });
}

/** Kachel auf der Übersicht. */
export function micsTile(event) {
  const s = micSummary(event);
  if (!s.mics) return { value: '–', sub: ctx.canEdit() ? 'Mikrofone eintragen' : 'Noch nichts eingetragen' };
  return {
    value: `${s.assigned}/${s.mics}`,
    sub: s.free ? `${plural(s.free, 'Mikrofon', 'Mikrofone')} frei` : 'Alle Mikrofone vergeben',
    tone: s.free ? '' : 'ok',
  };
}

/** Zahl am Reiter. */
export function micsBadge(event) {
  const s = micSummary(event);
  return s.mics ? `<span class="count">${s.assigned}/${s.mics}</span>` : '';
}

// ---------- Reiter ----------

export async function sectionMics(event) {
  if (!micsEnabled(event)) return micsOff(event);
  return micRows(event).length ? micTable(event) : micsEmpty(event);
}

function micsOff() {
  return `
    <section class="card pad">
      <h2>Mikrofon-Belegung</h2>
      <p>Für diese Veranstaltung ist die Mikrofon-Belegung ausgeschaltet.</p>
      <p class="muted small">Bei größeren Theaterstücken hilft eine Tabelle, wer welches Mikrofon trägt. Einschalten lässt sie sich auch beim Bearbeiten der Veranstaltung.</p>
      ${ctx.canEdit() ? '<button class="btn primary" data-action="mics-enable">Mikrofon-Belegung einschalten</button>' : loginHint('Um sie einzuschalten,')}
    </section>`;
}

async function micsEmpty(event) {
  if (!ctx.canEdit()) return `<p class="empty">Es sind noch keine Mikrofone eingetragen.</p>${loginHint('Um welche einzutragen,')}`;
  const events = await svc().listEvents();
  const others = events.filter((e) => e.id !== event.id && micRows(e).some(micRowUsed));
  const roles = scriptRoles(event);
  return `
    <section class="card pad mic-start">
      <h2>Mikrofone eintragen</h2>
      <p class="muted">Tragt ein, wer welches Mikrofon trägt – mit Kanal am Pult, Rolle und in welchen Szenen. Teilen sich zwei ein Mikrofon, steht es einfach in zwei Zeilen.</p>
      <h3>Wie viele Mikrofone habt ihr?</h3>
      <form id="mic-start-form" class="row mic-start-row">
        <label class="narrow">Anzahl<input name="count" type="number" min="1" max="${MAX_MIC_ROWS}" value="8" inputmode="numeric"></label>
        <label>Name<input name="prefix" list="mic-prefixes" maxlength="40" value="Headset" placeholder="z. B. Headset, Handsender"></label>
        <datalist id="mic-prefixes">${MIC_PREFIXES.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
      </form>
      <div class="mic-start-actions">
        <button class="btn primary" data-action="mics-create">Mikrofone anlegen</button>
        <button class="btn" data-action="mics-add-row">Einzeln eintragen</button>
      </div>
      <p class="muted small">Ergibt „Headset 1“, „Headset 2“ … – Namen lassen sich danach in der Tabelle ändern.</p>
      ${roles.length ? `
        <hr>
        <h3>Oder für jede Rolle aus dem Textbuch eine Zeile</h3>
        <p class="muted small">${esc(roles.slice(0, 12).join(', '))}${roles.length > 12 ? ` und ${roles.length - 12} weitere` : ''}</p>
        <button class="btn" data-action="mics-from-roles">${plural(roles.length, 'Rolle', 'Rollen')} übernehmen</button>` : ''}
      ${others.length ? `
        <hr>
        <h3>Oder von einer anderen Veranstaltung übernehmen</h3>
        <div class="row mic-copy">
          <select id="mic-copy-from" aria-label="Veranstaltung">
            ${others.map((e) => `<option value="${esc(e.id)}">${esc(e.title)}${e.date ? ` – ${esc(fmtDate(e.date))}` : ''} (${plural(micSummary(e).mics, 'Mikrofon', 'Mikrofone')})</option>`).join('')}
          </select>
          <label class="toggle"><input type="checkbox" id="mic-copy-people"> mit Personen und Rollen</label>
          <button class="btn" data-action="mics-copy">Übernehmen</button>
        </div>` : ''}
    </section>`;
}

async function micTable(event) {
  const edit = ctx.canEdit();
  const rows = micRows(event);
  const sum = micSummary(event);
  const roles = scriptRoles(event);
  const missingRoles = rolesWithoutMic(event, roles);
  const doubles = doubleBooked(event);

  let choices = [];
  const items = await svc().listItems();
  const byId = new Map(items.map((i) => [i.id, i]));
  if (edit) {
    const planned = new Set(event.items.map((e) => e.itemId));
    // Vorschläge: Mikrofone zuerst (eingeplante vor dem Rest), dann alles andere.
    const rank = (i) => (MIC_WORDS.test(`${i.name} ${i.category ?? ''}`) ? 0 : 2) + (planned.has(i.id) ? 0 : 1);
    choices = items.filter((i) => i.kind !== 'verbrauch' && (i.condition !== 'ausgemustert' || planned.has(i.id)))
      .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'de', { numeric: true }));
    itemByLabel = new Map(choices.map((i) => [itemLabel(i).toLowerCase(), i]));
  }
  const people = [...new Set(rows.map((r) => r.person).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
  const usedBy = (mic) => rows.filter((r) => norm(r.mic) === norm(mic) && micAssigned(r)).map((r) => r.person || r.role);

  const itemLink = (r) => {
    if (!r.itemId) return '';
    const item = byId.get(r.itemId);
    return item ? `<a class="patch-link" href="#/inventar/${esc(item.id)}" title="Im Inventar öffnen: ${esc(item.name)}" aria-label="Im Inventar öffnen">↗</a>`
      : '<span class="pill" title="Der verknüpfte Eintrag wurde gelöscht">nicht mehr im Inventar</span>';
  };
  const key = (r, f) => `mic:${r.id}:${f}`;
  const cell = (r, field, placeholder, list = '') => {
    const { label, max } = MIC_FIELDS[field];
    return edit
      ? `<input data-field="${field}" data-change="mic-cell" data-focus-key="${esc(key(r, field))}" value="${esc(r[field])}" maxlength="${max}" placeholder="${esc(placeholder)}" aria-label="${esc(label)}"${list ? ` list="${list}" autocomplete="off"` : ''}${field === 'channel' ? ' inputmode="text"' : ''}>`
      : `<span>${esc(r[field]) || '<span class="muted">–</span>'}</span>`;
  };
  const rowHtml = (r, i) => {
    const shared = r.mic && sum.shared.has(norm(r.mic));
    const prevSame = i > 0 && r.mic && norm(rows[i - 1].mic) === norm(r.mic);
    return `
    <tr data-row="${esc(r.id)}" class="${micAssigned(r) ? 'used' : ''} ${shared ? 'shared' : ''} ${prevSame ? 'same-mic' : ''}" ${r.updatedBy ? `title="${esc(`Zuletzt: ${r.updatedBy.name}, ${fmtDateTime(r.updatedAt)}`)}"` : ''}>
      <th scope="row" class="mic-n"><span>${i + 1}</span></th>
      <td class="mic-name"><div class="mic-name-wrap">${cell(r, 'mic', 'Mikrofon, z. B. Headset 1', 'mic-items')}
        ${itemLink(r)}
        ${shared ? `<span class="pill pill-label mic-shared" title="${esc(`Teilen sich: ${usedBy(r.mic).join(', ')}`)}">geteilt</span>` : ''}</div></td>
      <td class="mic-channel">${cell(r, 'channel', 'Kanal')}</td>
      <td class="mic-person">${cell(r, 'person', 'Wer trägt es?', 'mic-people')}</td>
      <td class="mic-role">${cell(r, 'role', 'Rolle', roles.length ? 'mic-roles' : '')}</td>
      <td class="mic-scenes">${cell(r, 'scenes', 'Szenen, z. B. 1–4')}</td>
      <td class="mic-note">${cell(r, 'note', 'Notiz')}</td>
      ${edit ? `<td class="mic-actions">
        <button type="button" class="seg ghost" data-action="mic-up" title="Nach oben" aria-label="Nach oben" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button type="button" class="seg ghost" data-action="mic-copy-row" title="Zeile für Wechsel kopieren (gleiches Mikrofon, andere Person)" aria-label="Für Wechsel kopieren">⧉</button>
        <button type="button" class="seg ghost" data-action="mic-remove" title="Zeile entfernen" aria-label="Zeile entfernen">✕</button>
      </td>` : ''}
    </tr>`;
  };

  return `
    <div class="patch-toolbar mic-toolbar">
      <span class="mic-stats">
        <span class="mic-stat"><b>${sum.mics}</b> ${sum.mics === 1 ? 'Mikrofon' : 'Mikrofone'}</span>
        <span class="mic-stat ${sum.free ? '' : 'ok'}"><b>${sum.assigned}</b> vergeben</span>
        ${sum.free ? `<span class="mic-stat warn"><b>${sum.free}</b> frei</span>` : ''}
        ${sum.shared.size ? `<span class="mic-stat"><b>${sum.shared.size}</b> geteilt</span>` : ''}
      </span>
      <span class="spacer"></span>
      <button class="btn" data-action="print-mics">Drucken</button>
      ${edit ? `<button class="btn" data-action="mics-add-row">+ Mikrofon</button>` : ''}
    </div>
    <p class="muted small patch-hint">${edit ? 'Gespeichert wird beim Verlassen eines Feldes, Enter springt eine Zeile tiefer. Teilen sich zwei ein Mikrofon: Zeile mit ⧉ kopieren.' : ''}</p>
    ${edit ? '' : loginHint('Zum Eintragen')}
    ${missingRoles.length ? `
      <div class="mic-notice warn-notice">
        <span><strong>Ohne Mikrofon:</strong> ${plural(missingRoles.length, 'Rolle', 'Rollen')} aus dem Textbuch.</span>
        <span class="chips">${missingRoles.map((r) => (edit
          ? `<button type="button" class="chip" data-action="mic-add-role" data-role="${esc(r)}" title="In die nächste freie Zeile eintragen">+ ${esc(r)}</button>`
          : `<span class="chip">${esc(r)}</span>`)).join('')}</span>
      </div>` : ''}
    ${doubles.length ? `<p class="muted small">ℹ︎ Mit mehr als einem Mikrofon: ${esc(doubles.join(', '))}</p>` : ''}
    <div class="patch-print-head">
      <strong>Mikrofon-Belegung · ${esc(event.title)}</strong>
      <span>${esc([event.date ? fmtDate(event.date) : '', event.location].filter(Boolean).join(' · '))}</span>
    </div>
    ${edit ? `
      <datalist id="mic-items">${choices.map((i) => `<option value="${esc(itemLabel(i))}"></option>`).join('')}</datalist>
      <datalist id="mic-people">${people.map((p) => `<option value="${esc(p)}"></option>`).join('')}</datalist>
      ${roles.length ? `<datalist id="mic-roles">${roles.map((r) => `<option value="${esc(r)}"></option>`).join('')}</datalist>` : ''}` : ''}
    <section class="card pad mic-card">
      <table class="patch-table mic-table ${edit ? 'editable' : ''}">
        <thead><tr>
          <th scope="col" class="mic-n">Nr.</th><th scope="col" class="mic-name">Mikrofon</th><th scope="col" class="mic-channel">Kanal</th>
          <th scope="col" class="mic-person">Person</th><th scope="col" class="mic-role">Rolle</th><th scope="col" class="mic-scenes">Szenen</th><th scope="col" class="mic-note">Notiz</th>
          ${edit ? '<th scope="col" class="mic-actions" aria-label="Aktionen"></th>' : ''}
        </tr></thead>
        <tbody>${rows.map(rowHtml).join('')}</tbody>
      </table>
    </section>`;
}

// ---------- Aktionen ----------

const eventId = () => $('#event-view').dataset.event;
const rowOf = (el) => el.closest('[data-row]').dataset.row;

/** Fokus nach dem Neuzeichnen in die erste Spalte einer neuen Zeile setzen. */
function focusRow(rowId, field = 'mic') {
  requestAnimationFrame(() => {
    const input = $(`[data-focus-key="mic:${rowId}:${field}"]`);
    input?.focus();
    input?.select?.();
  });
}

registerActions({
  'mics-enable': async () => {
    const event = await svc().getEvent(eventId());
    await svc().updateEvent(event.id, { micsEnabled: true }, event.version);
  },
  'mics-create': async () => {
    const form = $('#mic-start-form');
    const count = Math.min(MAX_MIC_ROWS, Math.max(1, Number(form.elements.count.value) || 1));
    const names = numberedMics([], form.elements.prefix.value, count);
    await svc().addMicRows(eventId(), names.map((mic) => ({ mic })));
    toast(`${plural(count, 'Mikrofon', 'Mikrofone')} angelegt.`);
  },
  'mics-from-roles': async () => {
    const event = await svc().getEvent(eventId());
    const roles = scriptRoles(event).slice(0, MAX_MIC_ROWS);
    const names = numberedMics([], 'Headset', roles.length);
    await svc().addMicRows(event.id, roles.map((role, i) => ({ mic: names[i], role })));
    toast(`${plural(roles.length, 'Rolle', 'Rollen')} übernommen.`);
  },
  'mics-copy': async () => {
    await svc().copyMics(eventId(), $('#mic-copy-from').value, { withPeople: $('#mic-copy-people').checked });
    toast('Mikrofone übernommen.');
  },
  'mics-add-row': async () => {
    const event = await svc().getEvent(eventId());
    const rows = micRows(event);
    const updated = await svc().addMicRows(event.id, [{ mic: rows.length ? nextMicName(rows) : '' }]);
    focusRow(micRows(updated).at(-1).id, rows.length ? 'person' : 'mic');
  },
  'mic-copy-row': async (el) => {
    const event = await svc().getEvent(eventId());
    const row = micRows(event).find((r) => r.id === rowOf(el));
    if (!row) return;
    const updated = await svc().addMicRows(event.id, [{ mic: row.mic, channel: row.channel, itemId: row.itemId }], { afterId: row.id });
    const rows = micRows(updated);
    focusRow(rows[rows.findIndex((r) => r.id === row.id) + 1].id, 'person');
  },
  'mic-add-role': async (el) => {
    const event = await svc().getEvent(eventId());
    const role = el.dataset.role;
    // Erste Zeile mit Mikrofon, aber noch ohne Person und Rolle – sonst eine neue Zeile.
    const free = micRows(event).find((r) => r.mic && !micAssigned(r));
    if (free) await svc().updateMicRow(event.id, free.id, { role });
    else await svc().addMicRows(event.id, [{ mic: nextMicName(micRows(event)), role }]);
    toast(`„${role}“ eingetragen${free ? ` bei ${free.mic}` : ''}.`);
  },
  'mic-up': async (el) => {
    const event = await svc().getEvent(eventId());
    const index = micRows(event).findIndex((r) => r.id === rowOf(el));
    if (index > 0) await svc().moveMicRow(event.id, rowOf(el), index - 1);
  },
  'mic-remove': async (el) => {
    const event = await svc().getEvent(eventId());
    const row = micRows(event).find((r) => r.id === rowOf(el));
    if (!row) return;
    if (micAssigned(row) && !(await confirmDialog(`Zeile „${[row.mic, row.person || row.role].filter(Boolean).join(' – ')}“ entfernen?`, 'Entfernen', true))) return;
    await svc().deleteMicRow(event.id, row.id);
  },
  'print-mics': () => window.print(),
});

registerChanges({
  'mic-cell': async (el) => {
    const field = el.dataset.field;
    let input = { [field]: el.value };
    if (field === 'mic') {
      // Aus dem Inventar gewählt → verknüpfen (wie in der Kanalbelegung).
      const item = itemByLabel.get(el.value.trim().toLowerCase());
      input = { mic: el.value, itemId: item?.id ?? null };
    }
    try {
      await svc().updateMicRow(eventId(), rowOf(el), input);
    } catch (err) {
      ctx.handleError(err);
    }
  },
});
