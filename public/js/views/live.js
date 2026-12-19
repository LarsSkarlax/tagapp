// Live-Ansicht und Regie (#/live/<id> bzw. #/live/<id>/regie).
//
// Live-Ansicht: für die Technik-Crew auf jedem Gerät (Handy, iPad, Laptop).
//   Aufgebaut wie ein Show-Monitor:
//   - Kopfleiste: Veranstaltung, Status, Uhr und wie lange die Show schon läuft,
//     darunter ein Fortschrittsbalken über alle Bausteine.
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
// Bildschirm für eine Gruppe: Stehen bei Bausteinen Auftritts-Gruppen („Wer
//   tritt auf?“, z. B. Tanz 5b, Chor), kann man ein Gerät auf eine Gruppe
//   stellen (je Gerät gemerkt). Es zeigt dann nur noch groß, wann die Gruppe
//   dran ist: Countdown (wenn die Dauern bekannt sind) bzw. wie viele Bausteine
//   davor kommen, „bereit machen“, „Ihr seid dran!“. Gedacht für ein iPad hinter
//   der Bühne – Tänzerinnen und Tänzer brauchen dafür keine Rollen im Textbuch.
//
// Regie: wie die Live-Ansicht, dazu GO (nächster Baustein), Zurück, Springen,
//   Beenden – und im Textbuch Zeile für Zeile mitgehen (Zeile antippen oder
//   ↓/↑; nur Text und Regieanweisungen, Technik-Zeilen werden übersprungen). Bedienbar auch mit Tastatur oder einer Presenter-Fernbedienung.
//   „⟲ Zeit neu“ zählt die Restzeit ab jetzt, falls die Musik erst nach dem GO
//   gestartet wurde.
//
// Vollbild (Knopf oben rechts in der Kopfleiste): blendet Kopfzeile, Menü und
//   Hinweise der App aus, schaltet – wo das Gerät es kann – das echte Vollbild
//   des Browsers ein und ordnet alles so an, dass Uhr, Laufzeit, Fortschritt,
//   JETZT, ALS NÄCHSTES, der eigene nächste Einsatz und die folgenden Bausteine
//   ohne Scrollen auf einen Blick zu sehen sind (lange Texte scrollen in ihrer
//   Karte). Beenden: Knopf, Esc oder Seite verlassen.
//
// Echtzeit: Mit Server kommt jeder Klick der Regie sofort auf alle Geräte
// (backend.onLive, Server-Sent Events). Ohne Server nur in anderen Tabs
// desselben Geräts.

import {
  liveState, liveMarker, scriptTeams, nextCueFor, blocksFor, techLinesFor, cueHasTeam,
  plannedTimes, cueNumbers, groupBySection, isSection, LIVE_STATUS_LABEL,
  cueSeconds, cueEndsAt, startsAt, durationText, cueColors,
  isStageLine, stageLinePosition, scriptGroups, cueHasGroup, nextGroupCue,
} from '../../shared/script.js';
import { $, $$, esc, icon, toast, confirmDialog, registerActions, registerChanges, loginHint, plural, today } from '../ui.js';
import { showFor, showAfter, sessionText, sessionTitle } from '../../shared/sessions.js';
import { micsFor, micsInCue, wearerLabel, micName, micsEnabled, wantsMics, isMicTeam, MIC_TEAM } from '../../shared/mics.js';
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
    if (e.detail?.page === 'live') scrollScriptToLine(); else { shown = null; stopGlide(); }
  });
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
const teamDots = (cue, teams) => cueTeams(cue).map((t) => `<span class="lv-dot ${teams.some((x) => same(x, t)) ? 'on' : ''}" ${teamStyle(t)} title="${esc(t)}">${esc(t)}</span>`).join('');

// ---------- Ansicht ----------

