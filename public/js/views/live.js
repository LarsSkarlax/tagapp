// Live-Ansicht und Regie (#/live/<id> bzw. #/live/<id>/regie).
//
// Live-Ansicht: für alle Geräte (Handy, iPad, Laptop) – auch ohne Anmeldung.
//   Zeigt groß, was JETZT dran ist und was ALS NÄCHSTES kommt, dazu den
//   ganzen Ablauf. Oben wählt man seine Teams (Licht, Ton …): Dann stehen nur
//   deren Anweisungen da, und „Dein nächster Einsatz“ sagt, wann man dran ist.
//   Angemeldete Personen sehen zuerst ihre eigenen Team-Labels.
//
// Regie: wie die Live-Ansicht, dazu die Knöpfe zum Weiterschalten (GO),
//   Zurück, Springen, Beenden. Bedienbar auch mit Tastatur oder einer
//   Presenter-Fernbedienung (Bild↓/Bild↑).
//
// Echtzeit: Mit Server kommt jeder Klick der Regie sofort auf alle Geräte
// (backend.onLive, Server-Sent Events). Ohne Server nur in anderen Tabs
// desselben Geräts.

import {
  liveState, liveMarker, scriptTeams, nextCueFor, blocksFor, plannedTimes, LIVE_STATUS_LABEL,
} from '../../shared/script.js';
import { $, $$, esc, toast, confirmDialog, registerActions, loginHint } from '../ui.js';
import { cueBlocksHtml, cueIcon, cueTimeText, teamStyle } from './script.js';

let ctx;
const svc = () => ctx.backend.service;
// Eigene Auswahl je Gerät – für die Regie getrennt, denn dort will man meist alles sehen.
const teamsKey = () => ($('#live-view.regie') || /\/regie$/.test(location.hash) ? 'technik-inventar:regieTeams' : 'technik-inventar:liveTeams');
let busy = false;

export function initLive(context) {
  ctx = context;
  setInterval(tick, 1000);
  document.addEventListener('keydown', onKey);
  document.addEventListener('visibilitychange', () => { wakeLock = null; syncWakeLock(); });
}

// ---------- Welche Teams will diese Person sehen? ----------

/**
 * Auswahl dieses Geräts. Ohne Auswahl: in der Live-Ansicht die Team-Labels
 * der angemeldeten Person, in der Regie alle Teams.
 */
function chosenTeams() {
  const key = teamsKey();
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (Array.isArray(stored)) return stored.filter((t) => typeof t === 'string');
  } catch { /* egal */ }
  return key.endsWith('regieTeams') ? [] : ctx.user()?.teams ?? [];
}
function saveTeams(list) {
  try { localStorage.setItem(teamsKey(), JSON.stringify(list)); } catch { /* egal */ }
}

// ---------- Ansicht ----------

