// Veranstaltung › Reiter „Ablauf“ (Live-Script): den Ablauf im Baukasten planen.
//
// Jeder Baustein (Cue) ist ein Punkt im Ablauf, z. B. „Begrüßung“ oder
// „Szene 3 – Der Balkon“. Darin stehen ein Hinweis für alle, Anweisungen je
// Team (Licht, Ton, Stage …) und optional das Textbuch: was jede Rolle sagt,
// Regieanweisungen und Technik-Cues genau an der richtigen Stelle im Text.
// Bausteine der Art „Akt / Abschnitt“ gliedern lange Stücke; sie lassen sich
// zuklappen. Suche und „Kompakt“ helfen bei großen Abläufen.
// Während der Veranstaltung schaltet die Regie durch (views/live.js).
//
// Die Darstellung eines Cues (cueBlocksHtml, scriptLinesHtml, teamPill …)
// benutzt auch die Live-Ansicht.

import { SUGGESTED_TEAMS } from '../../shared/inventory.js';
import {
  CUE_TYPES, CUE_TYPE, liveState, scriptTeams, scriptRoles, plannedTimes, totalMinutes, teamHue, blockMatches,
  isSection, cueNumbers, groupBySection, parseScript, formatScript, cueSearchText,
  cueSeconds, durationText, parseDuration, formatDurationInput, CUE_COLORS, cueColors,
  cueGroups, scriptGroups, isStageLine,
} from '../../shared/script.js';
import { readAblauf, exportAblauf, ablaufToText, ablaufSummary, aiPrompt } from '../../shared/ablauf.js';
import { saveFile } from '../storage/file-sync.js';
import { $, $$, esc, toast, confirmDialog, textDialog, registerActions, registerChanges, loginHint, plural, fmtDate, today, icon, trashToast } from '../ui.js';

let ctx;
const svc = () => ctx.backend.service;

export function initScript(context) {
  ctx = context;
  $('#cue-form').addEventListener('submit', saveCue);
  $('#copy-script-form').addEventListener('submit', submitCopyScript);
  $('#ablauf-form').addEventListener('submit', submitImport);
  // „⋯“-Menü eines Bausteins: Klick daneben oder auf einen Eintrag schließt es.
  document.addEventListener('click', (e) => {
    for (const d of $$('details.cue-more[open]')) if (!d.contains(e.target) || e.target.closest('.menu-item')) d.open = false;
  });
}

// Einstellungen dieses Geräts (nur Darstellung).
const pref = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(`technik-inventar:${key}`)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(`technik-inventar:${key}`, JSON.stringify(value)); } catch { /* egal */ } },
};

// ---------- Bausteine der Darstellung (auch für die Live-Ansicht) ----------

export const teamStyle = (team) => `style="--th:${teamHue(team)}"`;
export const teamPill = (team) => `<span class="team-pill" ${teamStyle(team)}>${esc(team)}</span>`;
export const cueIcon = (cue) => `<span class="cue-ico" title="${esc(CUE_TYPE[cue.type]?.label ?? '')}" aria-hidden="true">${CUE_TYPE[cue.type]?.icon ?? '🎬'}</span>`;
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

/** „👯 Tanz 5b · Chor“ – wer in diesem Baustein auftritt (leer, wenn niemand eingetragen ist). */
export const groupsHtml = (cue, { mark = '' } = {}) => (cueGroups(cue).length ? `
  <span class="cue-groups" title="Auftritt"><span aria-hidden="true">👯</span> ${cueGroups(cue).map((g) => `<span class="group-pill ${mark && same(mark, g) ? 'on' : ''}">${esc(g)}</span>`).join('')}</span>` : '');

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

/**
 * Das Textbuch eines Cues.
 *   teams     – Technik-Zeilen anderer Teams ausblenden (leer = alle zeigen)
 *   current   – Index der Zeile, an der die Regie steht (davor = schon gesprochen)
 *   clickable – Regie: Zeile antippen = „hier sind wir“ (nur Text und Regieanweisungen,
 *               die Technik-Zeilen sind für die Teams und werden übersprungen)
 *   micOf     – Name → Mikrofon (Mikrofon-Belegung), steht klein neben dem Namen
 */
