// Studio-Uhr / Bildschirmschoner: Welche Zeiten stehen neben der Uhr?
//
// Läuft im Browser (js/screensaver.js) und in den Tests. Reine Logik ohne DOM.
//
// showTimes(events, now) sucht die Veranstaltung, um die es gerade geht:
//   1. eine Veranstaltung, deren Live-Script gerade läuft,
//   2. sonst die nächste bzw. laufende – früheste zuerst.
// Bei mehrtägigen Veranstaltungen zählt ein Termin von heute (Probe, Aufbau,
// Show …), sonst die nächste Show, sonst der nächste Termin.
// Ergebnis: { event, session, title, sub, start, end, date } mit `start`/`end`
// als Date (oder null, wenn keine Uhrzeit eingetragen ist) – oder null.

import { hasSessions, nextSession, sessionTitle } from './sessions.js';

const pad = (n) => String(n).padStart(2, '0');
/** „2026-12-08“ in Ortszeit */
export const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** „18:47“ in Ortszeit */
export const clockText = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Datum + Uhrzeit (Ortszeit) als Date. */
export function at(date, time) {
  if (!date || !time) return null;
  const [y, m, d] = date.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, min, 0, 0);
}

/** Ende als Date; endet es „vor“ dem Beginn, geht es über Mitternacht. */
function endAt(date, time, endTime) {
  const end = at(date, endTime);
  const start = at(date, time);
  if (end && start && end <= start) end.setDate(end.getDate() + 1);
  return end;
}

/** Ist eine einfache Veranstaltung (ohne Termine) vorbei? Ohne Ende: am Ende des Tages. */
function simpleOver(e, now) {
  const end = endAt(e.date, e.time, e.endTime);
  if (end) return end <= now;
  return e.date < isoDay(now);
}

function slotFor(e, now) {
  if (hasSessions(e)) {
    const t = isoDay(now);
    const clock = clockText(now);
    let s = null;
    if (e.live?.status === 'running' && e.live.sessionId) s = e.sessions.find((x) => x.id === e.live.sessionId) ?? null;
    if (!s) {
      const next = nextSession(e, t, clock);
      s = next?.date === t ? next : nextSession(e, t, clock, { types: ['show'] }) ?? next;
    }
    if (!s) return null;
    return { event: e, session: s, date: s.date, start: at(s.date, s.time), end: endAt(s.date, s.time, s.endTime) };
  }
  if (!e.date) return null;
  if (simpleOver(e, now) && e.live?.status !== 'running') return null;
  return { event: e, session: null, date: e.date, start: at(e.date, e.time), end: endAt(e.date, e.time, e.endTime) };
}

/** Sortierschlüssel: Tag, dann Uhrzeit (ohne Uhrzeit = Tagesbeginn). */
const sortKey = (x) => `${x.date} ${x.start ? clockText(x.start) : '00:00'}`;

export function showTimes(events = [], now = new Date()) {
  const slots = events.map((e) => slotFor(e, now)).filter(Boolean);
  if (!slots.length) return null;
  const live = slots.filter((x) => x.event.live?.status === 'running');
  const pick = (live.length ? live : slots).sort((a, b) => sortKey(a).localeCompare(sortKey(b)))[0];
  const e = pick.event;
  return {
    ...pick,
    title: e.title,
    sub: [pick.session ? sessionTitle(e, pick.session) : '', e.location].filter(Boolean).join(' · '),
    live: e.live?.status === 'running',
  };
}

/**
 * Countdown-Text. Positiv = noch so lange, negativ = schon so lange vorbei.
 * Unter 100 Stunden „HH:MM:SS“ (wie an einer Studio-Uhr), darüber „12 Tage“.
 */
export function countdownText(ms) {
  const sign = ms < 0 ? '+' : '';
  // Aufrunden beim Herunterzählen: 0,4 s vor Beginn steht noch 00:00:01.
  const total = ms < 0 ? Math.floor(-ms / 1000) : Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  if (h >= 100) {
    const days = Math.floor(total / 86400);
    return `${sign}${days} Tage`;
  }
  return `${sign}${pad(h)}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

/** „heute“, „morgen“, „Do 17.12.“ */
export function dayText(date, now = new Date()) {
  if (!date) return '';
  const t = isoDay(now);
  if (date === t) return 'heute';
  const next = new Date(now); next.setDate(next.getDate() + 1);
  if (date === isoDay(next)) return 'morgen';
  const d = at(date, '12:00');
  return `${d.toLocaleDateString('de-DE', { weekday: 'short' }).replace('.', '')} ${d.getDate()}.${d.getMonth() + 1}.`;
}

/**
 * Zustand eines Countdowns für die Farbe:
 *   wait (normal), soon (≤ 10 Min.), now (≤ 1 Min.), past (Zeitpunkt überschritten)
 */
export function countdownState(ms, { soon = 10 * 60000 } = {}) {
  if (ms <= 0) return 'past';
  if (ms <= 60000) return 'now';
  if (ms <= soon) return 'soon';
  return 'wait';
}
