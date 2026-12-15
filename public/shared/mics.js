// Mikrofon-Belegung einer Veranstaltung: Wer trägt welches Mikrofon?
//
// Für größere Theaterstücke mit vielen Funkmikrofonen (Headsets, Handsender).
// Kleinere Veranstaltungen brauchen das nicht, deshalb wird die Seite pro
// Veranstaltung eingeschaltet (beim Anlegen oder unter „Bearbeiten“).
//
// Diese Datei läuft im Browser UND auf dem Server. Sie enthält nur reine
// Funktionen (prüfen, zählen). Gespeichert wird über InventoryService
// (shared/inventory.js): addMicRows, updateMicRow …
//
// Aufbau:
//   event.mics = {
//     enabled: true,
//     rows: [ { id, mic: 'Headset 3', channel: '7', person: 'Anna', role: 'Julia',
//               scenes: 'Akt 1, Szene 2–4', note: 'Batterie in der Pause wechseln',
//               itemId: '…' | null, updatedAt, updatedBy }, … ],
//   }
//   Fehlt bei Veranstaltungen, die die Seite nie eingeschaltet hatten.
//
// Ein Mikrofon darf in mehreren Zeilen stehen: Dann teilen sich mehrere
// Personen ein Mikrofon (Wechsel zwischen den Szenen). Ausschalten blendet
// die Seite nur aus – die Einträge bleiben erhalten.
//
// Einzelne Felder werden ohne Versionsprüfung gespeichert (nur das geänderte
// Feld), damit mehrere Leute gleichzeitig eintragen können – wie bei der
// Kanalbelegung.

export const MAX_MIC_ROWS = 120;
export const MIC_FIELDS = Object.freeze({
  mic: { label: 'Mikrofon', max: 120 },
  channel: { label: 'Kanal', max: 12 },
  person: { label: 'Person', max: 60 },
  role: { label: 'Rolle', max: 60 },
  scenes: { label: 'Szenen', max: 120 },
  note: { label: 'Notiz', max: 300 },
});
export const MIC_PREFIXES = ['Headset', 'Handsender', 'Ansteck', 'Mikro'];

class MicValidationError extends Error {
  constructor(message) { super(message); this.name = 'ValidationError'; this.status = 400; }
}

const str = (value, field, max) => {
  const v = (value ?? '').toString().trim();
  if (v.length > max) throw new MicValidationError(`„${field}“ ist zu lang (max. ${max} Zeichen).`);
  return v;
};

const norm = (t = '') => t.toString().trim().toLowerCase();
const same = (a, b) => Boolean(norm(a)) && norm(a) === norm(b);

/** Ist die Mikrofon-Seite bei dieser Veranstaltung eingeschaltet? */
export const micsEnabled = (event) => Boolean(event?.mics?.enabled);

/** Alle Zeilen (auch wenn ausgeschaltet). */
export const micRows = (event) => event?.mics?.rows ?? [];

/**
 * Prüft die geänderten Felder einer Zeile. Nur was in `input` steht, kommt
 * zurück (fehlende Felder bleiben unverändert). itemId: Verknüpfung mit dem Inventar.
 */
export function micFields(input = {}) {
  const out = {};
  for (const [key, { label, max }] of Object.entries(MIC_FIELDS)) {
    if (input[key] !== undefined) out[key] = str(input[key], label, max);
  }
  if (input.itemId !== undefined) out.itemId = input.itemId ? String(input.itemId) : null;
  return out;
}

/** Eine neue, leere Zeile mit den Feldern aus `input`. */
export function newMicRow(id, input = {}, meta = {}) {
  return { id, mic: '', channel: '', person: '', role: '', scenes: '', note: '', itemId: null, ...micFields(input), ...meta };
}

/** Steht in der Zeile schon etwas? */
export const micRowUsed = (r) => Boolean(Object.keys(MIC_FIELDS).some((k) => r?.[k]) || r?.itemId);

/** Hat die Zeile eine Person (bzw. Rolle), ist das Mikrofon vergeben. */
export const micAssigned = (r) => Boolean(r?.person || r?.role);

/**
 * Stand auf einen Blick:
 *   mics     – Anzahl verschiedener Mikrofone
 *   assigned – davon vergeben (mindestens eine Zeile mit Person/Rolle)
 *   free     – noch frei
 *   shared   – Mikrofone, die sich mehrere teilen (Name → Anzahl Zeilen)
 *   people   – Anzahl Zeilen mit Person/Rolle
 */
