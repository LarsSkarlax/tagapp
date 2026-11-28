// Veranstaltung › Reiter „Live-Script“: den Ablauf im Baukasten planen.
//
// Jeder Baustein (Cue) ist ein Punkt im Ablauf, z. B. „Begrüßung“. Darin
// stehen ein Hinweis für alle und Anweisungen je Team (Licht, Ton, Stage …).
// Während der Veranstaltung schaltet die Regie durch (views/live.js).
//
// Die Darstellung eines Cues (cueBlocksHtml, teamPill …) benutzt auch die
// Live-Ansicht.

import { SUGGESTED_TEAMS } from '../../shared/inventory.js';
import {
  CUE_TYPES, CUE_TYPE, liveState, scriptTeams, plannedTimes, totalMinutes, teamHue, blockMatches,
} from '../../shared/script.js';
import { $, $$, esc, toast, confirmDialog, textDialog, registerActions, registerChanges, loginHint, plural, fmtDate } from '../ui.js';

let ctx;
const svc = () => ctx.backend.service;

export function initScript(context) {
  ctx = context;
  $('#cue-form').addEventListener('submit', saveCue);
  $('#copy-script-form').addEventListener('submit', submitCopyScript);
}

// ---------- Bausteine der Darstellung (auch für die Live-Ansicht) ----------

export const teamStyle = (team) => `style="--th:${teamHue(team)}"`;
export const teamPill = (team) => `<span class="team-pill" ${teamStyle(team)}>${esc(team)}</span>`;
export const cueIcon = (cue) => `<span class="cue-ico" title="${esc(CUE_TYPE[cue.type]?.label ?? '')}" aria-hidden="true">${CUE_TYPE[cue.type]?.icon ?? '🎬'}</span>`;

/** Die Anweisungen eines Cues. `teams` leer = alle; sonst die anderen nur gezählt. */
export function cueBlocksHtml(cue, { teams = [], big = false } = {}) {
  const mine = cue.blocks.filter((b) => blockMatches(b, teams));
  const others = cue.blocks.length - mine.length;
  return `${mine.length ? `<ul class="cue-blocks ${big ? 'big' : ''}">${mine.map((b) => `
    <li class="cue-block" ${teamStyle(b.team)}>
      ${teamPill(b.team)}
      ${b.ref ? `<span class="cue-ref">${esc(b.ref)}</span>` : ''}
      <span class="cue-text">${esc(b.text)}</span>
    </li>`).join('')}</ul>` : ''}
    ${others && teams.length ? `<p class="muted small cue-others">+ ${plural(others, 'Anweisung', 'Anweisungen')} für andere Teams</p>` : ''}`;
}

/** „19:05“ bzw. „ca. 19:10“ und „5 Min.“ */
export function cueTimeText(cue, planned) {
  return [
    planned?.time ? `${planned.estimated ? 'ca. ' : ''}${planned.time}` : '',
    cue.duration !== null && cue.duration !== undefined ? `${cue.duration} Min.` : '',
  ].filter(Boolean).join(' · ');
}

// ---------- Reiter „Live-Script“ ----------

