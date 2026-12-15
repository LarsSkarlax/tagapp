// Bildschirmschoner „Studio-Uhr“: große Uhr mit Sekundenkranz wie im Studio,
// daneben Beginn und Ende der nächsten Show mit Countdowns.
//
// Startet nach einer einstellbaren Zeit ohne Bedienung (Einstellungen ›
// Dieses Gerät, pro Gerät gespeichert) oder sofort über den Uhr-Knopf oben in
// der Leiste, die Schnellsuche („Uhr“) bzw. den Knopf in den Einstellungen.
// Von Hand gestartet geht die Uhr zusätzlich ins echte Vollbild des Browsers
// (js/fullscreen.js), wo das Gerät das kann. Beenden: tippen, klicken,
// eine Taste drücken oder die Maus deutlich bewegen – das Vollbild endet mit.
//
// Startet NICHT, solange ein Dialog offen ist (nichts geht verloren), in der
// Live-Ansicht (dort schaut die Crew mit) und wenn die App im Hintergrund ist.
//
// Welche Veranstaltung gezeigt wird, steht in shared/clock.js.

import { showTimes, countdownText, countdownState, dayText } from '../shared/clock.js';
import { enterFullscreen, exitFullscreen, onFullscreenChange } from './fullscreen.js';

const KEY = 'technik-inventar:screensaver'; // Minuten, „0“ = aus
const AWAKE_KEY = 'technik-inventar:screensaver-awake'; // „1“ = Bildschirm anlassen
export const IDLE_CHOICES = [0, 1, 2, 5, 10, 15, 30, 60];
const DEFAULT_MINUTES = 10;

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* egal */ } },
};

export function getIdleMinutes() {
  const v = Number(store.get(KEY) ?? DEFAULT_MINUTES);
  return Number.isFinite(v) && v >= 0 ? v : DEFAULT_MINUTES;
}
export const setIdleMinutes = (m) => store.set(KEY, String(m));
export const getKeepAwake = () => store.get(AWAKE_KEY) === '1';
export const setKeepAwake = (on) => store.set(AWAKE_KEY, on ? '1' : null);

let loadEvents = async () => [];
let lastActivity = Date.now();
let overlay = null;
let tickTimer = null;
let dataTimer = null;
let events = [];
let wakeLock = null;
let openedAt = 0;
let pointerStart = null;
let ownFullscreen = false; // Vollbild von der Uhr selbst eingeschaltet?

const NS = 'http://www.w3.org/2000/svg';

/** Zifferblatt: 60 Sekunden-Punkte innen, 12 Stunden-Punkte außen. */
function faceSvg() {
  const dots = [];
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
    dots.push(`<circle class="ss-sec" data-i="${i}" cx="${(100 + 84 * Math.cos(a)).toFixed(2)}" cy="${(100 + 84 * Math.sin(a)).toFixed(2)}" r="2.7"/>`);
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    dots.push(`<circle class="ss-hour" cx="${(100 + 94 * Math.cos(a)).toFixed(2)}" cy="${(100 + 94 * Math.sin(a)).toFixed(2)}" r="2.7"/>`);
  }
  return `<svg class="ss-face" viewBox="0 0 200 200" xmlns="${NS}" role="img" aria-label="Uhr">
    ${dots.join('')}
    <text class="ss-time" x="100" y="114" text-anchor="middle">--:--</text>
    <text class="ss-secs" x="100" y="143" text-anchor="middle">00</text>
    <text class="ss-date" x="100" y="70" text-anchor="middle"></text>
  </svg>`;
}

const tile = (id, label) => `
  <div class="ss-tile" data-tile="${id}">
    <span class="ss-label">${label}</span>
    <span class="ss-digits">--:--</span>
    <span class="ss-cap">&nbsp;</span>
  </div>`;

function build() {
  const el = document.createElement('div');
  el.className = 'ss';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Uhr – zum Beenden tippen oder eine Taste drücken');
  el.innerHTML = `
    <div class="ss-wrap">
      <div class="ss-clock">${faceSvg()}</div>
      <div class="ss-side">
        <div class="ss-event"><span class="ss-live" hidden>Live</span><strong class="ss-title"></strong><span class="ss-sub"></span></div>
        ${tile('start', 'Beginn')}
        ${tile('to-start', 'Bis Beginn')}
        ${tile('end', 'Ende')}
        ${tile('to-end', 'Bis Ende')}
      </div>
    </div>
    <p class="ss-hint">Tippen oder Taste drücken zum Beenden</p>`;
  return el;
}

function setTile(name, digits, cap = '', state = '') {
  const t = overlay.querySelector(`[data-tile="${name}"]`);
  t.querySelector('.ss-digits').textContent = digits;
  t.querySelector('.ss-cap').textContent = cap || ' ';
  t.dataset.state = state;
}