export async function viewLive(id, mode) {
  const event = await svc().getEvent(id);
  const wantsRegie = mode === 'regie';
  const regie = wantsRegie && ctx.canRegie();
  const st = liveState(event);
  const teams = chosenTeams();
  const times = plannedTimes(event.cues);
  const numbers = cueNumbers(event.cues);
  const availableTeams = [...scriptTeams(event)];
  for (const t of [...(ctx.user()?.teams ?? []), ...teams]) if (!availableTeams.some((x) => same(x, t))) availableTeams.push(t);
  // Auftritts-Gruppen (Tanz, Chor …): ein Gerät kann ganz für eine Gruppe da sein.
  const groups = scriptGroups(event);
  const group = wantsRegie ? null : chosenGroup(event.id, groups);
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
      <label class="live-show-pick">⭐ Für welche Show?
        <select data-change="live-session">${shows.map((x) => `<option value="${esc(x.id)}" ${x.id === show?.id ? 'selected' : ''}>${esc(sessionText(event, x))}${x.liveAt ? ' ✓' : ''}</option>`).join('')}</select>
      </label>` : show ? `<span class="lv-show">⭐ ${esc(sessionText(event, show))}${shows.length > 1 ? ` <span class="muted">(${shows.indexOf(show) + 1} von ${shows.length})</span>` : ''}</span>` : '';

  const endsAt = cueEndsAt(event);
  const isoAt = (ms) => esc(new Date(ms).toISOString());
  const statusPill = `<span class="live-status ${st.status}">${running ? '<span class="live-dot"></span>' : ''}${st.status === 'off' ? 'Bereit' : LIVE_STATUS_LABEL[st.status]}</span>`;
  const head = `
    <div class="lv-bar">
      <div class="lv-bar-main">
        <a class="lv-back" href="#/veranstaltungen/${esc(event.id)}/ablauf" title="Ablauf bearbeiten" aria-label="Zurück zum Ablauf">←</a>
        <div class="lv-titles">
          <h1>${esc(event.title)}</h1>
          <div class="lv-sub">${statusPill}${showLine}${st.live.by && st.status !== 'off' ? `<span class="muted">Regie: ${esc(st.live.by.name)}</span>` : ''}</div>
        </div>
      </div>
      <div class="lv-clocks">
        ${endsAt !== null ? `<div class="lv-clock lv-left" data-until="${esc(new Date(endsAt).toISOString())}" data-total="${cueSeconds(st.current)}"><span class="lv-k">${cueIcon(st.current)} Restzeit</span><span class="mono" data-until-text></span></div>` : ''}
        <div class="lv-clock"><span class="lv-k">Uhrzeit</span><span class="mono" data-clock></span></div>
        ${st.live.startedAt && st.status !== 'off' ? `<div class="lv-clock lv-runtime"><span class="lv-k">${running ? 'Show läuft' : 'Dauer'}</span><span class="mono" ${running ? `data-since="${esc(st.live.startedAt)}"` : ''}>${running ? '' : esc(fmtElapsed(Date.parse(st.live.endedAt) - Date.parse(st.live.startedAt)))}</span></div>` : ''}
        <button class="lv-full-btn" type="button" data-action="live-fullscreen" title="${fullMode.on ? 'Vollbild beenden (Esc)' : 'Vollbild: alles Wichtige auf einen Blick'}" aria-pressed="${fullMode.on}">${icon(fullMode.on ? 'shrink' : 'expand')}<span>${fullMode.on ? 'Beenden' : 'Vollbild'}</span></button>
      </div>
    </div>
    ${ctx.canRegie() ? `<div class="lv-switch">
      <a class="lv-tab ${regie ? '' : 'on'}" href="#/live/${esc(event.id)}">📺 Live-Ansicht</a>
      <a class="lv-tab ${regie ? 'on' : ''}" href="#/live/${esc(event.id)}/regie">🎬 Regie</a>
    </div>` : ''}
    ${ctx.backend.kind === 'local' ? '<p class="muted small">Ohne Server läuft das Live-Script nur auf diesem Gerät (auch in anderen Tabs). Damit alle mitlesen, die App über den gemeinsamen Server öffnen.</p>' : ''}
    ${wantsRegie && !regie && ctx.user() ? '<p class="live-hint">Die Regie dürfen nur Admins und Mitglieder mit Regie-Recht führen. Ein Admin kann es dir unter Einstellungen › Benutzer geben. Hier siehst du die Live-Ansicht.</p>' : ''}
    ${offline ? '<p class="live-offline">Verbindung zum Server unterbrochen – wird neu verbunden …</p>' : ''}`;

  if (!event.cues.some((c) => !isSection(c))) {
    return `<div class="live" id="live-view" data-event="${esc(event.id)}">${head}
      <p class="empty">Für diese Veranstaltung gibt es noch kein Live-Script.
      <a href="#/veranstaltungen/${esc(event.id)}/ablauf">Ablauf planen</a></p></div>`;
  }

  // Fortschritt über alle Bausteine (Akte als Trenner), in den Farben der Bausteine.
  const colors = cueColors(event.cues);
  const progress = `
    <div class="lv-progress" role="img" aria-label="${running ? `Baustein ${st.number} von ${st.total}` : LIVE_STATUS_LABEL[st.status]}">
      ${event.cues.map((c, i) => (isSection(c) ? '<span class="lv-seg-gap"></span>'
    : `<span class="lv-seg ${st.status === 'ended' || i < st.index ? 'done' : i === st.index && running ? 'now' : ''} ${(group ? cueHasGroup(c, group) : cueHasTeam(c, teams)) ? 'mine' : ''} ${colors.has(c.id) ? 'has-color' : ''}" ${colors.has(c.id) ? `style="--cue-color: ${esc(colors.get(c.id))}"` : ''} title="${numbers.get(c.id)}. ${esc(c.title)}"></span>`)).join('')}
    </div>`;

  if (group) {
    setTimeout(tick, 0);
    return `
    <div class="live lv-group-mode" id="live-view" data-event="${esc(event.id)}" data-marker="${esc(liveMarker(event))}">
      ${head}
      ${progress}
      ${groupScreen(event, group, st, { numbers, times })}
    </div>`;
  }

  const groupBar = groups.length && !wantsRegie ? `
    <div class="lv-teams lv-groups" role="group" aria-label="Gerät für eine Gruppe">
      <span class="lv-k">👯 Bildschirm für</span>
      <div class="lv-chips">
        ${groups.map((g) => `<button class="chip" data-action="live-group" data-value="${esc(g)}" title="Dieses Gerät zeigt dann groß, wann ${esc(g)} dran ist">${esc(g)}</button>`).join('')}
      </div>
    </div>` : '';

  const teamBar = availableTeams.length ? `
    <div class="lv-teams" role="group" aria-label="Anweisungen für">
      <span class="lv-k">Anweisungen für</span>
      <div class="lv-chips">
        <button class="chip ${teams.length ? '' : 'on'}" data-action="live-filter" data-value="">Alle Teams</button>
        ${availableTeams.map((t) => `<button class="chip team-chip ${teams.some((x) => same(x, t)) ? 'on' : ''}" ${teamStyle(t)} data-action="live-filter" data-value="${esc(t)}">${esc(t)}</button>`).join('')}
      </div>
    </div>` : '';

  const cur = st.current;
  const mineNow = cur && cueHasTeam(cur, teams);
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
    return `<p class="lv-mics ${small ? 'small' : ''}"><span class="lv-k">🎙 Mikrofone</span> ${rows.map((r) => `<span class="lv-mic"><strong>${esc(micName(r))}</strong>${r.channel ? ` <span class="muted">K${esc(r.channel)}</span>` : ''} ${esc(wearerLabel(r))}</span>`).join('')}</p>`;
  };

  const nowCard = running && cur ? `
    <section class="lv-card lv-now ${mineNow ? 'mine' : ''}">
      <div class="lv-card-head">
        <span class="lv-tag lv-tag-now">Jetzt</span>
        ${crumbOf(st.index)}
        <span class="lv-count">${st.number} / ${st.total}</span>
      </div>
      <div class="lv-now-title">
        <span class="lv-num">${st.number}</span>
        <div class="lv-now-name">
          <h2>${cueIcon(cur)} ${esc(cur.title)}</h2>
          ${cueTimeText(cur, times[st.index]) ? `<p class="muted small">Geplant ${esc(cueTimeText(cur, times[st.index]))}</p>` : ''}
        </div>
        ${timer(st.live.cueStartedAt, cur)}
      </div>
      ${cur.notes ? `<p class="lv-notes">ℹ︎ ${esc(cur.notes)}</p>` : ''}
      ${groupsHtml(cur) ? `<p class="lv-groups-line">${groupsHtml(cur)}</p>` : ''}
      ${micLine(cur)}
      ${cur.blocks.length ? `
        <div class="lv-actions">
          ${teams.length ? `<p class="lv-k">${myBlocksNow.length ? `Deine Anweisungen · ${esc(teams.join(', '))}` : `Nichts für ${esc(teams.join(', '))} zu Beginn`}</p>` : '<p class="lv-k">Anweisungen</p>'}
          ${cueBlocksHtml(cur, { teams, big: true })}
        </div>` : ''}
      ${techAhead ? `<p class="lv-ahead" ${teamStyle(techAhead.team)}><span class="lv-k">Gleich für dich</span> ${teamPill(techAhead.team)} ${techAhead.ref ? `<span class="cue-ref">${esc(techAhead.ref)}</span>` : ''} <strong>${esc(techAhead.text)}</strong> <span class="muted">${techAheadIn === 0 ? 'als Nächstes im Text' : `nach ${plural(techAheadIn, 'Zeile', 'Zeilen')}`}</span></p>` : ''}
      ${cur.lines.length ? `
        <div class="lv-script">
          <div class="lv-script-head"><span class="lv-k">Textbuch</span><span class="muted small">${posText || linesSummary(cur.lines)}</span></div>
          <div class="script-scroll" data-script-scroll data-cue="${esc(cur.id)}">
            ${st.lineIndex < 0 ? '<p class="muted small script-start">▸ Szene beginnt</p>' : ''}
            ${scriptLinesHtml(cur.lines, { teams, current: st.lineIndex, clickable: regie, big: true, micOf })}
          </div>
        </div>` : ''}
    </section>` : st.status === 'ended' ? `
    <section class="lv-card lv-now ended">
      <div class="lv-card-head"><span class="lv-tag">Beendet</span></div>
      <h2>🏁 Alle ${st.total} Bausteine durch</h2>
      ${nextShow ? `
      <p class="muted">Danke an alle! Nächste Show: <strong>${esc(sessionText(event, nextShow))}</strong>.</p>
      ${regie ? `<p><button class="btn primary" data-action="live-next-show" data-session="${esc(nextShow.id)}">⭐ ${esc(sessionTitle(event, nextShow))} vorbereiten</button></p>` : ''}` : `
      <p class="muted">Danke an alle! Jetzt geht es an den Abbau und die Rückkontrolle.</p>
      <p><a class="btn" href="#/veranstaltungen/${esc(event.id)}/rueckkontrolle">Zur Rückkontrolle</a></p>`}
    </section>` : `
    <section class="lv-card lv-now waiting">
      <div class="lv-card-head"><span class="lv-tag">Bereit</span></div>
      <h2>Gleich geht’s los</h2>
      <p class="muted">${regie ? 'Mit „Start“ beginnt das Live-Script beim ersten Baustein.' : 'Sobald die Regie startet, steht hier, was gerade passiert – und daneben, was als Nächstes kommt.'}</p>
      ${times.find((t) => t.time && !t.estimated) ? `<p class="lv-start">Beginn geplant <strong class="mono">${esc(times.find((t) => t.time && !t.estimated).time)}</strong></p>` : ''}
    </section>`;

  const upcoming = st.next;
  const upIndex = st.nextIndex;
  const upMine = upcoming && cueHasTeam(upcoming, teams);
  const upAt = upcoming && running ? startsAt(event, upIndex) : null;
  const nextCard = upcoming ? `
    <section class="lv-card lv-next ${upMine ? 'mine' : ''}">
      <div class="lv-card-head">
        <span class="lv-tag ${upMine ? 'lv-tag-standby' : ''}">${upMine ? 'Achtung · Standby' : st.status === 'off' ? 'Als Erstes' : 'Als Nächstes'}</span>
        ${crumbOf(upIndex)}
        ${cueTimeText(upcoming, times[upIndex]) ? `<span class="muted small lv-count">${esc(cueTimeText(upcoming, times[upIndex]))}</span>` : ''}
      </div>
      <h3><span class="lv-num small">${numbers.get(upcoming.id)}</span> ${cueIcon(upcoming)} ${esc(upcoming.title)}</h3>
      ${upAt !== null ? `<p class="lv-eta" data-until="${isoAt(upAt)}" data-total="${cueSeconds(cur) ?? ''}" data-late="jeden Moment"><span class="lv-k" data-until-label="Beginnt in ca." data-late-label="Beginnt">Beginnt in ca.</span> <strong class="mono" data-until-text></strong></p>` : ''}
      ${upcoming.notes ? `<p class="lv-notes small">ℹ︎ ${esc(upcoming.notes)}</p>` : ''}
      ${groupsHtml(upcoming) ? `<p class="lv-groups-line small">${groupsHtml(upcoming)}</p>` : ''}
      ${micLine(upcoming, { small: true })}
      ${cueBlocksHtml(upcoming, { teams })}
      ${upcoming.lines.length ? `<p class="muted small">📜 ${esc(linesSummary(upcoming.lines))}${teams.length && techLinesFor(upcoming, teams).length ? ` · ${plural(techLinesFor(upcoming, teams).length, 'Einsatz', 'Einsätze')} für dich im Text` : ''}</p>` : ''}
    </section>` : running ? `
    <section class="lv-card lv-next">
      <div class="lv-card-head"><span class="lv-tag">Als Nächstes</span></div>
      <h3>🏁 Ende</h3>
      <p class="muted small">Das ist der letzte Baustein.</p>
    </section>` : '';

  // „Dein nächster Einsatz“ – nur, wenn es nicht ohnehin schon dasteht.
  let myNextHtml = '';
  if (teams.length && st.status !== 'ended') {
    const myNext = nextCueFor(event, st.status === 'off' ? -1 : st.index, teams);
    if (myNext && myNext.index > upIndex) {
      const myAt = running ? startsAt(event, myNext.index) : null;
      myNextHtml = `<section class="lv-card lv-mine" ${teamStyle(teams[0])}>
        <div class="lv-card-head"><span class="lv-tag">Dein nächster Einsatz</span><span class="lv-count">in ${plural(myNext.distance, 'Baustein', 'Bausteinen')}${myAt !== null ? ` · <span data-until="${isoAt(myAt)}" data-late="gleich"><span data-until-label="ca." data-late-label="">ca.</span> <span class="mono" data-until-text></span></span>` : ''}</span></div>
        <p><strong>${numbers.get(myNext.cue.id)}. ${esc(myNext.cue.title)}</strong>${cueTimeText(myNext.cue, times[myNext.index]) ? ` <span class="muted small">· ${esc(cueTimeText(myNext.cue, times[myNext.index]))}</span>` : ''}</p>
        ${cueBlocksHtml(myNext.cue, { teams })}
      </section>`;
    } else if (!myNext && !mineNow && !(showMics && teams.every(isMicTeam))) {
      myNextHtml = `<p class="lv-quiet muted small">Für ${esc(teams.join(', '))} steht im weiteren Ablauf nichts mehr an.</p>`;
    }
  }

  // Danach: die nächsten paar Bausteine als kurze Liste.
  const later = [];
  if (st.status !== 'ended') {
    for (let i = Math.max(upIndex, 0) + 1; i < event.cues.length && later.length < 4; i++) if (!isSection(event.cues[i])) later.push(i);
  }
  const laterHtml = upcoming && later.length ? `
    <section class="lv-card lv-later">
      <div class="lv-card-head"><span class="lv-tag">Danach</span></div>
      <ol class="lv-rows">${later.map((i) => rowHtml(event.cues[i], i, { numbers, times, teams, colors, compact: true })).join('')}</ol>
    </section>` : '';

  const controls = regie ? `
    <div class="regie-bar">
      <button class="btn regie-prev" data-action="live-prev" ${st.status === 'off' ? 'disabled' : ''}>◀ Zurück</button>
      <button class="btn primary regie-go" data-action="live-next" ${st.status === 'ended' ? 'disabled' : ''}>
        <span class="go-main">${st.status === 'off' ? '▶ Start' : st.next ? 'GO ▶' : '🏁 Beenden'}</span>
        ${st.status !== 'ended' ? `<span class="go-sub">${st.next ? `${numbers.get(st.next.id)}. ${esc(st.next.title)}` : 'letzter Baustein'}</span>` : ''}
      </button>
      <div class="regie-more">
        ${running && cueSeconds(cur) ? '<button class="btn small" data-action="live-timer" title="Restzeit ab jetzt neu zählen – z. B. wenn die Musik erst nach dem GO gestartet wurde">⟲ Zeit neu</button>' : ''}
        ${running ? '<button class="btn small" data-action="live-stop">Beenden</button>' : ''}
        ${st.status !== 'off' ? '<button class="btn small" data-action="live-reset">Zurücksetzen</button>' : ''}
      </div>
    </div>
    ${running && pos?.total ? `
    <div class="regie-lines">
      <button class="btn" data-action="live-prev-line" ${pos.hasPrev ? '' : 'disabled'}>▲ Zeile zurück</button>
      <span class="muted small">Textbuch: ${pos.number ? `Zeile ${pos.number} von ${pos.total}` : `${plural(pos.total, 'Zeile', 'Zeilen')} – noch nicht begonnen`}</span>
      <button class="btn" data-action="live-next-line" ${pos.hasNext ? '' : 'disabled'}>▼ Nächste Zeile</button>
    </div>` : ''}
    <p class="muted small regie-keys">Tastatur oder Presenter: Leertaste, → oder Bild↓ = nächster Baustein · ← oder Bild↑ = zurück · ↓/↑ = Zeile im Textbuch (nur Text und Regieanweisungen, Technik-Zeilen werden übersprungen). Zeile oder Baustein antippen, um dorthin zu springen.</p>`
    : wantsRegie && !ctx.user() ? loginHint('Für die Regie') : '';

  // Ganzer Ablauf: kompakte Liste, nach Akten gegliedert, Erledigtes eingeklappt.
  const doneCount = st.status === 'ended' ? st.total : event.cues.slice(0, Math.max(0, st.index)).filter((c) => !isSection(c)).length;
  const foldDone = doneCount > 3 && !showDone;
  const list = groupBySection(event.cues).map((g) => {
    const items = g.cues.map(({ cue, index: i }) => {
      const done = st.status === 'ended' || i < st.index;
      if (done && foldDone) return '';
      return rowHtml(cue, i, { numbers, times, teams, colors, done, current: i === st.index && running, regie });
    }).join('');
    if (!g.section) return items;
    const allDone = g.cues.length && g.cues.every(({ index }) => st.status === 'ended' || index < st.index);
    if (allDone && foldDone) return '';
    return `<li class="lv-section ${st.section?.id === g.section.id ? 'is-here' : ''}"><strong>${esc(g.section.title)}</strong> <span class="muted small">${plural(g.cues.length, 'Baustein', 'Bausteine')}</span></li>${items}`;
  }).join('');

  // Nach dem Einsetzen scrollt der Textbuch-Kasten (Ereignis „tag:rendered“, siehe initLive).
  setTimeout(tick, 0);

  return `
    <div class="live ${regie ? 'regie' : ''} ${teams.length ? 'lv-teams-on' : ''}" id="live-view" data-event="${esc(event.id)}" data-marker="${esc(liveMarker(event))}" data-line="${esc(st.line?.id ?? '')}" data-has-lines="${cur?.lines.some(isStageLine) ? 'yes' : ''}">
      ${head}
      ${progress}
      ${controls}
      ${teamBar}
      ${groupBar}
      <div class="lv-grid">
        <div class="lv-col-main">${nowCard}</div>
        <div class="lv-col-side">${nextCard}${myNextHtml}${laterHtml}</div>
      </div>
      <section class="lv-rundown">
        <div class="lv-rundown-head">
          <h3>Ablauf</h3>
          ${doneCount > 3 ? `<button class="link small" data-action="live-toggle-done">${showDone ? 'Erledigte ausblenden' : `✓ ${plural(doneCount, 'erledigter Baustein', 'erledigte Bausteine')} – anzeigen`}</button>` : ''}
        </div>
        <ol class="lv-rows lv-list">${list}</ol>
      </section>
    </div>`;
}

/** Eine Zeile im Ablauf: Nr · Zeit · Titel (+ eigene Anweisungen) · Teams · Dauer */
function rowHtml(cue, i, { numbers, times, teams, colors, done = false, current = false, regie = false, compact = false }) {
  const mine = cueHasTeam(cue, teams);
  const myBlocks = teams.length ? blocksFor(cue, teams) : [];
  const t = times[i];
  return `
    <li class="lv-row ${done ? 'is-done' : ''} ${current ? 'is-current' : ''} ${mine ? 'mine' : ''} ${colors?.has(cue.id) ? 'has-color' : ''}" ${colors?.has(cue.id) ? `style="--cue-color: ${esc(colors.get(cue.id))}"` : ''} data-cue="${esc(cue.id)}">
      <span class="lv-row-num">${numbers.get(cue.id)}</span>
      <span class="lv-row-time mono">${t?.time ? `${t.estimated ? '~' : ''}${esc(t.time)}` : ''}</span>
      <span class="lv-row-main">
        <span class="lv-row-title">${cueIcon(cue)} ${esc(cue.title)}${current ? ' <span class="pill pill-live">Jetzt</span>' : ''}</span>
        ${!compact && myBlocks.length ? `<span class="lv-row-mine">${myBlocks.map((b) => `${b.ref ? `<span class="cue-ref">${esc(b.ref)}</span> ` : ''}${esc(b.text)}`).join(' · ')}</span>` : ''}
        ${!compact && cue.notes && !done ? `<span class="lv-row-notes muted small">${esc(cue.notes)}</span>` : ''}
        ${!compact && !done && groupsHtml(cue) ? `<span class="lv-row-groups small">${groupsHtml(cue)}</span>` : ''}
      </span>
      <span class="lv-row-teams">${teamDots(cue, teams)}</span>
      <span class="lv-row-dur muted small mono">${esc(durationText(cueSeconds(cue), { short: true }))}</span>
      ${regie && !current && !compact ? '<button class="btn small lv-row-go" data-action="live-goto" title="Hierhin springen">▶</button>' : ''}
    </li>`;
}

/**
 * Bildschirm für eine Gruppe (Tanz, Chor …): groß, wann sie dran ist.
 * Countdown in Minuten, wenn die Dauer der Bausteine davor bekannt ist,
 * sonst wie viele Bausteine noch davor kommen.
 */
function groupScreen(event, group, st, { numbers, times }) {
  const g = nextGroupCue(event, group);
  const running = st.status === 'running';
  const now = ctx.backend.serverNow();
  const iso = (ms) => esc(new Date(ms).toISOString());
  const cueName = (cue) => `<span class="lv-num small">${numbers.get(cue.id)}</span> ${cueIcon(cue)} ${esc(cue.title)}`;
  let state;
  let title;
  let big = '';
  const lines = [];

  if (!g) {
    state = 'done';
    title = st.status === 'ended' ? 'Die Show ist vorbei' : 'Geschafft!';
    lines.push(st.status === 'ended' ? 'Danke an alle!' : `Für ${esc(group)} steht kein Auftritt mehr an. Danke!`);
  } else if (g.now) {
    state = 'now';
    title = 'Ihr seid dran!';
    const end = cueEndsAt(event);
    if (end !== null) {
      big = `<div class="lvg-big" data-until="${iso(end)}" data-total="${cueSeconds(g.cue)}"><span class="lv-k" data-until-label="Noch" data-late-label="Überzeit">Noch</span><span class="mono lvg-num" data-until-text></span></div>`;
    }
  } else if (running) {
    const at = startsAt(event, g.index);
    const soon = g.distance === 2 || (at !== null && at - now < 5 * 60000);
    state = g.distance <= 1 ? 'next' : soon ? 'soon' : 'wait';
    title = g.distance <= 1 ? 'Gleich seid ihr dran – bereit machen!' : soon ? 'Bald seid ihr dran' : 'Noch etwas Zeit';
    big = at !== null
      ? `<div class="lvg-big lvg-eta" data-until="${iso(at)}" data-late="jeden Moment"><span class="lv-k" data-until-label="Euer Auftritt in ca." data-late-label="Euer Auftritt">Euer Auftritt in ca.</span><span class="mono lvg-num" data-until-text></span></div>`
      : `<div class="lvg-big"><span class="lv-k">Davor noch</span><span class="mono lvg-num">${g.distance}</span><span class="lvg-unit">${g.distance === 1 ? 'Baustein' : 'Bausteine'}</span></div>`;
    if (at !== null) lines.push(`Davor noch ${plural(g.distance, 'Baustein', 'Bausteine')}.`);
  } else {
    state = 'off';
    title = 'Die Show hat noch nicht begonnen';
    const planned = times[g.index]?.time;
    big = planned
      ? `<div class="lvg-big"><span class="lv-k">Euer Auftritt geplant${times[g.index].estimated ? ' ca.' : ''}</span><span class="mono lvg-num">${esc(planned)}</span></div>`
      : `<div class="lvg-big"><span class="lv-k">${g.distance ? 'Davor noch' : 'Ihr eröffnet die Show'}</span>${g.distance ? `<span class="mono lvg-num">${g.distance}</span><span class="lvg-unit">${g.distance === 1 ? 'Baustein' : 'Bausteine'}</span>` : ''}</div>`;
  }

  // Was kommt bis dahin? (höchstens 6 Bausteine, damit man es abschätzen kann)
  const before = [];
  if (g && !g.now) {
    for (let i = running ? st.index : 0; i < g.index && before.length < 6; i++) if (!isSection(event.cues[i])) before.push(i);
  }
  const dur = (cue) => (cueSeconds(cue) ? `<span class="muted small mono">${esc(durationText(cueSeconds(cue), { short: true }))}</span>` : '');

  return `
    <section class="lv-group-screen lvg-${state}" aria-live="polite">
      <div class="lvg-head">
        <span class="lvg-name">👯 ${esc(group)}</span>
        <button class="btn small" data-action="live-group" data-value="" title="Wieder die normale Live-Ansicht zeigen">Normale Ansicht</button>
      </div>
      <h2 class="lvg-title">${title}</h2>
      ${big}
      ${g ? `<p class="lvg-cue"><span class="lv-k">${g.now ? 'Jetzt' : 'Euer Auftritt'}</span> ${cueName(g.cue)} ${dur(g.cue)}</p>` : ''}
      ${g?.now && g.cue.notes ? `<p class="lv-notes">ℹ︎ ${esc(g.cue.notes)}</p>` : ''}
      ${before.length ? `
      <div class="lvg-before">
        <span class="lv-k">${running ? 'Bis dahin' : 'Davor'}</span>
        <ol>${before.map((i) => `<li class="${running && i === st.index ? 'is-now' : ''}">${cueName(event.cues[i])} ${running && i === st.index ? '<span class="pill pill-live">Jetzt</span>' : ''} ${dur(event.cues[i])}</li>`).join('')}</ol>
        ${g.distance > before.length ? `<p class="muted small">… und ${plural(g.distance - before.length, 'weiterer', 'weitere')}</p>` : ''}
      </div>` : ''}
      ${lines.map((l) => `<p class="muted">${l}</p>`).join('')}
      ${g?.later ? `<p class="muted small">Danach habt ihr noch ${plural(g.later, 'Auftritt', 'Auftritte')}.</p>` : ''}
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
  'live-group': (el) => {
    const view = $('#live-view');
    if (!view) return;
    saveGroup(view.dataset.event, el.dataset.value);
    window.scrollTo(0, 0);
    ctx.render();
  },
  'live-fullscreen': () => setFullMode(!fullMode.on),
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
});