export function sectionScript(event) {
  const edit = ctx.canEdit();
  const st = liveState(event);
  const times = plannedTimes(event.cues);
  const minutes = totalMinutes(event.cues);
  const teams = scriptTeams(event);
  const liveLinks = `
    <a class="btn" href="#/live/${esc(event.id)}">📺 Live-Ansicht</a>
    ${edit ? `<a class="btn primary" href="#/live/${esc(event.id)}/regie">🎬 Regie</a>` : ''}`;

  const cueHtml = (cue, i) => `
    <li class="card cue ${i === st.index && st.status === 'running' ? 'is-current' : ''}" data-cue="${esc(cue.id)}" data-version="${cue.version}">
      <span class="cue-num">${i + 1}</span>
      <div class="cue-body">
        <div class="cue-head">
          ${cueIcon(cue)}
          <strong class="cue-title">${esc(cue.title)}</strong>
          ${i === st.index && st.status === 'running' ? '<span class="pill pill-live">Jetzt live</span>' : ''}
          <span class="cue-time muted small">${esc(cueTimeText(cue, times[i]))}</span>
        </div>
        ${cue.notes ? `<p class="cue-notes">${esc(cue.notes)}</p>` : ''}
        ${cueBlocksHtml(cue)}
      </div>
      ${edit ? `<div class="cue-tools">
        <button class="seg ghost" data-action="edit-cue" title="Bearbeiten" aria-label="Bearbeiten">✎</button>
        <button class="seg ghost" data-action="move-cue" data-dir="-1" title="Nach oben" aria-label="Nach oben" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button class="seg ghost" data-action="move-cue" data-dir="1" title="Nach unten" aria-label="Nach unten" ${i === event.cues.length - 1 ? 'disabled' : ''}>↓</button>
        <button class="seg ghost" data-action="insert-cue" title="Baustein danach einfügen" aria-label="Danach einfügen">＋</button>
        <button class="seg ghost" data-action="duplicate-cue" title="Kopieren" aria-label="Kopieren">⧉</button>
        <button class="seg ghost" data-action="delete-cue" title="Löschen" aria-label="Löschen">✕</button>
      </div>` : ''}
    </li>`;

  const palette = edit ? `
    <section class="card pad palette">
      <strong>Baustein hinzufügen</strong>
      <div class="chips">${CUE_TYPES.map((t) => `<button class="chip" data-action="add-cue" data-type="${t.id}">${t.icon} ${esc(t.label)}</button>`).join('')}</div>
    </section>` : '';

  return `
    <div class="toolbar">
      <p class="muted small">Plant hier vorab den Ablauf: was wann passiert und was Licht, Ton, Stage … dabei tun.
        Während der Veranstaltung schaltet die Regie weiter, und alle sehen live, wo ihr gerade seid.</p>
      <div class="toolbar-actions">${liveLinks}</div>
    </div>
    ${edit ? '' : loginHint('Um das Live-Script zu bearbeiten,')}
    ${st.status === 'running' ? `<p class="live-banner"><span class="live-dot"></span> Läuft gerade: <strong>${st.index + 1}. ${esc(st.current?.title ?? '')}</strong>${st.live.by ? ` · Regie: ${esc(st.live.by.name)}` : ''}</p>` : ''}
    ${event.cues.length ? `
      <p class="muted small">${plural(event.cues.length, 'Baustein', 'Bausteine')}${minutes ? ` · ca. ${minutes} Min.` : ''}${teams.length ? ` · Teams: ${teams.map(teamPill).join(' ')}` : ''}</p>
      <ol class="cue-list">${event.cues.map(cueHtml).join('')}</ol>` : `
      <p class="empty">Noch kein Ablauf geplant.${edit ? ' Wähle unten einen Baustein, z. B. „Einlass“ oder „Moderation“.' : ''}</p>`}
    ${palette}
    ${edit ? `<p class="small"><button class="link" data-action="copy-script">Ablauf aus einer anderen Veranstaltung übernehmen …</button></p>` : ''}`;
}

// ---------- Dialog: Baustein ----------

/** Teams für die Auswahl: Vorschläge, Labels der Benutzer und schon benutzte. */
async function knownTeams(event) {
  const users = await svc().listUsers().catch(() => []);
  const out = [];
  const add = (t) => { if (t && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t); };
  for (const t of ctx.user()?.teams ?? []) add(t);
  for (const t of SUGGESTED_TEAMS) add(t);
  for (const u of users) for (const t of u.teams ?? []) add(t);
  for (const t of scriptTeams(event)) add(t);
  return out;
}

function blockRow(b = {}) {
  return `
    <div class="cue-block-row" ${teamStyle(b.team ?? '')}>
      <input type="hidden" name="b-id" value="${esc(b.id ?? '')}">
      <input class="b-team" name="b-team" list="team-options" maxlength="30" required value="${esc(b.team ?? '')}" aria-label="Team" placeholder="Team" data-input="cue-block-team">
      <input class="b-ref" name="b-ref" maxlength="24" value="${esc(b.ref ?? '')}" aria-label="Cue-Nummer" placeholder="Cue-Nr.">
      <textarea class="b-text" name="b-text" rows="2" maxlength="1000" aria-label="Anweisung" placeholder="Was ist zu tun?">${esc(b.text ?? '')}</textarea>
      <button type="button" class="seg ghost" data-action="remove-cue-block" title="Anweisung entfernen" aria-label="Anweisung entfernen">✕</button>
    </div>`;
}

async function openCueDialog({ eventId, cueId = null, type = 'programm', afterId = null }) {
  const event = await svc().getEvent(eventId);
  const cue = cueId ? event.cues.find((c) => c.id === cueId) : null;
  if (cueId && !cue) throw new Error('Diesen Baustein gibt es nicht mehr.');
  const dlg = $('#cue-dialog');
  const form = $('form', dlg);
  form.reset();
  dlg.dataset.event = eventId;
  dlg.dataset.cue = cueId ?? '';
  dlg.dataset.version = cue?.version ?? '';
  dlg.dataset.after = afterId ?? '';
  const t = cue?.type ?? type;
  $('h2', dlg).textContent = cue ? 'Baustein bearbeiten' : `Neuer Baustein: ${CUE_TYPE[t]?.label ?? ''}`;
  form.elements.type.innerHTML = CUE_TYPES.map((x) => `<option value="${x.id}" ${x.id === t ? 'selected' : ''}>${x.icon} ${esc(x.label)}</option>`).join('');
  form.elements.title.value = cue?.title ?? (t === 'programm' ? '' : CUE_TYPE[t].label);
  form.elements.time.value = cue?.time ?? '';
  form.elements.duration.value = cue?.duration ?? '';
  form.elements.notes.value = cue?.notes ?? '';
  const teams = await knownTeams(event);
  $('#team-options').innerHTML = teams.map((x) => `<option value="${esc(x)}">`).join('');
  $('#cue-blocks', dlg).innerHTML = (cue?.blocks ?? []).map(blockRow).join('');
  $('#cue-block-add', dlg).innerHTML = teams.slice(0, 8).map((x) => `<button type="button" class="chip team-chip" ${teamStyle(x)} data-action="add-cue-block" data-team="${esc(x)}">+ ${esc(x)}</button>`).join('')
    + '<button type="button" class="chip" data-action="add-cue-block">+ Anderes Team …</button>';
  dlg.showModal();
  if (!cue) form.elements.title.select();
}