export async function viewLive(id, mode) {
  const event = await svc().getEvent(id);
  const wantsRegie = mode === 'regie';
  const regie = wantsRegie && ctx.canEdit();
  const st = liveState(event);
  const teams = chosenTeams();
  const times = plannedTimes(event.cues);
  const available = [...scriptTeams(event)];
  for (const t of [...(ctx.user()?.teams ?? []), ...teams]) if (!available.some((x) => x.toLowerCase() === t.toLowerCase())) available.push(t);
  const isOn = (t) => teams.some((x) => x.toLowerCase() === t.toLowerCase());

  const offline = ctx.backend.kind === 'server' && !ctx.backend.isConnected();
  const statusCls = st.status === 'running' ? 'running' : st.status;

  const head = `
    <div class="live-top">
      <a class="muted small" href="#/veranstaltungen/${esc(event.id)}/ablauf">← Live-Script bearbeiten</a>
      <div class="live-title">
        <h1>${esc(event.title)}</h1>
        <span class="live-status ${statusCls}">${st.status === 'running' ? '<span class="live-dot"></span>' : ''}${LIVE_STATUS_LABEL[st.status]}</span>
        <span class="live-clock mono" data-clock></span>
      </div>
      <div class="live-switch">
        <a class="btn small ${regie ? '' : 'on'}" href="#/live/${esc(event.id)}">📺 Live-Ansicht</a>
        ${ctx.canEdit() ? `<a class="btn small ${regie ? 'on' : ''}" href="#/live/${esc(event.id)}/regie">🎬 Regie</a>` : ''}
        ${st.live.by && st.status !== 'off' ? `<span class="muted small">Regie: ${esc(st.live.by.name)}</span>` : ''}
      </div>
      ${ctx.backend.kind === 'local' ? '<p class="muted small">Ohne Server läuft das Live-Script nur auf diesem Gerät (auch in anderen Tabs). Damit alle mitlesen, die App über den gemeinsamen Server öffnen.</p>' : ''}
      ${offline ? '<p class="live-offline">Verbindung zum Server unterbrochen – wird neu verbunden …</p>' : ''}
    </div>`;

  const chips = available.length ? `
    <div class="live-teams">
      <span class="muted small">Anweisungen für:</span>
      <div class="chips">
        <button class="chip ${teams.length ? '' : 'on'}" data-action="live-team" data-team="">Alle</button>
        ${available.map((t) => `<button class="chip team-chip ${isOn(t) ? 'on' : ''}" ${teamStyle(t)} data-action="live-team" data-team="${esc(t)}">${esc(t)}</button>`).join('')}
      </div>
    </div>` : '';

  if (!event.cues.length) {
    return `<div class="live" id="live-view" data-event="${esc(event.id)}">${head}
      <p class="empty">Für diese Veranstaltung gibt es noch kein Live-Script.
      <a href="#/veranstaltungen/${esc(event.id)}/ablauf">Ablauf planen</a></p></div>`;
  }

  const mineNow = st.current && teams.length && blocksFor(st.current, teams).length;
  const mineNext = st.next && teams.length && blocksFor(st.next, teams).length;
  const fromIndex = st.status === 'off' ? -1 : st.index;
  const myNext = nextCueFor(event, st.status === 'off' ? -1 : fromIndex, teams);

  const since = (iso, cue) => (iso ? `<span class="elapsed mono" data-since="${esc(iso)}" data-dur="${cue?.duration ?? ''}"></span>` : '');

  const nowCard = st.status === 'running' && st.current ? `
    <section class="card live-now ${mineNow ? 'mine' : ''}">
      <div class="live-label"><span>Jetzt · ${st.index + 1} von ${st.total}</span>${since(st.live.cueStartedAt, st.current)}</div>
      <h2>${cueIcon(st.current)} ${esc(st.current.title)}</h2>
      ${cueTimeText(st.current, times[st.index]) ? `<p class="muted small">Geplant: ${esc(cueTimeText(st.current, times[st.index]))}</p>` : ''}
      ${st.current.notes ? `<p class="cue-notes big">${esc(st.current.notes)}</p>` : ''}
      ${mineNow ? '<p class="live-you">Du bist dran!</p>' : ''}
      ${cueBlocksHtml(st.current, { teams, big: true })}
    </section>` : st.status === 'ended' ? `
    <section class="card live-now ended">
      <div class="live-label"><span>Beendet</span>${since(st.live.endedAt)}</div>
      <h2>🏁 Alle ${st.total} Bausteine durch</h2>
      <p class="muted">Danke an alle! Jetzt geht es an den Abbau und die Rückkontrolle.</p>
      <p><a class="btn" href="#/veranstaltungen/${esc(event.id)}/rueckkontrolle">Zur Rückkontrolle</a></p>
    </section>` : `
    <section class="card live-now waiting">
      <div class="live-label"><span>Noch nicht gestartet</span></div>
      <h2>Gleich geht’s los</h2>
      <p class="muted">${regie ? 'Mit „Start“ beginnt das Live-Script bei Baustein 1.' : 'Sobald die Regie startet, steht hier, was gerade passiert.'}</p>
    </section>`;

  const upcoming = st.status === 'off' ? event.cues[0] : st.next;
  const upcomingIndex = st.status === 'off' ? 0 : st.index + 1;
  const nextCard = upcoming ? `
    <section class="card live-next ${(st.status === 'off' ? blocksFor(upcoming, teams).length && teams.length : mineNext) ? 'mine' : ''}">
      <div class="live-label"><span>${st.status === 'off' ? 'Als Erstes' : 'Als Nächstes'} · ${upcomingIndex + 1}</span>${cueTimeText(upcoming, times[upcomingIndex]) ? `<span class="muted">${esc(cueTimeText(upcoming, times[upcomingIndex]))}</span>` : ''}</div>
      <h2>${cueIcon(upcoming)} ${esc(upcoming.title)}</h2>
      ${upcoming.notes ? `<p class="cue-notes">${esc(upcoming.notes)}</p>` : ''}
      ${cueBlocksHtml(upcoming, { teams })}
    </section>` : st.status === 'running' ? `
    <section class="card live-next">
      <div class="live-label"><span>Als Nächstes</span></div>
      <h2>🏁 Ende</h2>
      <p class="muted small">Das ist der letzte Baustein.</p>
    </section>` : '';

  // „Dein nächster Einsatz“ – nur, wenn es nicht ohnehin schon oben steht.
  const myHint = teams.length && st.status !== 'ended'
    ? myNext && myNext.index > upcomingIndex
      ? `<p class="live-hint" ${teamStyle(teams[0])}>Dein nächster Einsatz: <strong>${myNext.index + 1}. ${esc(myNext.cue.title)}</strong> – in ${myNext.distance} Bausteinen${cueTimeText(myNext.cue, times[myNext.index]) ? ` (${esc(cueTimeText(myNext.cue, times[myNext.index]))})` : ''}</p>`
      : !myNext && !mineNow ? `<p class="live-hint muted">Für ${esc(teams.join(', '))} steht im weiteren Ablauf nichts mehr an.</p>` : ''
    : '';

  const controls = regie ? `
    <div class="regie-bar">
      <button class="btn regie-prev" data-action="live-prev" ${st.status === 'off' ? 'disabled' : ''}>◀ Zurück</button>
      <button class="btn primary regie-go" data-action="live-next" ${st.status === 'ended' ? 'disabled' : ''}>
        <span class="go-main">${st.status === 'off' ? '▶ Start' : st.next ? 'GO ▶' : '🏁 Beenden'}</span>
        ${st.status !== 'ended' ? `<span class="go-sub">${st.status === 'off' ? `1. ${esc(event.cues[0].title)}` : st.next ? `${st.index + 2}. ${esc(st.next.title)}` : 'letzter Baustein'}</span>` : ''}
      </button>
      <div class="regie-more">
        ${st.status === 'running' ? '<button class="btn small" data-action="live-stop">Beenden</button>' : ''}
        ${st.status !== 'off' ? '<button class="btn small" data-action="live-reset">Zurücksetzen</button>' : ''}
      </div>
    </div>
    <p class="muted small regie-keys">Tastatur oder Presenter: Leertaste, → oder Bild↓ = weiter · ← oder Bild↑ = zurück. Tippe im Ablauf auf „Hierhin“, um zu springen.</p>`
    : wantsRegie ? loginHint('Für die Regie') : '';

  const listItem = (cue, i) => {
    const cls = st.status === 'ended' || i < st.index ? 'is-done' : i === st.index && st.status === 'running' ? 'is-current' : '';
    const mine = teams.length && blocksFor(cue, teams).length;
    return `
      <li class="card cue ${cls} ${mine ? 'mine' : ''}" data-cue="${esc(cue.id)}">
        <span class="cue-num">${i + 1}</span>
        <div class="cue-body">
          <div class="cue-head">
            ${cueIcon(cue)}
            <strong class="cue-title">${esc(cue.title)}</strong>
            <span class="cue-time muted small">${esc(cueTimeText(cue, times[i]))}</span>
          </div>
          ${cue.notes ? `<p class="cue-notes">${esc(cue.notes)}</p>` : ''}
          ${cueBlocksHtml(cue, { teams })}
        </div>
        ${regie && cls !== 'is-current' ? '<div class="cue-tools"><button class="btn small" data-action="live-goto">▶ Hierhin</button></div>' : ''}
      </li>`;
  };

  return `
    <div class="live ${regie ? 'regie' : ''}" id="live-view" data-event="${esc(event.id)}" data-marker="${esc(liveMarker(event))}">
      ${head}
      ${controls}
      ${chips}
      <div class="live-grid">${nowCard}${nextCard}</div>
      ${myHint}
      <h3>Ablauf</h3>
      <ol class="cue-list live-list">${event.cues.map(listItem).join('')}</ol>
    </div>`;
}

