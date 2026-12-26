// Termine einer Veranstaltung (mehrtägig: Proben, Aufbau, Shows, Abbau).
//
// Läuft im Browser UND auf dem Server. Eine kleine Veranstaltung hat nur
// `date` und `time` – so wie bisher. Größere Projekte (z. B. Musical: vier
// Tage Proben, dann drei Shows an zwei Tagen) bekommen zusätzlich eine Liste
// von Terminen. Es bleibt EINE Veranstaltung mit einer Geräteliste, einem
// Live-Script und einer Rückkontrolle.
//
// event.sessions = [{ id, type, date, time, endTime, label, liveAt }]
//   type     probe | aufbau | show | abbau | sonst
//   liveAt   wann das Live-Script für diesen Termin gestartet wurde (Shows)
//
// Mit Terminen wird `event.date`/`event.time` automatisch auf den ersten
// Termin gesetzt und `event.endDate` auf den letzten Tag. So funktionieren
// Listen, Sortierung und alles Ältere unverändert weiter.

export const SESSION_TYPES = [
  { id: 'aufbau', label: 'Aufbau', plural: 'Aufbau', icon: '🔧' },
  { id: 'probe', label: 'Probe', plural: 'Proben', icon: '🔁' },
  { id: 'show', label: 'Show', plural: 'Shows', icon: '⭐' },
  { id: 'abbau', label: 'Abbau', plural: 'Abbau', icon: '📦' },
  { id: 'sonst', label: 'Termin', plural: 'Termine', icon: '📌' },
];
export const MAX_SESSIONS = 60;
const TYPE = Object.fromEntries(SESSION_TYPES.map((t) => [t.id, t]));

class SessionError extends Error {
  constructor(message) { super(message); this.name = 'ValidationError'; this.status = 400; }
}

export const sessionType = (s) => TYPE[s?.type] ?? TYPE.sonst;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const ID = /^[\w-]{1,64}$/;

const byTime = (a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || '');

/**
 * Prüft die Termine aus dem Formular und sortiert sie nach Datum/Uhrzeit.
 * Zeilen ohne Datum werden übersprungen. Neue Termine dürfen schon eine id
 * mitbringen (vom Formular), damit Rollen im selben Schritt darauf zeigen können.
 */
export function sanitizeSessions(input, existing = [], newId = () => globalThis.crypto.randomUUID()) {
  if (input === undefined || input === null) return existing;
  if (!Array.isArray(input)) throw new SessionError('Die Termine müssen eine Liste sein.');
  const out = [];
  for (const raw of input) {
    const date = String(raw?.date ?? '').trim();
    if (!date) continue;
    if (!DATE.test(date)) throw new SessionError(`„${date}“ ist kein Datum (JJJJ-MM-TT).`);
    const type = TYPE[raw?.type] ? raw.type : 'sonst';
    const time = String(raw?.time ?? '').trim();
    const endTime = String(raw?.endTime ?? '').trim();
    for (const t of [time, endTime]) if (t && !CLOCK.test(t)) throw new SessionError(`„${t}“ ist keine Uhrzeit (HH:MM).`);
    const label = String(raw?.label ?? '').trim();
    if (label.length > 60) throw new SessionError('Die Bezeichnung eines Termins ist zu lang (max. 60 Zeichen).');
    const before = existing.find((s) => s.id === raw?.id);
    const id = before?.id ?? (typeof raw?.id === 'string' && ID.test(raw.id) && !out.some((s) => s.id === raw.id) ? raw.id : newId());
    out.push({ id, type, date, time, endTime, label, liveAt: before?.liveAt ?? null });
  }
  if (out.length > MAX_SESSIONS) throw new SessionError(`Höchstens ${MAX_SESSIONS} Termine pro Veranstaltung.`);
  return out.sort(byTime);
}

/** Setzt Datum, Uhrzeit und letzten Tag einer Veranstaltung passend zu ihren Terminen. */
export function applySessionDates(event) {
  const list = event.sessions ?? [];
  if (list.length) {
    event.date = list[0].date;
    event.time = list[0].time;
    event.endDate = list[list.length - 1].date;
  } else {
    event.endDate = '';
  }
  return event;
}

export const hasSessions = (event) => (event?.sessions?.length ?? 0) > 0;
/** Letzter Tag (bei einfachen Veranstaltungen = Datum). */
export const lastDate = (event) => event?.endDate || event?.date || '';
export const isMultiDay = (event) => Boolean(event?.endDate && event.date && event.endDate !== event.date);