async function saveCue(e) {
  e.preventDefault();
  const dlg = $('#cue-dialog');
  const f = e.target.elements;
  const blocks = $$('.cue-block-row', dlg).map((row) => ({
    id: $('[name=b-id]', row).value || undefined,
    team: $('[name=b-team]', row).value,
    ref: $('[name=b-ref]', row).value,
    text: $('[name=b-text]', row).value,
  }));
  const input = { type: f.type.value, title: f.title.value, time: f.time.value, duration: f.duration.value, notes: f.notes.value, blocks };
  try {
    if (dlg.dataset.cue) await svc().updateCue(dlg.dataset.event, dlg.dataset.cue, input, Number(dlg.dataset.version));
    else await svc().addCue(dlg.dataset.event, input, { afterId: dlg.dataset.after || undefined });
    dlg.close();
  } catch (err) {
    if (err.status === 409) dlg.close();
    ctx.handleError(err);
  }
}

// ---------- Dialog: Ablauf übernehmen ----------

async function openCopyScript() {
  const id = $('#event-view').dataset.event;
  const events = (await svc().listEvents()).filter((e) => e.id !== id && e.cues?.length);
  if (!events.length) return toast('Bisher hat keine andere Veranstaltung ein Live-Script.', 'error');
  const dlg = $('#copy-script-dialog');
  dlg.dataset.event = id;
  $('select', dlg).innerHTML = events.map((e) => `<option value="${esc(e.id)}">${esc(e.title)}${e.date ? ` (${esc(fmtDate(e.date))})` : ''} – ${plural(e.cues.length, 'Baustein', 'Bausteine')}</option>`).join('');
  dlg.showModal();
  return undefined;
}

async function submitCopyScript(e) {
  e.preventDefault();
  const dlg = $('#copy-script-dialog');
  try {
    await svc().copyScript(dlg.dataset.event, e.target.elements.fromEventId.value);
    dlg.close();
    toast('Ablauf übernommen.');
  } catch (err) { dlg.close(); ctx.handleError(err); }
}

// ---------- Aktionen ----------

const eventIdNow = () => $('#event-view').dataset.event;
const cueOf = (el) => el.closest('[data-cue]').dataset.cue;

registerActions({
  'add-cue': (el) => openCueDialog({ eventId: eventIdNow(), type: el.dataset.type }),
  'insert-cue': (el) => openCueDialog({ eventId: eventIdNow(), afterId: cueOf(el) }),
  'edit-cue': (el) => openCueDialog({ eventId: eventIdNow(), cueId: cueOf(el) }),
  'move-cue': async (el) => {
    const event = await svc().getEvent(eventIdNow());
    const index = event.cues.findIndex((c) => c.id === cueOf(el));
    await svc().moveCue(event.id, cueOf(el), index + Number(el.dataset.dir));
  },
  'duplicate-cue': (el) => svc().duplicateCue(eventIdNow(), cueOf(el)),
  'delete-cue': async (el) => {
    const title = $('.cue-title', el.closest('[data-cue]'))?.textContent ?? '';
    if (!(await confirmDialog(`Baustein „${title}“ löschen?`, 'Löschen', true))) return;
    await svc().deleteCue(eventIdNow(), cueOf(el));
  },
  'copy-script': openCopyScript,
  'add-cue-block': async (el) => {
    let team = el.dataset.team;
    if (!team) {
      team = (await textDialog('Für welches Team?', '', 'z. B. Kamera, Moderation'))?.trim();
      if (!team) return;
    }
    const box = $('#cue-blocks');
    box.insertAdjacentHTML('beforeend', blockRow({ team }));
    $('.cue-block-row:last-child .b-text', box).focus();
  },
  'remove-cue-block': (el) => el.closest('.cue-block-row').remove(),
});

// Farbe der Zeile passt sich an, während man das Team eintippt.
registerChanges({
  'cue-block-team': (el) => el.closest('.cue-block-row').style.setProperty('--th', teamHue(el.value)),
});
