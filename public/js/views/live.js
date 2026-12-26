// Live-Ansicht und Regie (#/live/<id> bzw. #/live/<id>/regie).
//
// Live-Ansicht: für die Technik-Crew auf jedem Gerät (Handy, iPad, Laptop).
//   Aufgebaut wie ein Show-Monitor:
//   - Kopf: Veranstaltung, Status, Uhr und wie lange die Show schon läuft,
//     darunter alle Bausteine als Blöcke, ganz in ihrer Farbe (Dialog „Farbe“);
//     der laufende ist größer und umrandet.
//   - Knopf „Nach unten“: Kopf und Blöcke wandern an den unteren Rand, damit
//     das Textbuch so weit oben wie möglich steht (je Gerät gemerkt, für
//     Live-Ansicht und Regie getrennt).
//   - „Anweisungen für“: welche Teams man sehen will (Licht, Ton …).
//     Angemeldete sehen zuerst ihre eigenen Team-Labels.
//   - JETZT: der laufende Baustein groß, mit Restzeit (bei eingetragener Dauer,
//     z. B. Song 3:42 – zählt herunter, danach Überzeit) bzw. Laufzeit,
//     den Anweisungen fürs eigene Team und – falls vorhanden – dem Textbuch
//     mit der Zeile, an der die Regie steht.
//   - Daneben ACHTUNG / ALS NÄCHSTES (Standby, mit „beginnt in ca. …“, wenn
//     die Dauer bekannt ist), „Dein nächster Einsatz“ und die nächsten
//     Bausteine; darunter der ganze Ablauf als kompakte Liste.
//   - Hat der laufende Baustein eine Dauer, steht die Restzeit auch oben in
//     der Kopfleiste (auch im Vollbild sichtbar).
//   Schauspielerinnen und Schauspieler benutzen die App nicht – es gibt
//   deshalb keine Rollenauswahl, das Textbuch dient nur der Orientierung.
//
// Für eine Gruppe: Stehen bei Bausteinen Auftritts-Gruppen („Wer tritt auf?“,
//   z. B. Tanz 5b, Chor), gibt es neben „Anweisungen für“ ein kleines
//   Auswahlfeld. Ist ein Gerät (z. B. ein iPad hinter der Bühne) auf eine
//   Gruppe gestellt (je Gerät gemerkt), bleibt die Live-Ansicht wie sonst, nur
//   ohne Technik-Anweisungen; oben steht dauerhaft, wann die Gruppe dran ist
//   („Euer Auftritt: 6. …, 3 Bausteine davor“, „bereit machen!“, „Ihr seid
//   dran!“). Tänzerinnen und Tänzer brauchen dafür keine Rollen im Textbuch.
//
// Regie: wie die Live-Ansicht, dazu GO (nächster Baustein), Zurück, Springen,
//   Beenden – und im Textbuch Zeile für Zeile mitgehen (Zeile antippen oder
//   ↓/↑; nur Text und Regieanweisungen, Technik-Zeilen werden übersprungen). Bedienbar auch mit Tastatur oder einer Presenter-Fernbedienung.
//   „Zeit neu starten“ zählt die Restzeit ab jetzt, falls die Musik erst nach dem GO
//   gestartet wurde.
//
// Am Computer und iPad quer füllt die Ansicht genau den Bildschirm (lange Texte
//   scrollen in ihrer Karte), der ganze Ablauf steht darunter. Die Knöpfe der
//   Regie bleiben immer unten im Bild.
//
// Vollbild (Knopf im Kopf): schaltet – wo das Gerät es kann – das echte Vollbild
//   des Browsers ein und lässt den Ablauf darunter weg, damit nichts verrutscht.
//   Beenden: Knopf, Esc oder Seite verlassen.
//
// Echtzeit: Mit Server kommt jeder Klick der Regie sofort auf alle Geräte
// (backend.onLive, Server-Sent Events). Ohne Server nur in anderen Tabs
// desselben Geräts.

import {
  liveState, liveMarker, scriptTeams, nextCueFor, blocksFor, techLinesFor, cueHasTeam,
  plannedTimes, cueNumbers, groupBySection, isSection, LIVE_STATUS_LABEL,
  cueSeconds, cueEndsAt, startsAt, durationText, cueColors,
  isStageLine, stageLinePosition, scriptGroups, cueHasGroup, nextGroupCue, readyState,
} from '../../shared/script.js';
import { $, $$, esc, icon, toast, confirmDialog, registerActions, registerChanges, loginHint, plural, today, fmtDate } from '../ui.js';
import { showFor, showAfter, sessionText, sessionTitle } from '../../shared/sessions.js';
import { micsFor, micsInCue, wearerLabel, micName, micsEnabled, wantsMics, isMicTeam, MIC_TEAM } from '../../shared/mics.js';
import { hasRuns } from './runs.js';
import { enterFullscreen, exitFullscreen, isFullscreen, onFullscreenChange } from '../fullscreen.js';
import { cueBlocksHtml, cueIcon, cueTimeText, teamStyle, teamPill, scriptLinesHtml, linesSummary, groupsHtml } from './script.js';

let ctx;
const svc = () => ctx.backend.service;
let busy = false;
let showDone = false; // erledigte Bausteine im Ablauf aufgeklappt?

export function initLive(context) {
  ctx = context;
  setInterval(tick, 1000);
  document.addEventListener('keydown', onKey);
  document.addEventListener('tag:rendered', (e) => {
    if (e.detail?.page === 'live') { measure(); scrollScriptToLine(); } else { shown = null; stopGlide(); }
  });
  window.addEventListener('resize', measure);
  document.addEventListener('visibilitychange', () => { wakeLock = null; syncWakeLock(); });
  // Mit Esc aus dem Browser-Vollbild: auch die Vollbild-Ansicht beenden.
  onFullscreenChange((on) => { if (!on && fullMode.browser) setFullMode(false); });
  // Live-Seite verlassen (z. B. über ←): Vollbild beenden.
  window.addEventListener('hashchange', () => { if (fullMode.on && !location.hash.startsWith('#/live/')) setFullMode(false); });
  // Esc beendet die Vollbild-Ansicht auch dort, wo es kein Browser-Vollbild gibt (iPhone).
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && fullMode.on && !$('dialog[open]')) setFullMode(false);
  });
}

// ---------- Vollbild-Ansicht ----------

const fullMode = { on: false, browser: false };

async function setFullMode(on) {
  fullMode.on = on;
  document.documentElement.classList.toggle('lv-full', on);
  if (on) {
    // Vor jedem await aufrufen: Vollbild nur direkt aus dem Klick heraus erlaubt.
    const ok = await enterFullscreen();
    fullMode.browser = ok && fullMode.on;
    if (ok && !fullMode.on) exitFullscreen();
  } else {
    const wasBrowser = fullMode.browser;
    fullMode.browser = false;
    if (wasBrowser && isFullscreen()) exitFullscreen();
  }
  if (document.body.dataset.page === 'live') ctx.render();
}