/** „Show 2“ (bei mehreren Shows), „Aufbau“, oder die eigene Bezeichnung. */
export function sessionTitle(event, session) {
  if (!session) return '';
  if (session.label) return session.label;
  const type = sessionType(session);
  const same = (event?.sessions ?? []).filter((s) => s.type === session.type && !s.label);
  return same.length > 1 ? `${type.label} ${same.indexOf(session) + 1}` : type.label;
}

/** „Sa 7.3.“ */
export function shortDay(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T12:00:00`);
  return `${d.toLocaleDateString('de-DE', { weekday: 'short' }).replace('.', '')} ${d.getDate()}.${d.getMonth() + 1}.`;
}

export const timeRange = (s) => (s.time ? `${s.time}${s.endTime ? `–${s.endTime}` : ''} Uhr` : '');

/** „Show 2, Sa 7.3., 19:00–21:30 Uhr“ */
export const sessionText = (event, s, { day = true } = {}) =>
  [sessionTitle(event, s), day ? shortDay(s.date) : '', timeRange(s)].filter(Boolean).join(', ');

/** „Aufbau, 4 Proben, 3 Shows“ */
export function sessionsSummary(event) {
  const list = event?.sessions ?? [];
  return SESSION_TYPES.map((t) => {
    const n = list.filter((s) => s.type === t.id).length;
    if (!n) return '';
    return n === 1 ? t.label : `${n} ${t.plural}`;
  }).filter(Boolean).join(', ');
}

/** „2.–8.3.“ bzw. „28.2.–3.3.“ */
export function dateRangeText(event) {
  if (!isMultiDay(event)) return '';
  const a = new Date(`${event.date}T12:00:00`);
  const b = new Date(`${event.endDate}T12:00:00`);
  const left = a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear() ? `${a.getDate()}.` : `${a.getDate()}.${a.getMonth() + 1}.`;
  return `${left}–${b.getDate()}.${b.getMonth() + 1}.`;
}

/** Zeitraum ausgeschrieben: „17. und 18. Dezember“, „2. bis 8. März“, „28. Februar bis 3. März“ (Jahr nur, wenn nicht dieses). */
export function longDateText(event, thisYear = new Date().getFullYear()) {
  if (!event?.date) return '';
  const day = (iso, month = true) => new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', month ? { day: 'numeric', month: 'long' } : { day: 'numeric' }).replace(/^(\d+)$/, '$1.');
  const last = lastDate(event);
  const year = Number(last.slice(0, 4)) === thisYear ? '' : ` ${last.slice(0, 4)}`;
  if (last === event.date) return day(event.date) + year;
  const sameMonth = last.slice(0, 7) === event.date.slice(0, 7);
  const next = Math.round((new Date(`${last}T12:00:00`) - new Date(`${event.date}T12:00:00`)) / 86400000) === 1;
  return `${day(event.date, !sameMonth)} ${next ? 'und' : 'bis'} ${day(last)}${year}`;
}

/** Termine nach Tag gruppiert: [{ date, sessions }] */
export function sessionDays(event) {
  const days = new Map();
  for (const s of event?.sessions ?? []) {
    if (!days.has(s.date)) days.set(s.date, []);
    days.get(s.date).push(s);
  }
  return [...days].map(([date, sessions]) => ({ date, sessions }));
}

/** Ist der Termin zum Zeitpunkt (Datum `t`, Uhrzeit `clock`) schon vorbei? */
const over = (s, t, clock) => s.date < t || (s.date === t && Boolean(s.endTime) && s.endTime <= clock);

/**
 * Der Termin, um den es gerade geht: der laufende bzw. nächste von heute,
 * sonst der nächste an einem späteren Tag. `null`, wenn alle vorbei sind.
 * `types` schränkt ein (z. B. nur Shows).
 */
export function nextSession(event, t, clock = '00:00', { types } = {}) {
  const list = (event?.sessions ?? []).filter((s) => !types || types.includes(s.type));
  return list.find((s) => !over(s, t, clock)) ?? null;
}

/** Läuft der Termin gerade (heute, zwischen Beginn und Ende)? */
export const isNow = (s, t, clock) => Boolean(s) && s.date === t && (!s.time || s.time <= clock) && !over(s, t, clock);

/** Die Show, für die das Live-Script startet: laufend/nächste, sonst die letzte. */
export function showFor(event, t, clock) {
  const shows = (event?.sessions ?? []).filter((s) => s.type === 'show');
  if (!shows.length) return null;
  return nextSession(event, t, clock, { types: ['show'] }) ?? shows[shows.length - 1];
}

/** Gibt es nach diesem Termin noch eine Show? */
export function showAfter(event, session) {
  const shows = (event?.sessions ?? []).filter((s) => s.type === 'show');
  const i = shows.findIndex((s) => s.id === session?.id);
  return i >= 0 ? shows[i + 1] ?? null : null;
}
