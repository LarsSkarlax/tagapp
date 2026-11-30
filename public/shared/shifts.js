// Team-Besetzung einer Veranstaltung („Wer ist dabei?“).
//
// Läuft im Browser UND auf dem Server. Beim Anlegen einer Veranstaltung legt
// man fest, wie viele Leute man je Rolle braucht, z. B. 1× Licht, 1× Ton,
// 3× Auf-/Abbau. Mitglieder tragen sich dann selbst für eine Rolle ein.
//
// event.shifts = [{ id, role, needed, sessionId, people: [{ userId, name, at }] }]
//
// Bei mehrtägigen Veranstaltungen (siehe sessions.js) kann eine Rolle zu
// einem Termin gehören (sessionId), z. B. „Licht – Show 2“. Ohne sessionId
// gilt sie für die ganze Veranstaltung.

import { sessionTitle, sessionsSummary } from './sessions.js';

export const SUGGESTED_SHIFT_ROLES = ['Licht', 'Ton', 'Auf-/Abbau', 'Stage', 'Video', 'Leitung'];
export const MAX_SHIFT_ROLES = 20;
export const MAX_PER_ROLE = 50;

class ShiftError extends Error {
  constructor(message) { super(message); this.name = 'ValidationError'; this.status = 400; }
}

const sameRole = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Prüft die Rollen aus dem Formular. Wer schon eingetragen ist, bleibt
 * eingetragen (über `id`, sonst über den Namen der Rolle) – auch wenn die
 * Anzahl kleiner wird. Fällt eine Rolle weg, fallen auch ihre Einträge weg.
 */
export function sanitizeShifts(input, existing = [], newId = () => globalThis.crypto.randomUUID(), { sessionIds = null } = {}) {
  if (input === undefined || input === null) return existing;
  if (!Array.isArray(input)) throw new ShiftError('Die Besetzung muss eine Liste von Rollen sein.');
  const out = [];
  for (const raw of input) {
    const role = String(raw?.role ?? '').trim();
    if (!role) continue; // leere Zeilen im Formular einfach überspringen
    if (role.length > 40) throw new ShiftError(`Die Rolle „${role.slice(0, 40)}…“ hat einen zu langen Namen (max. 40 Zeichen).`);
    const sessionId = raw?.sessionId ? String(raw.sessionId) : null;
    if (sessionId && sessionIds && !sessionIds.includes(sessionId)) continue; // Termin gibt es nicht mehr
    if (out.some((s) => sameRole(s.role, role) && s.sessionId === sessionId)) throw new ShiftError(`Die Rolle „${role}“ steht doppelt drin.`);
    const needed = Number(raw?.needed ?? 1);
    if (!Number.isInteger(needed) || needed < 1 || needed > MAX_PER_ROLE) {
      throw new ShiftError(`Bei „${role}“ bitte eine Anzahl von 1 bis ${MAX_PER_ROLE} angeben.`);
    }
    const before = existing.find((s) => raw?.id && s.id === raw.id)
      ?? existing.find((s) => !raw?.id && sameRole(s.role, role) && (s.sessionId ?? null) === sessionId);
    out.push({ id: before?.id ?? newId(), role, needed, sessionId, people: before?.people ?? [] });
  }
  if (out.length > MAX_SHIFT_ROLES) throw new ShiftError(`Höchstens ${MAX_SHIFT_ROLES} Rollen pro Veranstaltung.`);
  return out;
}

/** Wie gut ist die Veranstaltung besetzt? */
export function shiftSummary(event) {
  const sessions = event?.sessions ?? [];
  const roles = (event?.shifts ?? []).map((s) => {
    const session = s.sessionId ? sessions.find((x) => x.id === s.sessionId) ?? null : null;
    return {
      id: s.id, role: s.role, needed: s.needed, filled: Math.min(s.people.length, s.needed), people: s.people,
      open: Math.max(0, s.needed - s.people.length),
      sessionId: session?.id ?? null, session: session ? sessionTitle(event, session) : '',
    };
  });
  const needed = roles.reduce((n, r) => n + r.needed, 0);
  const filled = roles.reduce((n, r) => n + r.filled, 0);
  return { roles, needed, filled, open: needed - filled, complete: needed > 0 && filled >= needed };
}

/** Für welche Rollen ist `userId` eingetragen? */
export const rolesOf = (event, userId) => (event?.shifts ?? []).filter((s) => s.people.some((p) => p.userId === userId));

/** „1× Licht“ bzw. „1× Licht (Show 2)“ */
export const roleText = (r, n = r.open) => `${n}× ${r.role}${r.session ? ` (${r.session})` : ''}`;

/** „1× Licht, 2× Auf-/Abbau (Aufbau)“ – nur was noch frei ist. */
export function openRolesText(event) {
  return shiftSummary(event).roles.filter((r) => r.open).map((r) => roleText(r)).join(', ');
}

/** Trägt eine Person in eine Rolle ein. Liefert false, wenn sie dort schon steht. */
export function addToShift(shift, user, ts) {
  if (shift.people.some((p) => p.userId === user.id)) return false;
  if (shift.people.length >= shift.needed) throw new ShiftError(`Bei „${shift.role}“ sind schon alle ${shift.needed} Plätze besetzt.`);
  shift.people.push({ userId: user.id, name: user.displayName, at: ts });
  return true;
}

/** Text der Push-Nachricht zu einer Veranstaltung. */
export function shiftNotification(event, { reminder = false, dateText = event.date } = {}) {
  const sum = shiftSummary(event);
  const multi = (event.sessions?.length ?? 0) > 0;
  const when = [dateText, !multi && event.time ? `${event.time} Uhr` : '', event.location].filter(Boolean).join(' · ');
  const wanted = sum.needed
    ? (sum.open ? `Gesucht: ${openRolesText(event)}` : 'Alle Plätze sind besetzt.')
    : '';
  return {
    title: `${reminder ? 'Noch Leute gesucht' : 'Neue Veranstaltung'}: ${event.title}`,
    body: [when, multi ? sessionsSummary(event) : '', wanted, sum.open ? 'Tippen, um dich einzutragen.' : ''].filter(Boolean).join('\n'),
    url: `#/veranstaltungen/${event.id}/team`,
    tag: `event-${event.id}`,
  };
}