export function micSummary(event) {
  const rows = micRows(event);
  const byMic = new Map();
  for (const r of rows) {
    const key = norm(r.mic) || `#${r.id}`;
    const entry = byMic.get(key) ?? { name: r.mic, rows: [] };
    entry.rows.push(r);
    byMic.set(key, entry);
  }
  const groups = [...byMic.values()];
  const assigned = groups.filter((g) => g.rows.some(micAssigned)).length;
  const shared = new Map(groups.filter((g) => g.name && g.rows.filter(micAssigned).length > 1).map((g) => [norm(g.name), g.rows.length]));
  return { rows: rows.length, mics: groups.length, assigned, free: groups.length - assigned, shared, people: rows.filter(micAssigned).length };
}

/** Teilen sich mehrere Personen dieses Mikrofon? */
export const isSharedMic = (event, mic) => micSummary(event).shared.has(norm(mic));

/** Personen/Rollen, die mehr als ein Mikrofon haben (z. B. Ersatz) – nur zur Info. */
export function doubleBooked(event) {
  const count = new Map();
  for (const r of micRows(event)) {
    const who = norm(r.person);
    if (!who || !r.mic) continue;
    count.set(who, (count.get(who) ?? 0) + 1);
  }
  return micRows(event).filter((r) => (count.get(norm(r.person)) ?? 0) > 1).map((r) => r.person)
    .filter((p, i, list) => list.findIndex((x) => same(x, p)) === i);
}

/** Rollen aus dem Textbuch (`roles`), die noch kein Mikrofon haben. */
export function rolesWithoutMic(event, roles = []) {
  const rows = micRows(event);
  return roles.filter((role) => !rows.some((r) => r.mic && (same(r.role, role) || same(r.person, role))));
}

/**
 * Team für die Mikrofone. Die Mikrofon-Belegung steht in der Live-Ansicht nur
 * bei denen, die dieses Team ausgewählt (oder als Label) haben – dafür gibt es
 * bei größeren Stücken eine eigene Person. „Mikro“, „Mikrofone“ zählen auch.
 */
export const MIC_TEAM = 'Mikros';
export const isMicTeam = (team = '') => /^mikro/i.test(String(team).trim());
export const wantsMics = (teams = []) => teams.some(isMicTeam);

/**
 * Welche Mikrofone gehören zu einem Namen im Textbuch („JULIA:“)?
 * Passt die Rolle oder die Person. Für die Live-Ansicht.
 */
export function micsFor(event, speaker) {
  if (!micsEnabled(event) || !speaker) return [];
  return micRows(event).filter((r) => r.mic && (same(r.role, speaker) || same(r.person, speaker)));
}

/** Mikrofone in einem Baustein des Ablaufs: alle Sprechenden mit ihrem Mikrofon. */
export function micsInCue(event, cue) {
  if (!micsEnabled(event)) return [];
  const out = [];
  for (const l of cue?.lines ?? []) {
    if (l.kind !== 'dialog') continue;
    for (const r of micsFor(event, l.speaker)) if (!out.includes(r)) out.push(r);
  }
  return out;
}

/** Name des Mikrofons ohne angehängte Inventarnummer („Sennheiser EW-D (M-01)“ → „Sennheiser EW-D“). */
export const micName = (r) => (r.itemId ? (r.mic ?? '').replace(/\s*\([^()]*\)$/, '') : r.mic ?? '') || r.mic || '';

/** „Anna als Julia“, „Julia“, „Anna“ */
export const wearerLabel = (r) => (r.person && r.role ? `${r.person} als ${r.role}` : r.person || r.role || '');

/**
 * Namen für neue Mikrofone: „Headset 1“ … „Headset 8“. Fängt hinter der
 * höchsten schon vorhandenen Nummer mit demselben Namen an.
 */
export function numberedMics(rows, prefix = 'Headset', count = 1) {
  const p = (prefix ?? '').toString().trim() || 'Mikro';
  const re = new RegExp(`^${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*(\\d+)$`, 'i');
  const last = Math.max(0, ...rows.map((r) => Number(re.exec(r.mic ?? '')?.[1] ?? 0)));
  return Array.from({ length: Math.max(0, count) }, (_, i) => `${p} ${last + i + 1}`);
}

/** Nächster Name für „+ Mikrofon“: gleiche Art wie das letzte, nächste Nummer. */
export function nextMicName(rows) {
  const last = [...rows].reverse().find((r) => /\d+\s*$/.test(r.mic ?? ''));
  const prefix = last ? last.mic.replace(/\s*\d+\s*$/, '') : 'Headset';
  return numberedMics(rows, prefix, 1)[0];
}