export function scriptLinesHtml(lines, { teams = [], current = null, clickable = false, big = false, micOf = null } = {}) {
  if (!lines?.length) return '';
  return `<ol class="script-lines ${big ? 'big' : ''}">${lines.map((l, i) => {
    if (l.kind === 'tech' && !blockMatches(l, teams)) return '';
    const state = current === null ? '' : i === current ? 'is-line' : i < current ? 'is-past' : '';
    const attrs = `data-line="${esc(l.id)}" ${clickable && isStageLine(l) ? 'data-action="live-line" role="button" tabindex="0"' : ''}`;
    if (l.kind === 'tech') {
      return `<li class="sl sl-tech ${state}" ${teamStyle(l.team)} ${attrs}>${teamPill(l.team)}${l.ref ? ` <span class="cue-ref">${esc(l.ref)}</span>` : ''} <span class="sl-text">${esc(l.text)}</span></li>`;
    }
    if (l.kind === 'direction') return `<li class="sl sl-direction ${state}" ${attrs}><span class="sl-text">${esc(l.text)}</span></li>`;
    return `<li class="sl sl-dialog ${state}" ${attrs}>
      <span class="sl-speaker" ${teamStyle(l.speaker)}>${esc(l.speaker)}${micOf?.(l.speaker) ? ` <span class="sl-mic" title="Mikrofon">🎙 ${esc(micOf(l.speaker))}</span>` : ''}</span><span class="sl-text">${esc(l.text)}</span></li>`;
  }).join('')}</ol>`;
}

/** „42 Zeilen · Romeo, Julia +2 · 3 Technik-Cues“ */
export function linesSummary(lines = []) {
  if (!lines.length) return '';
  const roles = [];
  for (const l of lines) if (l.kind === 'dialog' && !roles.some((r) => same(r, l.speaker))) roles.push(l.speaker);
  const tech = lines.filter((l) => l.kind === 'tech').length;
  return [
    plural(lines.length, 'Zeile', 'Zeilen'),
    roles.length ? roles.slice(0, 3).join(', ') + (roles.length > 3 ? ` +${roles.length - 3}` : '') : '',
    tech ? plural(tech, 'Technik-Cue', 'Technik-Cues') : '',
  ].filter(Boolean).join(' · ');
}

/** „19:05“ bzw. „ca. 19:10“ und „5 Min.“ bzw. „3:42 Min.“ */
export function cueTimeText(cue, planned) {
  return [
    planned?.time ? `${planned.estimated ? 'ca. ' : ''}${planned.time}` : '',
    durationText(cueSeconds(cue)),
  ].filter(Boolean).join(' · ');
}

// ---------- Reiter „Ablauf“ ----------

let searchIndex = new Map(); // cue id -> Suchtext (für die Suche ohne neu zu zeichnen)