// ---------- Uhr, Zeit im Cue, Bildschirm wach halten ----------

const two = (n) => String(n).padStart(2, '0');
function fmtElapsed(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  return h ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${two(Math.floor(s / 60))}:${two(s % 60)}`;
}

function tick() {
  if (document.body.dataset.page !== 'live') { syncWakeLock(); return; }
  const now = ctx.backend.serverNow();
  for (const el of $$('[data-clock]')) el.textContent = new Date(now).toLocaleTimeString('de-DE');
  for (const el of $$('[data-since]')) {
    const ms = now - Date.parse(el.dataset.since);
    const dur = el.dataset.dur ? Number(el.dataset.dur) * 60000 : null;
    el.textContent = dur ? `${fmtElapsed(ms)} / ${fmtElapsed(dur)}` : fmtElapsed(ms);
    el.classList.toggle('over', Boolean(dur) && ms > dur);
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
  for (const b of $$('.regie-bar button')) b.disabled = true;
  try {
    await svc().liveControl(view.dataset.event, { action, from: view.dataset.marker ?? '', ...extra });
  } catch (err) {
    if (err.status === 409) toast(err.message);
    else throw err;
  } finally {
    busy = false;
    ctx.render();
  }
}

function onKey(e) {
  if (!$('#live-view.regie') || $('dialog[open]')) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const next = [' ', 'ArrowRight', 'PageDown', 'ArrowDown'].includes(e.key);
  const prev = ['ArrowLeft', 'PageUp', 'ArrowUp'].includes(e.key);
  if (!next && !prev) return;
  e.preventDefault();
  const st = $('#live-view').dataset.marker;
  if (next && st === '#ende') return;
  if (prev && st === '') return;
  control(next ? 'next' : 'prev').catch(ctx.handleError);
}

registerActions({
  'live-team': (el) => {
    const team = el.dataset.team;
    let list = chosenTeams();
    if (!team) list = [];
    else if (list.some((t) => t.toLowerCase() === team.toLowerCase())) list = list.filter((t) => t.toLowerCase() !== team.toLowerCase());
    else list = [...list, team];
    saveTeams(list);
    ctx.render();
  },
  'live-next': () => control('next'),
  'live-prev': () => control('prev'),
  'live-goto': (el) => control('goto', { cueId: el.closest('[data-cue]').dataset.cue }),
  'live-stop': async () => {
    if (!(await confirmDialog('Live-Script beenden? Alle Geräte zeigen dann „Beendet“.', 'Beenden'))) return;
    await control('stop');
  },
  'live-reset': async () => {
    if (!(await confirmDialog('Live-Script zurücksetzen? Danach steht es wieder auf „Noch nicht gestartet“.', 'Zurücksetzen', true))) return;
    await control('reset');
  },
});