// ---------- Leiste oben oder unten? ----------

const posKey = () => `technik-inventar:${isRegiePage() ? 'regie' : 'live'}Pos`;
function barAtBottom() {
  try { return localStorage.getItem(posKey()) === 'unten'; } catch { return false; }
}

/** Höhe der Leiste unten als CSS-Variable, damit die Karten genau den Rest füllen. */
function measure() {
  const dock = $('.lv-dock');
  document.documentElement.style.setProperty('--dock-h', `${dock ? Math.ceil(dock.getBoundingClientRect().height) : 0}px`);
}

/** Schrift auf einer farbigen Fläche: dunkel oder weiß, je nachdem, was besser lesbar ist. */
function inkOn(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? '#16201d' : '#ffffff';
}

// ---------- Welche Teams will diese Person sehen? ----------
// Eigene Auswahl je Gerät – für die Regie getrennt, denn dort will man meist alles sehen.

const isRegiePage = () => Boolean($('#live-view.regie')) || /\/regie$/.test(location.hash);
const prefKey = () => `technik-inventar:${isRegiePage() ? 'regie' : 'live'}Teams`;

function chosenTeams() {
  try {
    const stored = JSON.parse(localStorage.getItem(prefKey()) ?? 'null');
    if (Array.isArray(stored)) return stored.filter((t) => typeof t === 'string');
  } catch { /* egal */ }
  // Ohne Auswahl: in der Live-Ansicht die Team-Labels der angemeldeten Person.
  return isRegiePage() ? [] : ctx.user()?.teams ?? [];
}
function saveTeams(list) {
  try { localStorage.setItem(prefKey(), JSON.stringify(list)); } catch { /* egal */ }
}
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

// ---------- Gruppen-Bildschirm (z. B. ein iPad für eine Tanzgruppe) ----------
// Je Gerät und Veranstaltung gemerkt: Das iPad hinter der Bühne bleibt auf „Tanz 5b“.