export function sectionScript(event) {
  const edit = ctx.canEdit();
  const st = liveState(event);
  const times = plannedTimes(event.cues);
  const numbers = cueNumbers(event.cues);
  const minutes = totalMinutes(event.cues);
  const teams = scriptTeams(event);
  const roles = scriptRoles(event);
  const compact = pref.get('scriptCompact', false);
  const collapsed = new Set(pref.get('collapsedSections', []));
  const playable = event.cues.filter((c) => !isSection(c)).length;
  searchIndex = new Map(event.cues.map((c) => [c.id, cueSearchText(c)]));
  const colors = cueColors(event.cues);
  const colorAttr = (cue) => (colors.get(cue.id) ? `style="--cue-color: ${esc(colors.get(cue.id))}"` : '');

  const liveLinks = `
    <button class="btn" data-action="ablauf-open" title="Ablauf als Datei exportieren oder z. B. aus einem KI-Ablaufplan importieren">⇅ Import / Export</button>
    <a class="btn" href="#/live/${esc(event.id)}">${icon('monitor')} Live-Ansicht</a>
    ${ctx.canRegie() ? `<a class="btn primary" href="#/live/${esc(event.id)}/regie">${icon('clapper')} Regie</a>` : ''}`;

  const tools = (cue, i) => (edit ? `<div class="cue-tools">
        <button class="seg ghost" data-action="edit-cue" title="Bearbeiten" aria-label="Bearbeiten">✎</button>
        <button class="seg ghost" data-action="move-cue" data-dir="-1" title="Nach oben" aria-label="Nach oben" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button class="seg ghost" data-action="move-cue" data-dir="1" title="Nach unten" aria-label="Nach unten" ${i === event.cues.length - 1 ? 'disabled' : ''}>↓</button>
        <details class="cue-more">
          <summary class="seg ghost" title="Mehr" aria-label="Mehr: einfügen, kopieren, löschen">${icon('more')}</summary>
          <div class="cue-menu card">
            <button class="menu-item" data-action="insert-cue">＋ Baustein danach einfügen</button>
            <button class="menu-item" data-action="duplicate-cue">⧉ Kopieren</button>
            <button class="menu-item danger" data-action="delete-cue">✕ Löschen</button>
          </div>
        </details>
      </div>` : '');

  const cueHtml = ({ cue, index: i }, hidden) => {
    const live = i === st.index && st.status === 'running';
    return `
    <li class="card cue ${live ? 'is-current' : ''} ${colors.has(cue.id) ? 'has-color' : ''}" ${colorAttr(cue)} data-cue="${esc(cue.id)}" data-version="${cue.version}" ${hidden ? 'hidden data-collapsed' : ''}>
      <span class="cue-num">${numbers.get(cue.id)}</span>
      <div class="cue-body">
        <div class="cue-head">
          ${cueIcon(cue)}
          <strong class="cue-title">${esc(cue.title)}</strong>
          ${live ? '<span class="pill pill-live">Jetzt live</span>' : ''}
          <span class="cue-time muted small">${esc(cueTimeText(cue, times[i]))}</span>
        </div>
        ${compact ? `<p class="muted small cue-meta">${[cue.blocks.length ? plural(cue.blocks.length, 'Anweisung', 'Anweisungen') : '', linesSummary(cue.lines)].filter(Boolean).join(' · ')}</p>` : `
          ${cue.notes ? `<p class="cue-notes">${esc(cue.notes)}</p>` : ''}
          ${cueGroups(cue).length ? `<p class="cue-meta">${groupsHtml(cue)}</p>` : ''}
          ${cueBlocksHtml(cue)}
          ${cue.lines.length ? `<details class="cue-script"><summary>📜 Textbuch: ${esc(linesSummary(cue.lines))}</summary>${scriptLinesHtml(cue.lines)}</details>` : ''}`}
      </div>
      ${tools(cue, i)}
    </li>`;
  };

  const sectionHtml = (group) => {
    const s = group.section;
    const closed = collapsed.has(s.id);
    const here = st.status === 'running' && st.section?.id === s.id;
    return `
    <li class="cue-section ${here ? 'is-here' : ''} ${s.color ? 'has-color' : ''}" ${colorAttr(s)} data-cue="${esc(s.id)}" data-version="${s.version}" data-section>
      <button class="section-toggle" data-action="toggle-section" aria-expanded="${!closed}" title="${closed ? 'Aufklappen' : 'Zuklappen'}">${closed ? '▸' : '▾'}</button>
      <div class="cue-body">
        <div class="cue-head">
          <strong class="cue-title">${esc(s.title)}</strong>
          ${here ? '<span class="pill pill-live">Hier sind wir</span>' : ''}
          <span class="muted small">${plural(group.cues.length, 'Baustein', 'Bausteine')}</span>
        </div>
        ${s.notes && !compact ? `<p class="cue-notes muted">${esc(s.notes)}</p>` : ''}
      </div>
      ${tools(s, group.start)}
    </li>`;
  };

  const groups = groupBySection(event.cues);
  const listHtml = groups.map((g) => (g.section ? sectionHtml(g) : '') + g.cues.map((c) => cueHtml(c, g.section && collapsed.has(g.section.id))).join('')).join('');
  const sections = groups.filter((g) => g.section);

  const palette = edit ? `
    <section class="card pad palette">
      <strong>Baustein hinzufügen</strong>
      <div class="chips">${CUE_TYPES.map((t) => `<button class="chip" data-action="add-cue" data-type="${t.id}">${t.icon} ${esc(t.label)}</button>`).join('')}</div>
      <p class="muted small">Für Theater: „Akt / Abschnitt“ gliedert das Stück, in jede „Szene“ kommt der Text der Rollen.</p>
    </section>` : '';

  return `
    <div class="toolbar">
      <p class="muted small">Plant hier vorab den Ablauf: was wann passiert, was Licht, Ton, Stage … dabei tun und – bei Theater – wer welchen Text spricht.
        Während der Veranstaltung schaltet die Regie weiter, und alle sehen live, wo ihr gerade seid.</p>
      <div class="toolbar-actions">${liveLinks}</div>
    </div>
    ${edit ? '' : loginHint('Um das Live-Script zu bearbeiten,')}
    ${st.status === 'running' ? `<p class="live-banner"><span class="live-dot"></span> Läuft gerade: <strong>${st.number}. ${esc(st.current?.title ?? '')}</strong>${st.live.by ? ` · Regie: ${esc(st.live.by.name)}` : ''}</p>` : ''}
    ${event.cues.length ? `
      <p class="muted small">${plural(playable, 'Baustein', 'Bausteine')}${sections.length ? ` in ${plural(sections.length, 'Abschnitt', 'Abschnitten')}` : ''}${minutes ? ` · ca. ${minutes} Min.` : ''}${roles.length ? ` · ${plural(roles.length, 'Rolle', 'Rollen')}` : ''}${teams.length ? ` · Teams: ${teams.map(teamPill).join(' ')}` : ''}</p>
      <div class="script-tools">
        <input type="search" class="script-search" placeholder="Im Ablauf suchen (Titel, Text, Rolle, Cue-Nr.) …" data-input="script-search" aria-label="Im Ablauf suchen">
        <label class="toggle"><input type="checkbox" data-change="script-compact" ${compact ? 'checked' : ''}> Kompakt</label>
        ${sections.length > 1 ? `<button class="btn small" data-action="toggle-all-sections">${sections.every((g) => collapsed.has(g.section.id)) ? 'Alle aufklappen' : 'Alle zuklappen'}</button>` : ''}
      </div>
      ${sections.length > 1 ? `<div class="chips section-jump">${sections.map((g) => `<button class="chip" data-action="jump-section" data-section-id="${esc(g.section.id)}">${esc(g.section.title)}</button>`).join('')}</div>` : ''}
      <p class="muted small script-nohit" hidden>Nichts gefunden.</p>
      <ol class="cue-list">${listHtml}</ol>` : `
      <p class="empty">Noch kein Ablauf geplant.${edit ? ' Wähle unten einen Baustein, z. B. „Einlass“, „Moderation“ oder für Theater „Akt / Abschnitt“ und „Szene“ – oder <button class="link" data-action="ablauf-open">importiere einen fertigen Ablauf</button> (z. B. von einer KI aus dem Skript erstellt).' : ''}</p>`}
    ${palette}
    ${edit ? '<p class="small"><button class="link" data-action="copy-script">Ablauf aus einer anderen Veranstaltung übernehmen …</button></p>' : ''}`;
}

