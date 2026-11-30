// Live-Ansicht und Regie (#/live/<id> bzw. #/live/<id>/regie).
//
// Live-Ansicht: für alle Geräte (Handy, iPad, Laptop) – auch ohne Anmeldung.
//   Zeigt groß, was JETZT dran ist und was ALS NÄCHSTES kommt, darunter den
//   Ablauf (gegliedert nach Akten, Erledigtes eingeklappt). Hat der Baustein
//   ein Textbuch, steht es mit der aktuellen Zeile im „Jetzt“-Kasten.
//   Oben wählt man seine Teams (Licht, Ton …) und – bei Theater – seine
//   Rollen: Dann stehen nur die passenden Anweisungen da, der eigene Text ist
//   hervorgehoben, und „Dein nächster Einsatz/Text“ sagt, wann man dran ist.
//   Angemeldete Personen sehen zuerst ihre eigenen Team-Labels.
//
// Regie: wie die Live-Ansicht, dazu GO (nächster Baustein), Zurück, Springen,
//   Beenden – und im Textbuch Zeile für Zeile mitgehen (Zeile antippen oder
//   ↓/↑). Bedienbar auch mit Tastatur oder einer Presenter-Fernbedienung.
//
// Echtzeit: Mit Server kommt jeder Klick der Regie sofort auf alle Geräte
// (backend.onLive, Server-Sent Events). Ohne Server nur in anderen Tabs
// desselben Geräts.

import {
  liveState, liveMarker, scriptTeams, scriptRoles, nextCueFor, nextLineFor, blocksFor, techLinesFor, cueHasTeam, cueHasRole,
  plannedTimes, cueNumbers, groupBySection, isSection, LIVE_STATUS_LABEL,
} from '../../shared/script.js';
import { $, $$, esc, toast, confirmDialog, registerActions, registerChanges, loginHint, plural, today } from '../ui.js';
import { showFor, showAfter, sessionText, sessionTitle } from '../../shared/sessions.js';
import { cueBlocksHtml, cueIcon, cueTimeText, teamStyle, teamPill, scriptLinesHtml, linesSummary } from './script.js';

let ctx;
const svc = () => ctx.backend.service;
let busy = false;
let showDone = false; // erledigte Bausteine im Ablauf aufgeklappt?

export function initLive(context) {
  ctx = context;
  setInterval(tick, 1000);
  document.addEventListener('keydown', onKey);
  document.addEventListener('visibilitychange', () => { wakeLock = null; syncWakeLock(); });
}

// ---------- Welche Teams / Rollen will diese Person sehen? ----------
// Eigene Auswahl je Gerät – für die Regie getrennt, denn dort will man meist alles sehen.

const isRegiePage = () => Boolean($('#live-view.regie')) || /\/regie$/.test(location.hash);
const prefKey = (what) => `technik-inventar:${isRegiePage() ? 'regie' : 'live'}${what}`;

function chosen(what) {
  try {
    const stored = JSON.parse(localStorage.getItem(prefKey(what)) ?? 'null');
    if (Array.isArray(stored)) return stored.filter((t) => typeof t === 'string');
  } catch { /* egal */ }
  // Ohne Auswahl: in der Live-Ansicht die Team-Labels der angemeldeten Person.
  return what === 'Teams' && !isRegiePage() ? ctx.user()?.teams ?? [] : [];
}
function save(what, list) {
  try { localStorage.setItem(prefKey(what), JSON.stringify(list)); } catch { /* egal */ }
}
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

// ---------- Ansicht ----------