const GROUP_KEY = 'technik-inventar:liveGroups';
function readGroups() {
  try { const v = JSON.parse(localStorage.getItem(GROUP_KEY) ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
function chosenGroup(eventId, groups) {
  const name = readGroups()[eventId];
  return typeof name === 'string' ? groups.find((g) => same(g, name)) ?? null : null;
}
function saveGroup(eventId, name) {
  const all = readGroups();
  if (name) all[eventId] = name; else delete all[eventId];
  try { localStorage.setItem(GROUP_KEY, JSON.stringify(all)); } catch { /* egal */ }
}

/** Teams mit Anweisungen in einem Baustein (für die kleinen Marken in Listen). */
function cueTeams(cue) {
  const out = [];
  for (const x of [...cue.blocks, ...cue.lines.filter((l) => l.kind === 'tech')]) if (!out.some((t) => same(t, x.team))) out.push(x.team);
  return out;
}
const teamMarks = (cue, teams) => cueTeams(cue).map((t) => `<span class="team-pill ${teams.some((x) => same(x, t)) ? 'on' : ''}" ${teamStyle(t)}>${esc(t)}</span>`).join('');

// ---------- Ansicht ----------

export async function viewLive(id, mode) {
  const event = await svc().getEvent(id);
  const wantsRegie = mode === 'regie';
  const regie = wantsRegie && ctx.canRegie();
  const st = liveState(event);
  // Auftritts-Gruppen (Tanz, Chor …): ein Gerät kann auf eine Gruppe gestellt werden.
  const groups = scriptGroups(event);
  const group = wantsRegie ? null : chosenGroup(event.id, groups);
  // Für eine Gruppe keine Technik-Anweisungen – die braucht dort niemand.
  const teams = group ? [] : chosenTeams();
  const isMine = (c) => (group ? cueHasGroup(c, group) : cueHasTeam(c, teams));
  const times = plannedTimes(event.cues);
  const numbers = cueNumbers(event.cues);
  const availableTeams = [...scriptTeams(event)];
  for (const t of [...(ctx.user()?.teams ?? []), ...teams]) if (!availableTeams.some((x) => same(x, t))) availableTeams.push(t);
  // Mikrofon-Belegung eingeschaltet → eigenes Team „Mikros“ zur Auswahl.
  if (micsEnabled(event) && !availableTeams.some(isMicTeam)) availableTeams.push(MIC_TEAM);
  const offline = ctx.backend.kind === 'server' && !ctx.backend.isConnected();
  const running = st.status === 'running';

  // Mehrere Shows (mehrtägige Veranstaltung): ein Live-Script, je Show gespielt.
  const shows = (event.sessions ?? []).filter((x) => x.type === 'show');
  const clock = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const show = shows.find((x) => x.id === st.live.sessionId) ?? (st.status === 'off' ? showFor(event, today(), clock) : null);
  const nextShow = st.status === 'ended' ? showAfter(event, show) : null;
  const showLine = !shows.length ? '' : regie && st.status === 'off' && shows.length > 1 ? `
      <label class="live-show-pick">Für welche Show?
        <select data-change="live-session">${shows.map((x) => `<option value="${esc(x.id)}" ${x.id === show?.id ? 'selected' : ''}>${esc(sessionText(event, x))}${x.liveAt ? ' (gespielt)' : ''}</option>`).join('')}</select>
      </label>` : show ? `<span>${esc(sessionText(event, show))}${shows.length > 1 ? ` (${shows.indexOf(show) + 1} von ${shows.length})` : ''}</span>` : '';

  const endsAt = cueEndsAt(event);
  const isoAt = (ms) => esc(new Date(ms).toISOString());
  const statusPill = `<span class="live-status ${st.status}">${running ? '<span class="live-dot"></span>' : ''}${st.status === 'off' ? 'Bereit' : LIVE_STATUS_LABEL[st.status]}</span>`;
  // Dauer der Show. Über 12 Stunden ist der Lauf fast sicher vergessen worden
  // (z. B. nach einer Probe nicht beendet) – dann keine Riesenzahl, sondern ein Hinweis.
  const startedMs = Date.parse(st.live.startedAt ?? '');
  const elapsed = !startedMs || st.status === 'off' ? null : (running ? ctx.backend.serverNow() : Date.parse(st.live.endedAt ?? '')) - startedMs;
  const stale = elapsed !== null && elapsed > STALE_RUN_MS;
  const runtime = elapsed === null || (stale && !running) ? ''
    : stale ? `<div class="lv-clock lv-runtime"><span class="lv-k">Läuft seit</span><span class="mono">${esc(fmtDate(st.live.startedAt))}</span></div>`
      : `<div class="lv-clock lv-runtime"><span class="lv-k">${running ? 'Show läuft' : 'Dauer'}</span><span class="mono" ${running ? `data-since="${esc(st.live.startedAt)}"` : ''}>${running ? '' : esc(fmtElapsed(elapsed))}</span></div>`;
  const atBottom = barAtBottom();
  const by = st.live.by && st.status !== 'off' ? `<span class="lv-by">Regie: ${esc(st.live.by.name)}</span>` : '';
  const bar = `
    <div class="lv-bar">
      <a class="lv-btn lv-back" href="#/veranstaltungen/${esc(event.id)}/ablauf" title="Zurück zum Ablauf" aria-label="Zurück zum Ablauf">${icon('arrow-left')}</a>
      <div class="lv-titles">
        <h1>${esc(event.title)}</h1>
        <div class="lv-sub">${[showLine, by].filter(Boolean).join('')}</div>
      </div>
      ${statusPill}
      ${ctx.canRegie() ? `<div class="lv-switch">
        <a class="lv-tab ${regie ? '' : 'on'}" href="#/live/${esc(event.id)}">${icon('play')} Live-Ansicht</a>
        <a class="lv-tab ${regie ? 'on' : ''}" href="#/live/${esc(event.id)}/regie">${icon('clapper')} Regie</a>
      </div>` : ''}
      <div class="lv-clocks">
        ${endsAt !== null ? `<div class="lv-clock lv-left" data-until="${esc(new Date(endsAt).toISOString())}" data-total="${cueSeconds(st.current)}"><span class="lv-k">Restzeit</span><span class="mono" data-until-text></span></div>` : ''}
        ${runtime}
        <div class="lv-clock lv-time"><span class="lv-k">Uhrzeit</span><span class="mono" data-clock></span></div>
      </div>
      <div class="lv-tools">
        <button class="lv-btn" type="button" data-action="live-bar-pos" aria-pressed="${atBottom}" title="${atBottom ? 'Leiste und Uhr wieder nach oben' : 'Leiste und Uhr nach unten, damit das Textbuch ganz oben steht'}">${icon(atBottom ? 'to-top' : 'to-bottom')}<span>${atBottom ? 'Nach oben' : 'Nach unten'}</span></button>
        <button class="lv-btn" type="button" data-action="live-fullscreen" title="${fullMode.on ? 'Vollbild beenden (Esc)' : 'Vollbild: alles Wichtige auf einen Blick'}" aria-pressed="${fullMode.on}">${icon(fullMode.on ? 'shrink' : 'expand')}<span>${fullMode.on ? 'Beenden' : 'Vollbild'}</span></button>
      </div>
    </div>`;
  const hints = `
    ${ctx.backend.kind === 'local' ? '<p class="muted small">Ohne Server läuft das Live-Script nur auf diesem Gerät (auch in anderen Tabs). Damit alle mitlesen, die App über den gemeinsamen Server öffnen.</p>' : ''}
    ${wantsRegie && !regie && ctx.user() ? '<p class="live-hint">Die Regie dürfen nur Admins und Mitglieder mit Regie-Recht führen. Ein Admin kann es dir unter Einstellungen › Benutzer geben. Hier siehst du die Live-Ansicht.</p>' : ''}
    ${stale && running ? `<p class="live-hint">Dieser Live-Lauf läuft schon seit ${esc(fmtDate(st.live.startedAt))}. Wahrscheinlich wurde er nach einer Probe nicht beendet.${regie ? ' Mit „Zurücksetzen“ startest du neu.' : ''}</p>` : ''}
    ${offline ? '<p class="live-offline">Verbindung zum Server unterbrochen, wird neu verbunden …</p>' : ''}`;

  if (!event.cues.some((c) => !isSection(c))) {
    return `<div class="live" id="live-view" data-event="${esc(event.id)}">${bar}${hints}
      <p class="empty">Für diese Veranstaltung gibt es noch keinen Ablauf.
      <a href="#/veranstaltungen/${esc(event.id)}/ablauf">Ablauf planen</a></p></div>`;
  }

  // Vor dem Start melden sich die Teams bereit.
  const ready = readyState(event, { extra: micsEnabled(event) ? [MIC_TEAM] : [], nowMs: ctx.backend.serverNow() });

  // Fortschritt über alle Bausteine (Akte als Trenner), in den Farben der Bausteine.
  const colors = cueColors(event.cues);
  const progress = `
    <div class="lv-progress" role="img" aria-label="${running ? `Baustein ${st.number} von ${st.total}` : LIVE_STATUS_LABEL[st.status]}">
      ${event.cues.map((c, i) => {
    if (isSection(c)) return i ? '<span class="lv-seg-gap"></span>' : '';
    const color = colors.get(c.id);
    const state = st.status === 'ended' || i < st.index ? 'done' : i === st.index && running ? 'now' : '';
    return `<span class="lv-seg ${state} ${isMine(c) ? 'mine' : ''} ${color ? 'has-color' : ''}" ${color ? `style="--cue-color: ${esc(color)}; --cue-ink: ${inkOn(color)}"` : ''} title="${numbers.get(c.id)}. ${esc(c.title)}"><span>${numbers.get(c.id)}</span></span>`;
  }).join('')}
    </div>`;

  // Kleines Auswahlfeld statt einer ganzen Leiste – nimmt den anderen Monitoren keinen Platz weg.
  const groupPick = groups.length && !wantsRegie ? `
    <label class="lv-group-pick" title="Dieses Gerät für eine Gruppe (Tanz, Chor …) einstellen: Sie sieht dann immer, wann sie dran ist">
      <span class="sr-only">Gerät für eine Gruppe</span>
      <select data-change="live-group">
        <option value="">${group ? 'Keine Gruppe (alle)' : 'Für Gruppe …'}</option>
        ${groups.map((g) => `<option value="${esc(g)}" ${g === group ? 'selected' : ''}>${esc(g)}</option>`).join('')}
      </select>
    </label>` : '';

  const teamBar = group ? groupBanner(event, group, st, { numbers, times, groupPick })
    : availableTeams.length || groupPick ? `
    <div class="lv-teams" role="group" aria-label="Anweisungen für">
      ${availableTeams.length ? `<span class="lv-k">Anweisungen für</span>
      <div class="lv-chips">
        <button class="chip ${teams.length ? '' : 'on'}" data-action="live-filter" data-value=""><span>Alle<span class="d-only"> Teams</span></span></button>
        ${availableTeams.map((t) => `<button class="chip team-chip ${teams.some((x) => same(x, t)) ? 'on' : ''}" ${teamStyle(t)} data-action="live-filter" data-value="${esc(t)}">${esc(t)}</button>`).join('')}
      </div>` : ''}
      ${groupPick}
      ${regie ? '<span class="regie-keys muted" title="Tastatur oder Presenter: Leertaste, → oder Bild↓ = nächster Baustein, ← oder Bild↑ = zurück, ↓ und ↑ = Zeile im Textbuch. Zeile oder Baustein antippen, um dorthin zu springen.">Leertaste: GO, Pfeile hoch und runter: Zeile im Textbuch</span>' : ''}
    </div>` : '';

  const cur = st.current;
  const mineNow = cur && isMine(cur);
  const crumbOf = (index) => {
    const sec = groupSection(event.cues, index);
    return sec ? `<span class="lv-crumb">${esc(sec.title)}</span>` : '';
  };
  // Mit Dauer: Restzeit (zählt herunter, danach Überzeit), sonst wie lange der Baustein schon läuft.
  const timer = (iso, cue) => {
    if (!iso) return '';
    const sec = cueSeconds(cue);
    return sec ? `
    <div class="lv-timer has-dur" data-since="${esc(iso)}" data-dur="${sec}">
      <span class="lv-k" data-timer-label>Noch</span>
      <span class="mono lv-timer-text" data-timer-text></span>
      <span class="lv-timer-bar"><span data-timer-bar></span></span>
      <span class="mono muted small lv-timer-sub" data-timer-sub></span>
    </div>` : `
    <div class="lv-timer" data-since="${esc(iso)}">
      <span class="lv-k">Läuft seit</span>
      <span class="mono lv-timer-text" data-timer-text></span>
    </div>`;
  };

  // Was kommt für meine Teams als Nächstes in dieser Szene (Technik im Text)?
  const techAhead = cur && teams.length ? techLinesFor(cur, teams).find((l) => cur.lines.indexOf(l) > st.lineIndex) : null;
  // Wie viele Zeilen Text kommen bis dahin noch? (Die Regie geht nur durch Text und Regieanweisungen.)
  const techAheadIn = techAhead ? cur.lines.slice(st.lineIndex + 1, cur.lines.indexOf(techAhead)).filter(isStageLine).length : 0;
  const pos = cur ? stageLinePosition(cur.lines, st.lineIndex) : null;
  const posText = pos?.number ? `Zeile ${pos.number} von ${pos.total}` : '';
  const myBlocksNow = cur ? blocksFor(cur, teams) : [];

  // Mikrofon-Belegung: welche Mikros braucht diese Szene (aus den Namen im Textbuch)?
  // Im Textbuch neben dem Namen nur kurz: der Kanal (das braucht der Ton), sonst der Name des Mikrofons.
  // Nur für das Team „Mikros“ (nicht bei „Alle Teams“): dafür gibt es eine eigene Person.
  const showMics = micsEnabled(event) && wantsMics(teams);
  const micOf = (speaker) => !showMics ? '' : micsFor(event, speaker).map((r) => (r.channel ? `K${r.channel}` : micName(r))).join(' / ');
  const micLine = (cue, { small = false } = {}) => {
    const rows = cue && showMics ? micsInCue(event, cue) : [];
    if (!rows.length) return '';
    return `<p class="lv-mics ${small ? 'small' : ''}"><span class="lv-k">Mikrofone</span> ${rows.map((r) => `<span class="lv-mic"><strong>${esc(micName(r))}</strong>${r.channel ? ` <span class="muted">K${esc(r.channel)}</span>` : ''} ${esc(wearerLabel(r))}</span>`).join('')}</p>`;
  };

  const nowCard = running && cur ? `
    <section class="lv-card lv-now ${mineNow ? 'mine' : ''}">
      <div class="lv-now-title">
        <span class="lv-num">${st.number}</span>
        <div class="lv-now-name">
          <p class="lv-now-meta"><span class="lv-tag lv-tag-now">Jetzt</span> ${[crumbOf(st.index), `<span>${st.number} von ${st.total}</span>`, cueTimeText(cur, times[st.index]) ? `<span class="lv-planned">Geplant ${esc(cueTimeText(cur, times[st.index]))}</span>` : ''].filter(Boolean).join('')}</p>
          <h2>${esc(cur.title)}</h2>
        </div>
        ${timer(st.live.cueStartedAt, cur)}
      </div>
      ${cur.notes ? `<p class="lv-notes">${icon('info')}<span>${esc(cur.notes)}</span></p>` : ''}
      ${groupsHtml(cur) ? `<p class="lv-groups-line">${groupsHtml(cur)}</p>` : ''}
      ${micLine(cur)}
      ${cur.blocks.length && !group ? `
        <div class="lv-actions">
          ${teams.length ? `<p class="lv-k">${myBlocksNow.length ? `Deine Anweisungen, ${esc(teams.join(', '))}` : `Nichts für ${esc(teams.join(', '))} zu Beginn`}</p>` : '<p class="lv-k">Anweisungen</p>'}
          ${cueBlocksHtml(cur, { teams, big: true })}
        </div>` : ''}
      ${techAhead ? `<p class="lv-ahead"><span class="lv-ahead-k">Gleich für dich</span> ${teamPill(techAhead.team)} ${techAhead.ref ? `<span class="cue-ref">${esc(techAhead.ref)}</span>` : ''} <strong>${esc(techAhead.text)}</strong> <span class="lv-ahead-in">${techAheadIn === 0 ? 'als Nächstes im Text' : `nach ${plural(techAheadIn, 'Zeile', 'Zeilen')}`}</span></p>` : ''}
      ${cur.lines.length ? `
        <div class="lv-script">
          <div class="lv-script-head"><span class="lv-k">Textbuch${regie ? '<span class="d-only">, Zeile zum Springen antippen</span>' : ''}</span><span class="muted">${posText || linesSummary(cur.lines)}</span></div>
          <div class="script-scroll" data-script-scroll data-cue="${esc(cur.id)}">
            ${st.lineIndex < 0 ? '<p class="muted small script-start">Szene beginnt</p>' : ''}
            ${scriptLinesHtml(cur.lines, { teams: group ? ['\u0000'] : teams, current: st.lineIndex, clickable: regie, big: true, micOf })}
          </div>
        </div>` : ''}
    </section>` : st.status === 'ended' ? `
    <section class="lv-card lv-now ended">
      <div class="lv-card-head"><span class="lv-tag">Beendet</span></div>
      <h2>Alle ${st.total} Bausteine durch</h2>
      ${nextShow ? `
      <p class="muted">Danke an alle! Nächste Show: <strong>${esc(sessionText(event, nextShow))}</strong>.</p>
      ${regie ? `<p><button class="btn primary" data-action="live-next-show" data-session="${esc(nextShow.id)}">${esc(sessionTitle(event, nextShow))} vorbereiten</button></p>` : ''}` : `
      <p class="muted">Danke an alle! Jetzt geht es an den Abbau und die Rückkontrolle.</p>
      <p><a class="btn" href="#/veranstaltungen/${esc(event.id)}/rueckkontrolle">Zur Rückkontrolle</a></p>`}
      ${hasRuns(event) && !group ? `<p><a class="more" href="#/veranstaltungen/${esc(event.id)}/zeiten">Echte Zeiten ansehen</a></p>` : ''}
    </section>` : `
    <section class="lv-card lv-now waiting">
      <div class="lv-card-head"><span class="lv-tag">Bereit</span></div>
      <h2>Gleich geht’s los</h2>
      <p class="muted">${regie ? 'Mit „Start“ beginnt das Live-Script beim ersten Baustein.' : 'Sobald die Regie startet, steht hier, was gerade passiert, und daneben, was als Nächstes kommt.'}</p>
      ${times.find((t) => t.time && !t.estimated) ? `<p class="lv-start">Beginn geplant <strong class="mono">${esc(times.find((t) => t.time && !t.estimated).time)}</strong></p>` : ''}
      ${group ? '' : readyHtml(ready, { teams, regie })}
    </section>`;

  const upcoming = st.next;
  const upIndex = st.nextIndex;
  const upMine = upcoming && isMine(upcoming);
  const upAt = upcoming && running ? startsAt(event, upIndex) : null;
  const nextCard = upcoming ? `
    <section class="lv-card lv-next ${upMine ? 'mine' : ''}">
      <div class="lv-card-head">
        <span class="lv-tag ${upMine ? 'lv-tag-standby' : ''}">${upMine ? (group ? 'Achtung, gleich ihr' : 'Achtung, Standby') : st.status === 'off' ? 'Als Erstes' : 'Als Nächstes'}</span>
        ${crumbOf(upIndex)}
        ${cueTimeText(upcoming, times[upIndex]) ? `<span class="muted small lv-count">${esc(cueTimeText(upcoming, times[upIndex]))}</span>` : ''}
      </div>
      <h3><span class="lv-num small">${numbers.get(upcoming.id)}</span> ${cueIcon(upcoming)} <span>${esc(upcoming.title)}</span></h3>
      ${upAt !== null ? `<p class="lv-eta" data-until="${isoAt(upAt)}" data-total="${cueSeconds(cur) ?? ''}" data-late="jeden Moment"><span class="lv-k" data-until-label="Beginnt in ca." data-late-label="Beginnt">Beginnt in ca.</span> <strong class="mono" data-until-text></strong></p>` : ''}
      ${upcoming.notes ? `<p class="lv-notes small">${icon('info')}<span>${esc(upcoming.notes)}</span></p>` : ''}
      ${groupsHtml(upcoming) ? `<p class="lv-groups-line small">${groupsHtml(upcoming)}</p>` : ''}
      ${micLine(upcoming, { small: true })}
      ${group ? '' : cueBlocksHtml(upcoming, { teams })}
      ${upcoming.lines.length ? `<p class="muted small">Textbuch: ${esc(linesSummary(upcoming.lines))}${teams.length && techLinesFor(upcoming, teams).length ? `, ${plural(techLinesFor(upcoming, teams).length, 'Einsatz', 'Einsätze')} für dich im Text` : ''}</p>` : ''}
    </section>` : running ? `
    <section class="lv-card lv-next">
      <div class="lv-card-head"><span class="lv-tag">Als Nächstes</span></div>
      <h3>Ende</h3>
      <p class="muted small">Das ist der letzte Baustein.</p>
    </section>` : '';

  // „Dein nächster Einsatz“ – nur, wenn es nicht ohnehin schon dasteht.
  let myNextHtml = '';
  if (teams.length && st.status !== 'ended') {
    const myNext = nextCueFor(event, st.status === 'off' ? -1 : st.index, teams);
    if (myNext && myNext.index > upIndex) {
      const myAt = running ? startsAt(event, myNext.index) : null;
      myNextHtml = `<section class="lv-card lv-mine">
        <div class="lv-card-head"><span class="lv-tag lv-tag-standby">Dein nächster Einsatz</span><span class="lv-count">in ${plural(myNext.distance, 'Baustein', 'Bausteinen')}${myAt !== null ? `, <span data-until="${isoAt(myAt)}" data-late="gleich"><span data-until-label="ca." data-late-label="">ca.</span> <span class="mono" data-until-text></span></span>` : ''}</span></div>
        <h3><span class="lv-num small">${numbers.get(myNext.cue.id)}</span> ${cueIcon(myNext.cue)} <span>${esc(myNext.cue.title)}</span></h3>
        ${cueTimeText(myNext.cue, times[myNext.index]) ? `<p class="muted small">${esc(cueTimeText(myNext.cue, times[myNext.index]))}</p>` : ''}
        ${cueBlocksHtml(myNext.cue, { teams })}
      </section>`;
    } else if (!myNext && !mineNow && !(showMics && teams.every(isMicTeam))) {
      myNextHtml = `<p class="lv-quiet muted small">Für ${esc(teams.join(', '))} steht im weiteren Ablauf nichts mehr an.</p>`;
    }
  }

  // Danach: die nächsten paar Bausteine als kurze Liste.
  const later = [];
  if (st.status !== 'ended') {
    for (let i = Math.max(upIndex, 0) + 1; i < event.cues.length && later.length < 6; i++) if (!isSection(event.cues[i])) later.push(i);
  }
  const laterHtml = upcoming && later.length ? `
    <section class="lv-card lv-later">
      <div class="lv-card-head"><h4>Danach</h4><button class="more" data-action="live-show-all">Ganzer Ablauf</button></div>
      <ol class="lv-rows">${later.map((i) => rowHtml(event.cues[i], i, { numbers, times, teams, colors, isMine, regie, compact: true })).join('')}</ol>
    </section>` : '';

  const controls = regie ? `
    <div class="regie-bar">
      ${running && pos?.total ? `
      <div class="regie-lines">
        <button class="btn" data-action="live-prev-line" ${pos.hasPrev ? '' : 'disabled'}>${icon('up')} Zeile zurück</button>
        <button class="btn" data-action="live-next-line" ${pos.hasNext ? '' : 'disabled'}>${icon('down')} Nächste Zeile</button>
      </div>` : ''}
      <button class="btn regie-prev" data-action="live-prev" ${st.status === 'off' ? 'disabled' : ''}>${icon('arrow-left')} Zurück</button>
      <button class="btn primary regie-go" data-action="live-next" ${st.status === 'ended' ? 'disabled' : ''}>
        <span class="go-main">${st.status === 'off' ? 'Start' : st.next ? 'GO' : 'Beenden'}</span>
        ${st.status !== 'ended' ? `<span class="go-sub">${st.status === 'off' && ready.missing.length && ready.missing.length < ready.list.length ? `${esc(ready.missing.join(', '))} noch nicht bereit` : st.next ? `${numbers.get(st.next.id)} ${esc(st.next.title)}` : 'letzter Baustein'}</span>` : ''}
      </button>
      ${st.status === 'off' ? '' : `
      <div class="regie-more">
        ${running ? `<button class="btn" data-action="live-timer" ${cueSeconds(cur) ? '' : 'disabled'} title="Restzeit ab jetzt neu zählen, z. B. wenn die Musik erst nach dem GO gestartet wurde">${icon('rotate')} <span>Zeit neu<span class="d-only"> starten</span></span></button>` : ''}
        <button class="btn" data-action="live-reset">Zurücksetzen</button>
        ${running ? '<button class="btn danger" data-action="live-stop">Beenden</button>' : ''}
      </div>`}
    </div>`
    : wantsRegie && !ctx.user() ? loginHint('Für die Regie') : '';

  // Ganzer Ablauf: kompakte Liste, nach Akten gegliedert, Erledigtes eingeklappt.
  const doneCount = st.status === 'ended' ? st.total : event.cues.slice(0, Math.max(0, st.index)).filter((c) => !isSection(c)).length;
  const foldDone = doneCount > 3 && !showDone;
  const list = groupBySection(event.cues).map((g) => {
    const items = g.cues.map(({ cue, index: i }) => {
      const done = st.status === 'ended' || i < st.index;
      if (done && foldDone) return '';
      return rowHtml(cue, i, { numbers, times, teams, colors, isMine, done, current: i === st.index && running, regie });
    }).join('');
    if (!g.section) return items;
    const allDone = g.cues.length && g.cues.every(({ index }) => st.status === 'ended' || index < st.index);
    if (allDone && foldDone) return '';
    return `<li class="lv-section ${st.section?.id === g.section.id ? 'is-here' : ''}"><strong>${esc(g.section.title)}</strong> <span class="muted small">${plural(g.cues.length, 'Baustein', 'Bausteine')}</span></li>${items}`;
  }).join('');

  // Nach dem Einsetzen scrollt der Textbuch-Kasten (Ereignis „tag:rendered“, siehe initLive).
  setTimeout(tick, 0);

  // Alles, was der Knopf „Nach unten“ bzw. „Nach oben“ verschiebt.
  const teamRow = group ? '' : teamBar;
  const top = `<div class="lv-top">${atBottom ? `${teamRow}${progress}${bar}` : `${bar}${progress}${teamRow}`}</div>`;
  return `
    <div class="live ${regie ? 'regie' : ''} ${atBottom ? 'bar-bottom' : ''} ${teams.length ? 'lv-teams-on' : ''} ${group ? 'lv-group-on' : ''}" id="live-view" data-event="${esc(event.id)}" data-marker="${esc(liveMarker(event))}" data-line="${esc(st.line?.id ?? '')}" data-has-lines="${cur?.lines.some(isStageLine) ? 'yes' : ''}">
      <div class="lv-screen">
        ${atBottom ? '' : top}
        ${hints}
        ${group ? teamBar : ''}
        <div class="lv-grid ${running && cur?.lines.length ? 'fills' : ''}">
          <div class="lv-col-main">${nowCard}</div>
          <div class="lv-col-side">${nextCard}${myNextHtml}${laterHtml}</div>
        </div>
      </div>
      <section class="lv-rundown" id="lv-rundown">
        <div class="lv-rundown-head">
          <h2>Ganzer Ablauf</h2>
          <span class="muted">${plural(st.total, 'Baustein', 'Bausteine')}</span>
          ${doneCount > 3 ? `<button class="more" data-action="live-toggle-done">${showDone ? 'Erledigte ausblenden' : `${plural(doneCount, 'erledigten Baustein', 'erledigte Bausteine')} anzeigen`}</button>` : ''}
        </div>
        <ol class="lv-rows lv-list">${list}</ol>
      </section>
      ${atBottom || controls ? `<div class="lv-dock">${atBottom ? top : ''}${controls}</div>` : ''}
    </div>`;
}

/**
 * Welche Teams sind startklar? Jedes Team meldet sich auf seinem Gerät, die
 * Regie sieht auf einen Blick, wer noch fehlt. Eigene Teams stehen oben.
 */
function readyHtml({ list, missing }, { teams, regie }) {
  if (!list.length) return '';
  const own = (t) => !regie && teams.some((x) => same(x, t));
  const sorted = [...list].sort((a, b) => own(b.team) - own(a.team));
  const head = !missing.length ? 'Alle Teams sind bereit' : missing.length === list.length ? 'Noch kein Team hat sich gemeldet' : `Es fehlt noch: ${esc(missing.join(', '))}`;
  return `
    <div class="lv-ready ${missing.length ? '' : 'all'}">
      <p class="lv-ready-head"><strong>${head}</strong> <span class="muted">${list.length - missing.length} von ${list.length}</span></p>
      <ul>${sorted.map(({ team, report }) => `
        <li class="${report ? 'is-ready' : ''}" data-team="${esc(team)}">
          ${teamPill(team)}
          <span class="lv-ready-state">${report ? `${icon('check')} Bereit <span class="muted small">${esc(new Date(report.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }))}${report.by ? `, ${esc(report.by.name)}` : ''}</span>` : '<span class="muted">noch offen</span>'}</span>
          ${!ctx.canEdit() ? '' : report ? '<button class="btn small" data-action="live-ready" data-ready="">Zurücknehmen</button>'
    : `<button class="btn ${own(team) ? 'primary' : 'small'}" data-action="live-ready" data-ready="1" aria-label="${esc(team)} bereit melden">Bereit melden</button>`}
        </li>`).join('')}</ul>
    </div>`;
}

/** Eine Zeile im Ablauf: Nr, Zeit, Titel (+ eigene Anweisungen), Teams, Dauer */
function rowHtml(cue, i, { numbers, times, teams, colors, isMine, done = false, current = false, regie = false, compact = false }) {
  const mine = isMine(cue);
  const myBlocks = teams.length ? blocksFor(cue, teams) : [];
  const t = times[i];
  return `
    <li class="lv-row ${compact ? 'compact' : ''} ${regie ? 'can-go' : ''} ${done ? 'is-done' : ''} ${current ? 'is-current' : ''} ${mine ? 'mine' : ''} ${colors?.has(cue.id) ? 'has-color' : ''}" ${colors?.has(cue.id) ? `style="--cue-color: ${esc(colors.get(cue.id))}"` : ''} data-cue="${esc(cue.id)}">
      <span class="lv-row-num">${numbers.get(cue.id)}</span>
      <span class="lv-row-time mono">${t?.time ? `${t.estimated ? '~' : ''}${esc(t.time)}` : ''}</span>
      <span class="lv-row-main">
        <span class="lv-row-title">${compact ? '' : cueIcon(cue)}<span>${esc(cue.title)}</span></span>
        ${!compact && myBlocks.length ? `<span class="lv-row-mine">${myBlocks.map((b) => `${b.ref ? `<span class="cue-ref">${esc(b.ref)}</span> ` : ''}${esc(b.text)}`).join(', ')}</span>` : ''}
        ${!compact && cue.notes && !done ? `<span class="lv-row-notes muted small">${esc(cue.notes)}</span>` : ''}
        ${!compact && !done && groupsHtml(cue) ? `<span class="lv-row-groups small">${groupsHtml(cue)}</span>` : ''}
      </span>
      <span class="lv-row-teams">${teamMarks(cue, teams)}</span>
      <span class="lv-row-dur muted small mono">${esc(durationText(cueSeconds(cue), { short: true }))}</span>
      ${regie ? `<button class="seg ghost lv-row-go" data-action="live-goto" title="Hierhin springen" aria-label="Zu Baustein ${numbers.get(cue.id)} springen" ${current ? 'disabled' : ''}>${icon('play')}</button>` : ''}
    </li>`;
}

/**
 * Hinweis für eine Gruppe (Tanz, Chor …), steht dauerhaft über der normalen
 * Live-Ansicht: wann ist die Gruppe dran? Zeiten gibt es meist nicht – darum
 * vor allem „noch N Bausteine davor“, ein „ca. 3:20“ nur, wenn alle Dauern
 * davor bekannt sind.
 */
function groupBanner(event, group, st, { numbers, times, groupPick }) {
  const g = nextGroupCue(event, group);
  const running = st.status === 'running';
  const iso = (ms) => esc(new Date(ms).toISOString());
  const cueName = (cue) => `<strong>${numbers.get(cue.id)}. ${esc(cue.title)}</strong>`;
  let state;
  let main;
  let side = '';
  if (!g) {
    state = 'done';
    main = st.status === 'ended' ? 'Die Show ist vorbei, danke!' : 'Kein Auftritt mehr, danke!';
  } else if (g.now) {
    state = 'now';
    main = `Ihr seid dran! <span class="lv-gb-cue">${cueName(g.cue)}</span>`;
    const end = cueEndsAt(event);
    if (end !== null) side = `<span class="lv-gb-time" data-until="${iso(end)}" data-total="${cueSeconds(g.cue)}"><span data-until-label="noch" data-late-label="Überzeit">noch</span> <span class="mono" data-until-text></span></span>`;
  } else {
    const at = running ? startsAt(event, g.index) : null;
    const next = running ? g.distance <= 1 : g.distance === 0;
    state = next ? 'next' : g.distance === 2 ? 'soon' : 'wait';
    main = next
      ? `Als Nächstes seid ihr dran, bereit machen! <span class="lv-gb-cue">${cueName(g.cue)}</span>`
      : `${running ? 'Euer Auftritt' : 'Euer erster Auftritt'}: <span class="lv-gb-cue">${cueName(g.cue)}</span>`;
    const planned = !running && times[g.index]?.time ? `geplant ${times[g.index].estimated ? 'ca. ' : ''}${esc(times[g.index].time)}` : '';
    side = [
      next ? '' : `<span class="lv-gb-count"><span class="mono">${g.distance}</span> ${g.distance === 1 ? 'Baustein' : 'Bausteine'} davor</span>`,
      at !== null ? `<span class="lv-gb-time" data-until="${iso(at)}" data-late="jeden Moment"><span data-until-label="ca." data-late-label="">ca.</span> <span class="mono" data-until-text></span></span>` : '',
      planned ? `<span class="lv-gb-time">${planned}</span>` : '',
    ].filter(Boolean).join('');
  }
  return `
    <section class="lv-gbanner lv-gb-${state}" aria-live="polite">
      <span class="lv-gb-name">${icon('users')} ${esc(group)}</span>
      <p class="lv-gb-main">${main}${g?.later ? `<span class="lv-gb-later muted small">Danach noch ${plural(g.later, 'Auftritt', 'Auftritte')}</span>` : ''}</p>
      ${side ? `<div class="lv-gb-side">${side}</div>` : ''}
      ${groupPick}
    </section>`;
}

function groupSection(cues, index) {
  for (let i = index; i >= 0; i--) if (isSection(cues[i])) return cues[i];
  return null;
}

// Textbuch-Kasten: Beim Neuzeichnen (z. B. „nächste Zeile“) entsteht der Kasten
// neu und stünde wieder oben. Darum schreiben wir laufend mit, wo er gerade
// steht (`shown`), setzen den neuen Kasten genau dorthin und gleiten erst dann
// zur neuen Zeile – so läuft der Text ruhig weiter statt von ganz oben.
// Mitschreiben statt „vor dem Neuzeichnen merken“: Oft zeichnen zwei Dinge
// kurz nacheinander neu (der eigene Klick und die Echtzeit-Meldung vom Server).
// Ein Stand, den man sich vor dem Laden gemerkt hätte, wäre beim Einsetzen
// schon veraltet – der Text spränge zurück (bis ganz nach oben) und liefe
// noch einmal herunter.
// Die Animation machen wir selbst (nicht scroll-behavior: smooth): Kommt mitten
// darin ein weiteres Neuzeichnen, läuft sie im neuen Kasten einfach weiter.
let shown = null;  // { cueId, top } – wo der Kasten zuletzt stand
let glide = null;  // { cueId, from, to, t0, ms } – laufende Animation
let glideFrame = 0;

const ease = (t) => 1 - (1 - t) ** 3; // sanft abbremsen
const glidePos = (g, now) => g.from + (g.to - g.from) * ease(Math.min(1, Math.max(0, (now - g.t0) / g.ms)));

function setScroll(box, cueId, top) {
  box.scrollTop = top;
  shown = { cueId, top: box.scrollTop };
}

function stopGlide() {
  cancelAnimationFrame(glideFrame);
  glide = null;
}

function scrollScriptToLine() {
  cancelAnimationFrame(glideFrame);
  const box = $('[data-script-scroll]');
  if (!box) { stopGlide(); shown = null; return; }
  box.style.scrollBehavior = 'auto';
  const cueId = box.dataset.cue;
  // Selbst gescrollt (z. B. vorausgelesen)? Auch das gilt als „hier steht der Text“.
  box.addEventListener('scroll', () => {
    if (box.isConnected && !glide) shown = { cueId, top: box.scrollTop };
  }, { passive: true });
  const line = $('.is-line', box);
  const target = Math.max(0, Math.min(box.scrollHeight - box.clientHeight, line ? line.offsetTop - box.clientHeight / 3 : 0));
  const now = performance.now();

  // Wo steht der Text gerade (aus Sicht der Leute)?
  let from = null;
  if (glide?.cueId === cueId && now < glide.t0 + glide.ms) from = glidePos(glide, now);
  else if (shown?.cueId === cueId) from = shown.top;

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (from === null || reduced || Math.abs(target - from) < 2) {
    // Andere Szene oder kein Weg: gleich an die richtige Stelle.
    stopGlide();
    setScroll(box, cueId, target);
    return;
  }
  // Gleiches Ziel wie die laufende Animation: einfach weiterlaufen lassen.
  if (!(glide?.cueId === cueId && Math.abs(glide.to - target) < 2 && now < glide.t0 + glide.ms)) {
    glide = { cueId, from, to: target, t0: now, ms: Math.min(450, 220 + Math.abs(target - from) * 0.4) };
  }
  setScroll(box, cueId, glidePos(glide, now));
  const step = () => {
    if (!glide || !box.isConnected) return;
    const t = performance.now(); // gleiche Zeitbasis wie t0
    setScroll(box, cueId, glidePos(glide, t));
    if (t < glide.t0 + glide.ms) glideFrame = requestAnimationFrame(step);
    else glide = null;
  };
  glideFrame = requestAnimationFrame(step);
}

// ---------- Uhr, Zeit im Cue, Bildschirm wach halten ----------

const two = (n) => String(n).padStart(2, '0');
/** Ab so langer Laufzeit gilt ein Live-Lauf als vergessen. */
const STALE_RUN_MS = 12 * 3600 * 1000;

function fmtElapsed(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  return h ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${two(Math.floor(s / 60))}:${two(s % 60)}`;
}

/** Ab wann die Restzeit gelb wird: letzte Minute, bei kurzen Stücken früher (mind. 10 s). */
const warnBefore = (durMs) => (durMs ? Math.min(60000, Math.max(10000, durMs * 0.2)) : 60000);

function tick() {
  if (document.body.dataset.page !== 'live') { syncWakeLock(); return; }
  const now = ctx.backend.serverNow();
  for (const el of $$('[data-clock]')) el.textContent = new Date(now).toLocaleTimeString('de-DE');
  for (const el of $$('[data-since]')) {
    const ms = now - Date.parse(el.dataset.since);
    const dur = el.dataset.dur ? Number(el.dataset.dur) * 1000 : 0;
    const text = $('[data-timer-text]', el) ?? el;
    if (!dur) { text.textContent = fmtElapsed(ms); continue; }
    // Restzeit: aufgerundet, damit 0:00 erst am Ende dasteht; danach Überzeit.
    const left = dur - ms;
    text.textContent = left >= 0 ? fmtElapsed(left + 999) : `+${fmtElapsed(-left)}`;
    const label = $('[data-timer-label]', el);
    if (label) label.textContent = left >= 0 ? 'Noch' : 'Überzeit';
    const sub = $('[data-timer-sub]', el);
    if (sub) sub.textContent = `${fmtElapsed(Math.min(ms, dur))} von ${fmtElapsed(dur)}`;
    el.classList.toggle('over', left < 0);
    el.classList.toggle('soon', left >= 0 && left < warnBefore(dur));
    const bar = $('[data-timer-bar]', el);
    if (bar) bar.style.width = `${Math.min(100, Math.max(0, (ms / dur) * 100)).toFixed(1)}%`;
  }
  // Countdowns: Restzeit oben, „beginnt in ca. …“ bei Als Nächstes / Dein nächster Einsatz.
  for (const el of $$('[data-until]')) {
    const left = Date.parse(el.dataset.until) - now;
    const text = $('[data-until-text]', el) ?? el;
    text.textContent = left >= 0 ? fmtElapsed(left + 999) : el.dataset.late ?? `+${fmtElapsed(-left)}`;
    const label = $('[data-until-label]', el);
    if (label) label.textContent = left >= 0 ? label.dataset.untilLabel : label.dataset.lateLabel;
    el.classList.toggle('over', left < 0);
    el.classList.toggle('soon', left >= 0 && left < warnBefore(Number(el.dataset.total || 0) * 1000));
  }
  syncWakeLock();
}

// Während der Veranstaltung soll das iPad nicht in den Ruhezustand gehen.
let wakeLock = null;
let wakePending = false;
async function syncWakeLock() {
  const want = document.body.dataset.page === 'live' && !document.hidden;
  if (want && !wakeLock && !wakePending && navigator.wakeLock?.request) {
    wakePending = true;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener?.('release', () => { wakeLock = null; });
    } catch { /* nicht erlaubt – egal */ }
    wakePending = false;
  } else if (!want && wakeLock) {
    const lock = wakeLock;
    wakeLock = null;
    lock.release?.().catch(() => {});
  }
}

// ---------- Regie: schalten ----------

async function control(action, extra = {}) {
  const view = $('#live-view');
  if (!view || busy) return;
  busy = true;
  for (const b of $$('.regie-bar button, .regie-lines button')) b.disabled = true;
  try {
    await svc().liveControl(view.dataset.event, { action, from: view.dataset.marker ?? '', fromLine: view.dataset.line ?? '', ...extra });
  } catch (err) {
    if (err.status === 409) toast(err.message);
    else throw err;
  } finally {
    busy = false;
    ctx.render();
  }
}

function onKey(e) {
  const view = $('#live-view.regie');
  if (!view || $('dialog[open]')) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const map = { ' ': 'next', ArrowRight: 'next', PageDown: 'next', ArrowLeft: 'prev', PageUp: 'prev', ArrowDown: 'nextLine', ArrowUp: 'prevLine' };
  const action = map[e.key];
  if (!action) return;
  e.preventDefault();
  const marker = view.dataset.marker;
  if (action === 'next' && marker === '#ende') return;
  if (action === 'prev' && marker === '') return;
  if (action.endsWith('Line') && !view.dataset.hasLines) return;
  control(action).catch(ctx.handleError);
}

registerActions({
  'live-filter': (el) => {
    const { value } = el.dataset;
    let list = chosenTeams();
    if (!value) list = [];
    else if (list.some((t) => same(t, value))) list = list.filter((t) => !same(t, value));
    else list = [...list, value];
    saveTeams(list);
    ctx.render();
  },
  'live-toggle-done': () => { showDone = !showDone; ctx.render(); },
  'live-bar-pos': () => {
    const next = barAtBottom() ? 'oben' : 'unten';
    try { localStorage.setItem(posKey(), next); } catch { /* egal */ }
    ctx.render();
  },
  'live-show-all': async () => {
    if (fullMode.on) { await setFullMode(false); await ctx.render(); }
    $('#lv-rundown')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  },
  'live-fullscreen': () => setFullMode(!fullMode.on),
  'live-ready': async (el) => {
    el.disabled = true;
    try {
      await svc().setReady($('#live-view').dataset.event, { team: el.closest('[data-team]').dataset.team, ready: Boolean(el.dataset.ready) });
    } finally { ctx.render(); }
  },
  'live-next': () => control('next'),
  'live-prev': () => control('prev'),
  'live-next-line': () => control('nextLine'),
  'live-prev-line': () => control('prevLine'),
  'live-line': (el) => {
    if (!$('#live-view.regie')) return undefined;
    return control('line', { lineId: el.dataset.line, cueId: undefined });
  },
  'live-goto': (el) => control('goto', { cueId: el.closest('[data-cue]').dataset.cue }),
  'live-stop': async () => {
    if (!(await confirmDialog('Live-Script beenden? Alle Geräte zeigen dann „Beendet“.', 'Beenden'))) return;
    await control('stop');
  },
  // Nach einer Show: Live-Script zurück auf Anfang, für die nächste Show.
  'live-next-show': (el) => control('reset', { sessionId: el.dataset.session }),
  // Musik/Video wurde erst nach dem GO gestartet: Restzeit ab jetzt zählen.
  'live-timer': () => control('timer'),
  'live-reset': async () => {
    if (!(await confirmDialog('Live-Script zurücksetzen? Danach steht es wieder auf „Noch nicht gestartet“.', 'Zurücksetzen', true))) return;
    await control('reset');
  },
});

registerChanges({
  'live-session': (el) => control('session', { sessionId: el.value }),
  'live-group': (el) => {
    const view = $('#live-view');
    if (!view) return;
    saveGroup(view.dataset.event, el.value);
    ctx.render();
  },
});