/** Suche im Ablauf: blendet Bausteine aus, ohne neu zu zeichnen. */
function filterScript(query) {
  const q = query.trim().toLowerCase();
  const items = $$('.cue-list > li');
  let hits = 0;
  let sectionLi = null;
  let sectionHit = false;
  const closeSection = () => { if (sectionLi) sectionLi.hidden = Boolean(q) && !sectionHit; };
  for (const li of items) {
    if (li.dataset.section !== undefined) {
      closeSection();
      sectionLi = li;
      sectionHit = Boolean(q) && searchIndex.get(li.dataset.cue)?.includes(q);
      continue;
    }
    if (!q) { li.hidden = li.dataset.collapsed !== undefined; continue; }
    const hit = searchIndex.get(li.dataset.cue)?.includes(q) ?? false;
    li.hidden = !hit;
    if (hit) { hits += 1; sectionHit = true; const d = $('details', li); if (d) d.open = true; }
  }
  closeSection();
  const none = $('.script-nohit');
  if (none) none.hidden = !q || hits > 0;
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

/** Zeigt unter dem Textbuch, was die App daraus liest. */
function updateScriptInfo() {
  const area = $('#cue-form [name=scriptText]');
  const lines = parseScript(area.value);
  const info = $('#cue-script-info');
  info.textContent = lines.length ? `Erkannt: ${linesSummary(lines)}` : 'Noch kein Text.';
}

/** Unter dem Feld „Dauer“: so hat die App die Eingabe verstanden. */
const DURATION_INFO = 'Ohne Uhrzeit rechnet die App sie aus dem Baustein davor (Uhrzeit + Dauer) aus. Bei Musik, Tanz oder Video die genaue Länge eintragen (z. B. 3:42) – dann sehen live alle, wie lange es noch läuft.';
function updateDurationInfo() {
  const input = $('#cue-form [name=duration]');
  const info = $('#cue-duration-info');
  if (!input || !info) return;
  const sec = parseDuration(input.value);
  const bad = sec === undefined;
  input.setCustomValidity(bad ? 'Bitte Minuten (z. B. 5) oder Minuten:Sekunden (z. B. 3:42) eingeben.' : '');
  info.classList.toggle('field-error', bad);
  info.textContent = bad ? 'Nicht verstanden – bitte Minuten (z. B. 5) oder Minuten:Sekunden (z. B. 3:42) eingeben.'
    : sec !== null && !/^\d+$/.test(input.value.trim()) ? `= ${sec < 60 ? `${sec} Sek.` : `${Math.floor(sec / 60)} Min.${sec % 60 ? ` ${sec % 60} Sek.` : ''}`} – live sehen alle, wie lange es noch läuft.`
      : DURATION_INFO;
}

function setDialogType(type) {
  const form = $('#cue-form');
  form.dataset.section = CUE_TYPE[type]?.section ? 'yes' : '';
  form.dataset.type = type;
  $('#cue-color-info').textContent = CUE_TYPE[type]?.section
    ? 'Gilt oben im Fortschrittsbalken der Live-Ansicht für alle Bausteine in diesem Akt, die keine eigene Farbe haben.'
    : 'So erscheint der Baustein oben im Fortschrittsbalken der Live-Ansicht. Ohne eigene Farbe gilt die des Akts darüber.';
}

/** Farbauswahl im Baustein-Dialog: keine · Vorschläge · eigene Farbe. */
function colorPickerHtml(current = '') {
  const preset = CUE_COLORS.some((c) => c.value === current);
  const custom = current && !preset;
  const swatch = (value, label, inner = '') => `
    <label class="cue-swatch ${value ? '' : 'none'}" title="${esc(label)}" ${value && value !== 'custom' ? `style="--sw: ${esc(value)}"` : ''}>
      <input type="radio" name="color" value="${esc(value)}" ${(value === current && !custom) || (value === 'custom' && custom) ? 'checked' : ''} aria-label="${esc(label)}">
      ${inner}
    </label>`;
  return swatch('', 'Keine Farbe', '<span>–</span>')
    + CUE_COLORS.map((c) => swatch(c.value, c.label)).join('')
    + `<label class="cue-swatch custom" title="Eigene Farbe">
        <input type="radio" name="color" value="custom" ${custom ? 'checked' : ''} aria-label="Eigene Farbe">
        <input type="color" name="colorCustom" value="${esc(custom ? current : '#64748b')}" data-change="cue-color-custom" aria-label="Eigene Farbe wählen">
      </label>`;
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
  const sectionCount = event.cues.filter(isSection).length;
  const defaultTitle = t === 'programm' ? '' : t === 'abschnitt' ? `${sectionCount + 1}. Akt` : CUE_TYPE[t].label;
  $('h2', dlg).textContent = cue ? 'Baustein bearbeiten' : `Neuer Baustein: ${CUE_TYPE[t]?.label ?? ''}`;
  form.elements.type.innerHTML = CUE_TYPES.map((x) => `<option value="${x.id}" ${x.id === t ? 'selected' : ''}>${x.icon} ${esc(x.label)}</option>`).join('');
  form.elements.title.value = cue?.title ?? defaultTitle;
  form.elements.time.value = cue?.time ?? '';
  form.elements.duration.value = formatDurationInput(cueSeconds(cue));
  updateDurationInfo();
  form.elements.notes.value = cue?.notes ?? '';
  form.elements.groups.value = cueGroups(cue).join(', ');
  const known = scriptGroups(event);
  $('#cue-group-add', dlg).innerHTML = known.length
    ? `<span class="muted small">Bisher:</span> ${known.slice(0, 12).map((g) => `<button type="button" class="chip" data-action="add-cue-group" data-group="${esc(g)}">+ ${esc(g)}</button>`).join('')}`
    : '';
  $('#cue-colors', dlg).innerHTML = colorPickerHtml(cue?.color ?? '');
  form.elements.scriptText.value = formatScript(cue?.lines ?? []);
  // Bei Szenen ist das Textbuch gleich offen, sonst eingeklappt (wenn leer).
  $('#cue-script-box', dlg).open = Boolean(cue?.lines?.length) || t === 'szene';
  setDialogType(t);
  updateScriptInfo();
  const teams = await knownTeams(event);
  $('#team-options').innerHTML = teams.map((x) => `<option value="${esc(x)}">`).join('');
  $('#role-hint', dlg).textContent = scriptRoles(event).length ? `Rollen bisher: ${scriptRoles(event).slice(0, 12).join(', ')}` : '';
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
  const input = {
    type: f.type.value, title: f.title.value, time: f.time.value, duration: f.duration.value, notes: f.notes.value,
    color: f.color.value === 'custom' ? f.colorCustom.value : f.color.value,
    groups: f.groups.value,
    blocks, scriptText: f.scriptText.value,
  };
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

// ---------- Dialog: Import / Export (Austauschformat, shared/ablauf.js) ----------

const slug = (s) => String(s || 'ablauf').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'ablauf';

async function openAblaufDialog() {
  const dlg = $('#ablauf-dialog');
  const form = $('form', dlg);
  form.reset();
  dlg.dataset.event = eventIdNow();
  dlg.dataset.fileName = '';
  dlg.classList.toggle('can-edit', ctx.canEdit());
  const event = await svc().getEvent(dlg.dataset.event);
  for (const b of $$('[data-action="ablauf-export"], [data-action="ablauf-copy-json"]', dlg)) b.disabled = !event.cues.length;
  updateImportPreview();
  dlg.showModal();
}

function updateImportPreview() {
  const dlg = $('#ablauf-dialog');
  const text = $('[name=ablauf]', dlg).value;
  const box = $('#ablauf-preview');
  const submit = $('button[type=submit]', dlg);
  submit.disabled = true;
  if (!text.trim()) { box.innerHTML = ''; return; }
  try {
    const { cues, warnings, title, source } = readAblauf(text);
    box.innerHTML = `<p class="ablauf-ok">✓ ${source === 'text' ? 'Ablauf-Text' : 'JSON'} erkannt${title ? `: <strong>${esc(title)}</strong>` : ''} – ${esc(ablaufSummary(cues))}</p>
      ${warnings.length ? `<ul class="ablauf-warn">${warnings.slice(0, 6).map((w) => `<li>${esc(w)}</li>`).join('')}${warnings.length > 6 ? `<li>… und ${warnings.length - 6} weitere</li>` : ''}</ul>` : ''}`;
    submit.disabled = false;
  } catch (err) {
    box.innerHTML = `<p class="ablauf-err">${esc(err.message)}</p>`;
  }
}

async function submitImport(e) {
  e.preventDefault();
  const dlg = $('#ablauf-dialog');
  const f = e.target.elements;
  const mode = f.mode.value;
  const event = await svc().getEvent(dlg.dataset.event);
  if (mode === 'replace' && event.cues.length
    && !(await confirmDialog(`Den bisherigen Ablauf (${plural(event.cues.length, 'Baustein', 'Bausteine')}) ersetzen? Bausteine, die nicht in der Datei stehen, sind danach weg.`, 'Ersetzen', true))) return;
  try {
    const result = await svc().importScript(dlg.dataset.event, f.ablauf.value, { mode, fileName: dlg.dataset.fileName });
    dlg.close();
    toast(`Ablauf importiert: ${ablaufSummary(result.event.cues.slice(mode === 'replace' ? 0 : -result.imported))}.${result.warnings.length ? ` ${plural(result.warnings.length, 'Hinweis', 'Hinweise')} – bitte kurz prüfen.` : ''}`);
  } catch (err) { ctx.handleError(err); }
}

async function exportFile(as) {
  const event = await svc().getEvent($('#ablauf-dialog').dataset.event);
  const doc = exportAblauf(event);
  const name = `ablauf-${slug(event.title)}-${today()}`;
  if (as === 'text') await saveFile(new Blob([ablaufToText(doc)], { type: 'text/plain;charset=utf-8' }), `${name}.txt`);
  else await saveFile(new Blob([`${JSON.stringify(doc, null, 2)}\n`], { type: 'application/json' }), `${name}.json`);
}

async function copyText(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    // Ältere Browser / ohne Freigabe: über ein unsichtbares Textfeld kopieren.
    const area = Object.assign(document.createElement('textarea'), { value: text });
    area.style.cssText = 'position:fixed;opacity:0;inset:0';
    ($('dialog[open]') ?? document.body).append(area);
    area.select();
    const ok = document.execCommand?.('copy');
    area.remove();
    toast(ok ? done : 'Kopieren hat nicht geklappt – bitte den Export als Datei nehmen.', ok ? 'info' : 'error');
  }
}

function pickAblaufFile() {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,.txt,.md,application/json,text/plain,text/markdown' });
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > 5_000_000) { toast('Die Datei ist zu groß (höchstens 5 MB).', 'error'); return; }
    const dlg = $('#ablauf-dialog');
    $('[name=ablauf]', dlg).value = await file.text();
    dlg.dataset.fileName = file.name;
    updateImportPreview();
  });
  input.click();
}