function tick() {
  if (!overlay) return;
  const now = new Date();
  const s = now.getSeconds();
  const face = overlay.querySelector('.ss-face');
  face.querySelector('.ss-time').textContent = now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  face.querySelector('.ss-secs').textContent = String(s).padStart(2, '0');
  face.querySelector('.ss-date').textContent = now.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  for (const dot of face.querySelectorAll('.ss-sec')) dot.classList.toggle('on', Number(dot.dataset.i) <= s);

  const x = showTimes(events, now);
  overlay.querySelector('.ss-title').textContent = x ? x.title : 'Keine Veranstaltung geplant';
  overlay.querySelector('.ss-sub').textContent = x ? x.sub : 'Sobald eine Veranstaltung mit Uhrzeit eingetragen ist, stehen hier Beginn und Ende.';
  overlay.querySelector('.ss-live').hidden = !x?.live;
  overlay.classList.toggle('ss-empty', !x);
  if (!x) {
    for (const n of ['start', 'to-start', 'end', 'to-end']) setTile(n, '--:--');
  } else {
    const day = dayText(x.date, now);
    setTile('start', x.start ? clockOf(x.start) : '--:--', x.start ? day : `${day} · keine Uhrzeit`);
    if (x.start) {
      const ms = x.start - now;
      const st = countdownState(ms);
      setTile('to-start', countdownText(ms), st === 'past' ? 'läuft seit' : st === 'wait' && ms >= 86400000 ? `bis ${day}` : 'bis zum Beginn', st);
    } else setTile('to-start', '--:--');
    setTile('end', x.end ? clockOf(x.end) : '--:--', x.end ? dayText(isoOf(x.end), now) : 'kein Ende eingetragen');
    if (x.end) {
      const ms = x.end - now;
      const st = countdownState(ms, { soon: 5 * 60000 });
      // Läuft die Show schon, zählt „Bis Ende“ grün herunter.
      const running = st === 'wait' && x.start && x.start <= now;
      setTile('to-end', countdownText(ms), st === 'past' ? 'vorbei seit' : 'bis zum Ende', running ? 'run' : st);
    } else setTile('to-end', '--:--');
  }
  // Genau zum nächsten Sekundenwechsel weiterticken.
  tickTimer = setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
}

const clockOf = (d) => d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const isoOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

async function refresh() {
  try { events = await loadEvents(); } catch { /* Uhr läuft trotzdem */ }
}

async function requestWake() {
  if (!getKeepAwake() || !navigator.wakeLock || document.visibilityState !== 'visible') return;
  try { wakeLock = await navigator.wakeLock.request('screen'); } catch { wakeLock = null; }
}

/**
 * Uhr zeigen. `fullscreen: true` (nur aus einem Klick heraus): zusätzlich
 * echtes Vollbild, damit auch Browserleiste und Taskleiste verschwinden.
 */
export async function openScreensaver({ fullscreen = false } = {}) {
  if (overlay) return;
  if (fullscreen) {
    // Gleich zu Beginn aufrufen – der Browser erlaubt Vollbild nur direkt nach dem Klick.
    enterFullscreen().then((ok) => {
      if (ok && overlay) ownFullscreen = true;
      else if (ok) exitFullscreen();
    });
  }
  overlay = build();
  document.body.append(overlay);
  document.documentElement.classList.add('ss-open');
  openedAt = Date.now();
  pointerStart = null;
  overlay.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); closeScreensaver(); });
  tick();
  await refresh();
  if (overlay) tick();
  clearInterval(dataTimer);
  dataTimer = setInterval(refresh, 30000);
  requestWake();
}

export function closeScreensaver() {
  if (!overlay) return;
  clearTimeout(tickTimer);
  clearInterval(dataTimer);
  overlay.remove();
  overlay = null;
  document.documentElement.classList.remove('ss-open');
  wakeLock?.release?.().catch(() => {});
  wakeLock = null;
  lastActivity = Date.now();
  if (ownFullscreen) { ownFullscreen = false; exitFullscreen(); }
}

export const screensaverOpen = () => Boolean(overlay);

/** Darf er jetzt von selbst starten? */
function mayStart() {
  if (overlay || document.visibilityState !== 'visible') return false;
  if (document.querySelector('dialog[open]')) return false;
  if (document.body.dataset.page === 'live') return false;
  return true;
}

function activity(e) {
  lastActivity = Date.now();
  if (!overlay) return;
  if (e.type === 'pointermove') {
    // Kleines Wackeln an Maus oder Tisch soll die Uhr nicht beenden.
    if (e.pointerType !== 'mouse' || Date.now() - openedAt < 800) return;
    pointerStart ??= { x: e.clientX, y: e.clientY };
    if (Math.hypot(e.clientX - pointerStart.x, e.clientY - pointerStart.y) < 40) return;
    closeScreensaver();
    return;
  }
  if (e.type === 'keydown') {
    e.preventDefault();
    e.stopPropagation();
    closeScreensaver();
  }
  if (e.type === 'wheel') closeScreensaver();
  // Tippen/Klicken beendet über den click-Handler der Uhr, damit der Klick
  // nicht auf dem Knopf darunter landet.
}

/** `getEvents`: liefert die Veranstaltungen (oder [] ohne Anmeldung). */
export function initScreensaver({ getEvents }) {
  loadEvents = getEvents;
  for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll']) {
    window.addEventListener(type, activity, { capture: true, passive: type !== 'keydown' });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { lastActivity = Date.now(); if (overlay) requestWake(); }
  });
  window.addEventListener('tag:screensaver', () => openScreensaver());
  // Mit Esc aus dem Vollbild: Uhr gleich mit beenden.
  onFullscreenChange((on) => { if (!on && ownFullscreen) { ownFullscreen = false; closeScreensaver(); } });
  setInterval(() => {
    const minutes = getIdleMinutes();
    if (minutes > 0 && Date.now() - lastActivity >= minutes * 60000 && mayStart()) openScreensaver();
  }, 5000);
}

export const idleLabel = (m) => (m === 0 ? 'Aus' : m === 60 ? 'Nach 1 Stunde' : `Nach ${m} ${m === 1 ? 'Minute' : 'Minuten'}`);