export async function viewLive(id, mode) {
  const event = await svc().getEvent(id);
  const wantsRegie = mode === 'regie';
  const regie = wantsRegie && ctx.canRegie();
  const st = liveState(event);
  const teams = chosen('Teams');
  const roles = chosen('Roles');
  const times = plannedTimes(event.cues);
  const numbers = cueNumbers(event.cues);
  const availableTeams = [...scriptTeams(event)];
  for (const t of [...(ctx.user()?.teams ?? []), ...teams]) if (!availableTeams.some((x) => same(x, t))) availableTeams.push(t);
  const availableRoles = scriptRoles(event);
  const offline = ctx.backend.kind === 'server' && !ctx.backend.isConnected();

  // Mehrere Shows (mehrtägige Veranstaltung): ein Live-Script, je Show gespielt.
  const shows = (event.sessions ?? []).filter((x) => x.type === 'show');
  const clock = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const show = shows.find((x) => x.id === st.live.sessionId) ?? (st.status === 'off' ? showFor(event, today(), clock) : null);
  const nextShow = st.status === 'ended' ? showAfter(event, show) : null;
  const showLine = !shows.length ? '' : regie && st.status === 'off' && shows.length > 1 ? `
      <label class="live-show-pick">⭐ Für welche Show?
        <select data-change="live-session">${shows.map((x) => `<option value="${esc(x.id)}" ${x.id === show?.id ? 'selected' : ''}>${esc(sessionText(event, x))}${x.liveAt ? ' ✓' : ''}</option>`).join('')}</select>
      </label>` : show ? `<p class="live-show">⭐ ${esc(sessionText(event, show))}${shows.length > 1 ? ` <span class="muted small">(${shows.indexOf(show) + 1} von ${shows.length})</span>` : ''}</p>` : '';

  const head = `
    <div class="live-top">
      <a class="muted small" href="#/veranstaltungen/${esc(event.id)}/ablauf">← Live-Script bearbeiten</a>
      <div class="live-title">
        <h1>${esc(event.title)}</h1>
        <span class="live-status ${st.status}">${st.status === 'running' ? '<span class="live-dot"></span>' : ''}${LIVE_STATUS_LABEL[st.status]}</span>
        <span class="live-clock mono" data-clock></span>
      </div>
      ${showLine}
      <div class="live-switch">
        <a class="btn small ${regie ? '' : 'on'}" href="#/live/${esc(event.id)}">📺 Live-Ansicht</a>
        ${ctx.canRegie() ? `<a class="btn small ${regie ? 'on' : ''}" href="#/live/${esc(event.id)}/regie">🎬 Regie</a>` : ''}
        ${st.live.by && st.status !== 'off' ? `<span class="muted small">Regie: ${esc(st.live.by.name)}</span>` : ''}
      </div>
      ${ctx.backend.kind === 'local' ? '<p class="muted small">Ohne Server läuft das Live-Script nur auf diesem Gerät (auch in anderen Tabs). Damit alle mitlesen, die App über den gemeinsamen Server öffnen.</p>' : ''}
      ${wantsRegie && !regie && ctx.user() ? '<p class="live-hint">Die Regie dürfen nur Admins und Mitglieder mit Regie-Recht führen. Ein Admin kann es dir unter Einstellungen › Benutzer geben. Hier siehst du die Live-Ansicht.</p>' : ''}
      ${offline ? '<p class="live-offline">Verbindung zum Server unterbrochen – wird neu verbunden …</p>' : ''}
    </div>`;

  const chipRow = (label, what, list, on) => `
    <div class="live-teams">
      <span class="muted small">${label}</span>
      <div class="chips">
        <button class="chip ${on.length ? '' : 'on'}" data-action="live-filter" data-what="${what}" data-value="">Alle</button>
        ${list.map((t) => `<button class="chip team-chip ${on.some((x) => same(x, t)) ? 'on' : ''}" ${teamStyle(t)} data-action="live-filter" data-what="${what}" data-value="${esc(t)}">${esc(t)}</button>`).join('')}
      </div>
    </div>`;
  // Hat man schon gewählt, klappt die Auswahl zu (spart Platz auf dem Handy).
  const chipRows = (availableTeams.length ? chipRow('Anweisungen für:', 'Teams', availableTeams, teams) : '')
    + (availableRoles.length ? chipRow('Meine Rolle:', 'Roles', availableRoles, roles) : '');
  const chosenText = [teams.length ? `Anweisungen: ${teams.join(', ')}` : 'Alle Anweisungen', roles.length ? `Rolle: ${roles.join(', ')}` : ''].filter(Boolean).join(' · ');
  const chips = chipRows ? `
    <details class="live-filters" ${teams.length || roles.length ? '' : 'open'}>
      <summary><span class="muted small">Ansicht:</span> <strong>${esc(chosenText)}</strong> <span class="muted small">ändern</span></summary>
      ${chipRows}
    </details>` : '';

  if (!event.cues.some((c) => !isSection(c))) {
    return `<div class="live" id="live-view" data-event="${esc(event.id)}">${head}
      <p class="empty">Für diese Veranstaltung gibt es noch kein Live-Script.
      <a href="#/veranstaltungen/${esc(event.id)}/ablauf">Ablauf planen</a></p></div>`;
  }

  const cur = st.current;
  const mineNow = cur && cueHasTeam(cur, teams);
  const myRoleNow = cur && cueHasRole(cur, roles);
  const since = (iso, cue) => (iso ? `<span class="elapsed mono" data-since="${esc(iso)}" data-dur="${cue?.duration ?? ''}"></span>` : '');
  const crumbs = (cue, index) => {
    const sec = cue ? groupSection(event.cues, index) : null;
    return sec ? `<span class="live-crumb">${esc(sec.title)} ›</span> ` : '';
  };

  // Was kommt für meine Teams als Nächstes in dieser Szene (Technik im Text)?
  const techAhead = cur && teams.length ? techLinesFor(cur, teams).find((l) => cur.lines.indexOf(l) > st.lineIndex) : null;
  const techAheadIn = techAhead ? cur.lines.indexOf(techAhead) - Math.max(st.lineIndex, -1) : 0;

  const nowCard = st.status === 'running' && cur ? `
    <section class="card live-now ${mineNow || myRoleNow ? 'mine' : ''}">
      <div class="live-label"><span>${crumbs(cur, st.index)}Jetzt · ${st.number} von ${st.total}</span>${since(st.live.cueStartedAt, cur)}</div>
      <h2>${cueIcon(cur)} ${esc(cur.title)}</h2>
      ${cueTimeText(cur, times[st.index]) ? `<p class="muted small">Geplant: ${esc(cueTimeText(cur, times[st.index]))}</p>` : ''}
      ${cur.notes ? `<p class="cue-notes big">${esc(cur.notes)}</p>` : ''}
      ${blocksFor(cur, teams).length && teams.length ? '<p class="live-you">Du bist dran!</p>' : ''}
      ${cueBlocksHtml(cur, { teams, big: true })}
      ${techAhead ? `<p class="live-ahead" ${teamStyle(techAhead.team)}>Gleich für dich: ${teamPill(techAhead.team)} ${techAhead.ref ? `<span class="cue-ref">${esc(techAhead.ref)}</span>` : ''} ${esc(techAhead.text)} <span class="muted">– ${techAheadIn <= 1 ? 'als Nächstes im Text' : `in ${techAheadIn} Zeilen`}</span></p>` : ''}
      ${cur.lines.length ? `
        <div class="script-scroll" data-script-scroll>
          ${st.lineIndex < 0 ? '<p class="muted small script-start">▸ Szene beginnt</p>' : ''}
          ${scriptLinesHtml(cur.lines, { teams, roles, current: st.lineIndex, clickable: regie, big: true })}
        </div>` : ''}
    </section>` : st.status === 'ended' ? `
    <section class="card live-now ended">
      <div class="live-label"><span>Beendet</span>${since(st.live.endedAt)}</div>
      <h2>🏁 Alle ${st.total} Bausteine durch</h2>
      ${nextShow ? `
      <p class="muted">Danke an alle! Nächste Show: <strong>${esc(sessionText(event, nextShow))}</strong>.</p>
      ${regie ? `<p><button class="btn primary" data-action="live-next-show" data-session="${esc(nextShow.id)}">⭐ ${esc(sessionTitle(event, nextShow))} vorbereiten</button></p>` : ''}` : `
      <p class="muted">Danke an alle! Jetzt geht es an den Abbau und die Rückkontrolle.</p>
      <p><a class="btn" href="#/veranstaltungen/${esc(event.id)}/rueckkontrolle">Zur Rückkontrolle</a></p>`}
    </section>` : `
    <section class="card live-now waiting">
      <div class="live-label"><span>Noch nicht gestartet</span></div>
      <h2>Gleich geht’s los</h2>
      <p class="muted">${regie ? 'Mit „Start“ beginnt das Live-Script beim ersten Baustein.' : 'Sobald die Regie startet, steht hier, was gerade passiert.'}</p>
    </section>`;

  const upcoming = st.next;
  const upIndex = st.nextIndex;
  const nextCard = upcoming ? `
    <section class="card live-next ${cueHasTeam(upcoming, teams) || cueHasRole(upcoming, roles) ? 'mine' : ''}">
      <div class="live-label"><span>${crumbs(upcoming, upIndex)}${st.status === 'off' ? 'Als Erstes' : 'Als Nächstes'} · ${numbers.get(upcoming.id)}</span>${cueTimeText(upcoming, times[upIndex]) ? `<span class="muted">${esc(cueTimeText(upcoming, times[upIndex]))}</span>` : ''}</div>
      <h2>${cueIcon(upcoming)} ${esc(upcoming.title)}</h2>
      ${upcoming.notes ? `<p class="cue-notes">${esc(upcoming.notes)}</p>` : ''}
      ${cueBlocksHtml(upcoming, { teams })}
      ${upcoming.lines.length ? `<p class="muted small">📜 ${esc(linesSummary(upcoming.lines))}</p>` : ''}
    </section>` : st.status === 'running' ? `
    <section class="card live-next">
      <div class="live-label"><span>Als Nächstes</span></div>
      <h2>🏁 Ende</h2>
      <p class="muted small">Das ist der letzte Baustein.</p>
    </section>` : '';

  // „Dein nächster Einsatz / Text“ – nur, wenn es nicht ohnehin oben steht.
  const hints = [];
  if (teams.length && st.status !== 'ended') {
    const myNext = nextCueFor(event, st.status === 'off' ? -1 : st.index, teams);
    if (myNext && myNext.index > upIndex) {
      hints.push(`<p class="live-hint" ${teamStyle(teams[0])}>Dein nächster Einsatz (${esc(teams.join(', '))}): <strong>${numbers.get(myNext.cue.id)}. ${esc(myNext.cue.title)}</strong> – in ${myNext.distance} Bausteinen${cueTimeText(myNext.cue, times[myNext.index]) ? ` (${esc(cueTimeText(myNext.cue, times[myNext.index]))})` : ''}</p>`);
    } else if (!myNext && !mineNow) {
      hints.push(`<p class="live-hint muted">Für ${esc(teams.join(', '))} steht im weiteren Ablauf nichts mehr an.</p>`);
    }
  }
  if (roles.length && st.status !== 'ended') {
    const line = nextLineFor(event, roles);
    if (line) {
      const where = line.sameCue ? `in dieser Szene, in ${line.lineIndex - Math.max(st.lineIndex, -1)} Zeilen` : `in ${numbers.get(line.cue.id)}. ${esc(line.cue.title)}`;
      hints.push(`<p class="live-hint role" ${teamStyle(line.line.speaker)}>Dein nächster Text (${esc(line.line.speaker)}) – ${where}: <em>„${esc(line.line.text.split('\n')[0].slice(0, 90))}${line.line.text.length > 90 ? ' …' : ''}“</em></p>`);
    } else {
      hints.push(`<p class="live-hint muted">Für ${esc(roles.join(', '))} kommt kein Text mehr.</p>`);
    }
  }

  const controls = regie ? `
    <div class="regie-bar">
      <button class="btn regie-prev" data-action="live-prev" ${st.status === 'off' ? 'disabled' : ''}>◀ Zurück</button>
      <button class="btn primary regie-go" data-action="live-next" ${st.status === 'ended' ? 'disabled' : ''}>
        <span class="go-main">${st.status === 'off' ? '▶ Start' : st.next ? 'GO ▶' : '🏁 Beenden'}</span>
        ${st.status !== 'ended' ? `<span class="go-sub">${st.next ? `${numbers.get(st.next.id)}. ${esc(st.next.title)}` : 'letzter Baustein'}</span>` : ''}
      </button>
      <div class="regie-more">
        ${st.status === 'running' ? '<button class="btn small" data-action="live-stop">Beenden</button>' : ''}
        ${st.status !== 'off' ? '<button class="btn small" data-action="live-reset">Zurücksetzen</button>' : ''}
      </div>
    </div>
    ${st.status === 'running' && cur?.lines.length ? `
    <div class="regie-lines">
      <button class="btn" data-action="live-prev-line" ${st.lineIndex < 0 ? 'disabled' : ''}>▲ Zeile zurück</button>
      <span class="muted small">Textbuch: Zeile ${st.lineIndex + 1} von ${cur.lines.length}</span>
      <button class="btn" data-action="live-next-line" ${st.lineIndex >= cur.lines.length - 1 ? 'disabled' : ''}>▼ Nächste Zeile</button>
    </div>` : ''}
    <p class="muted small regie-keys">Tastatur oder Presenter: Leertaste, → oder Bild↓ = nächster Baustein · ← oder Bild↑ = zurück · ↓/↑ = Zeile im Textbuch. Zeile oder Baustein antippen, um dorthin zu springen.</p>`
    : wantsRegie && !ctx.user() ? loginHint('Für die Regie') : '';

  // Ablauf: nach Akten gegliedert, Erledigtes eingeklappt (bei langen Stücken).
  const doneCount = st.status === 'ended' ? st.total : event.cues.slice(0, Math.max(0, st.index)).filter((c) => !isSection(c)).length;
  const foldDone = doneCount > 3 && !showDone;
  const listItem = ({ cue, index: i }) => {
    const done = st.status === 'ended' || i < st.index;
    if (done && foldDone) return '';
    const cls = done ? 'is-done' : i === st.index && st.status === 'running' ? 'is-current' : '';
    const mine = cueHasTeam(cue, teams) || cueHasRole(cue, roles);
    return `
      <li class="card cue ${cls} ${mine ? 'mine' : ''}" data-cue="${esc(cue.id)}">
        <span class="cue-num">${numbers.get(cue.id)}</span>
        <div class="cue-body">
          <div class="cue-head">
            ${cueIcon(cue)}
            <strong class="cue-title">${esc(cue.title)}</strong>
            <span class="cue-time muted small">${esc(cueTimeText(cue, times[i]))}</span>
          </div>
          ${cue.notes ? `<p class="cue-notes">${esc(cue.notes)}</p>` : ''}
          ${cueBlocksHtml(cue, { teams })}
          ${cue.lines.length ? `<p class="muted small">📜 ${esc(linesSummary(cue.lines))}${teams.length && techLinesFor(cue, teams).length ? ` · ${plural(techLinesFor(cue, teams).length, 'Cue', 'Cues')} für dich im Text` : ''}</p>` : ''}
        </div>
        ${regie && cls !== 'is-current' ? '<div class="cue-tools"><button class="btn small" data-action="live-goto">▶ Hierhin</button></div>' : ''}
      </li>`;
  };
  const list = groupBySection(event.cues).map((g) => {
    const items = g.cues.map(listItem).join('');
    if (!g.section) return items;
    const allDone = g.cues.length && g.cues.every(({ index }) => st.status === 'ended' || index < st.index);
    if (allDone && foldDone) return '';
    return `<li class="live-section ${st.section?.id === g.section.id ? 'is-here' : ''}"><strong>${esc(g.section.title)}</strong> <span class="muted small">${plural(g.cues.length, 'Baustein', 'Bausteine')}</span></li>${items}`;
  }).join('');

  // Nach dem Zeichnen: im Textbuch zur aktuellen Zeile scrollen (nur im Kasten).
  setTimeout(scrollScriptToLine, 0);

  return `
    <div class="live ${regie ? 'regie' : ''}" id="live-view" data-event="${esc(event.id)}" data-marker="${esc(liveMarker(event))}" data-line="${esc(st.line?.id ?? '')}" data-has-lines="${cur?.lines.length ? 'yes' : ''}">
      ${head}
      ${controls}
      ${chips}
      <div class="live-grid">${nowCard}${nextCard}</div>
      ${hints.join('')}
      <h3>Ablauf</h3>
      ${doneCount > 3 ? `<p><button class="link small" data-action="live-toggle-done">${showDone ? 'Erledigte Bausteine ausblenden' : `✓ ${plural(doneCount, 'erledigter Baustein', 'erledigte Bausteine')} – anzeigen`}</button></p>` : ''}
      <ol class="cue-list live-list">${list}</ol>
    </div>`;
}

function groupSection(cues, index) {
  for (let i = index; i >= 0; i--) if (isSection(cues[i])) return cues[i];
  return null;
}

function scrollScriptToLine() {
  const box = $('[data-script-scroll]');
  if (!box) return;
  const line = $('.is-line', box);
  box.scrollTop = line ? Math.max(0, line.offsetTop - box.clientHeight / 3) : 0;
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
    const { what, value } = el.dataset;
    let list = chosen(what);
    if (!value) list = [];
    else if (list.some((t) => same(t, value))) list = list.filter((t) => !same(t, value));
    else list = [...list, value];
    save(what, list);
    ctx.render();
  },
  'live-toggle-done': () => { showDone = !showDone; ctx.render(); },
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
  'live-reset': async () => {
    if (!(await confirmDialog('Live-Script zurücksetzen? Danach steht es wieder auf „Noch nicht gestartet“.', 'Zurücksetzen', true))) return;
    await control('reset');
  },
});

registerChanges({
  'live-session': (el) => control('session', { sessionId: el.value }),
});