// ---------- Aktionen ----------

const eventIdNow = () => $('#event-view').dataset.event;
const cueOf = (el) => el.closest('[data-cue]').dataset.cue;

registerActions({
  'add-cue': (el) => openCueDialog({ eventId: eventIdNow(), type: el.dataset.type }),
  'insert-cue': (el) => openCueDialog({ eventId: eventIdNow(), afterId: cueOf(el), type: $(`[data-cue="${cueOf(el)}"]`)?.dataset.section !== undefined ? 'szene' : 'programm' }),
  'edit-cue': (el) => openCueDialog({ eventId: eventIdNow(), cueId: cueOf(el) }),
  'move-cue': async (el) => {
    const event = await svc().getEvent(eventIdNow());
    const index = event.cues.findIndex((c) => c.id === cueOf(el));
    await svc().moveCue(event.id, cueOf(el), index + Number(el.dataset.dir));
  },
  'duplicate-cue': (el) => svc().duplicateCue(eventIdNow(), cueOf(el)),
  'delete-cue': async (el) => {
    const title = $('.cue-title', el.closest('[data-cue]'))?.textContent ?? '';
    if (!(await confirmDialog(`Baustein „${title}“ löschen? Er liegt danach 30 Tage im Papierkorb.`, 'Löschen', true))) return;
    const cueId = cueOf(el);
    await svc().deleteCue(eventIdNow(), cueId);
    trashToast(svc(), title, cueId);
  },
  'copy-script': openCopyScript,
  'ablauf-open': openAblaufDialog,
  'ablauf-export': (el) => exportFile(el.dataset.as),
  'ablauf-copy-json': async () => {
    const event = await svc().getEvent($('#ablauf-dialog').dataset.event);
    await copyText(JSON.stringify(exportAblauf(event), null, 2), 'Ablauf als JSON kopiert.');
  },
  'ablauf-pick': pickAblaufFile,
  'ablauf-prompt': async () => {
    const event = await svc().getEvent($('#ablauf-dialog').dataset.event);
    const teams = await knownTeams(event);
    await copyText(aiPrompt({ teams: teams.slice(0, 6) }), 'Vorlage kopiert. In den KI-Chat einfügen, Skript dahinter setzen, Antwort hier einfügen.');
  },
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
  // Gruppe aus „Bisher:“ ins Feld „Wer tritt auf?“ übernehmen.
  'add-cue-group': (el) => {
    const input = $('#cue-form [name=groups]');
    const list = input.value.split(',').map((x) => x.trim()).filter(Boolean);
    if (!list.some((x) => same(x, el.dataset.group))) list.push(el.dataset.group);
    input.value = list.join(', ');
  },
  'toggle-section': (el) => {
    const id = cueOf(el);
    const set = new Set(pref.get('collapsedSections', []));
    if (set.has(id)) set.delete(id); else set.add(id);
    pref.set('collapsedSections', [...set]);
    ctx.render();
  },
  'toggle-all-sections': () => {
    const ids = $$('.cue-list [data-section]').map((li) => li.dataset.cue);
    const set = new Set(pref.get('collapsedSections', []));
    const allClosed = ids.every((id) => set.has(id));
    for (const id of ids) { if (allClosed) set.delete(id); else set.add(id); }
    pref.set('collapsedSections', [...set]);
    ctx.render();
  },
  'jump-section': (el) => {
    const id = el.dataset.sectionId;
    const set = new Set(pref.get('collapsedSections', []));
    if (set.delete(id)) { pref.set('collapsedSections', [...set]); ctx.render().then(() => $(`[data-cue="${id}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })); return; }
    $(`[data-cue="${id}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  },
  'script-help': () => {
    const area = $('#cue-form [name=scriptText]');
    if (area.value.trim()) return;
    area.value = 'ROMEO: Doch still, was schimmert durch das Fenster dort?\n(Julia erscheint auf dem Balkon.)\n@Licht (LX 14): Mondlicht auf den Balkon\nJULIA: Ach, Romeo!\n';
    updateScriptInfo();
  },
});

registerChanges({
  // Farbe der Zeile passt sich an, während man das Team eintippt.
  'cue-block-team': (el) => el.closest('.cue-block-row').style.setProperty('--th', teamHue(el.value)),
  'cue-script': () => updateScriptInfo(),
  'cue-duration': () => updateDurationInfo(),
  'cue-type': (el) => setDialogType(el.value),
  // Eigene Farbe gewählt → auch „eigene Farbe“ ankreuzen.
  'cue-color-custom': (el) => { const r = el.closest('.cue-swatch').querySelector('input[type=radio]'); r.checked = true; },
  'script-search': (el) => filterScript(el.value),
  'ablauf-preview': () => updateImportPreview(),
  'script-compact': (el) => { pref.set('scriptCompact', el.checked); ctx.render(); },
});
