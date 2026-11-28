// Live-Script (Ablauf / Cue-Liste) einer Veranstaltung.
//
// Diese Datei läuft im Browser UND auf dem Server. Sie enthält nur reine
// Funktionen (prüfen, filtern, „wo sind wir gerade?“). Gespeichert wird über
// InventoryService (shared/inventory.js): addCue, updateCue, liveControl …
//
// Aufbau einer Veranstaltung:
//   event.cues = [ Cue, Cue, … ]       Reihenfolge = Ablauf
//   event.live = { status, cueId, … }  wo die Regie gerade ist
//
// Ein Cue ist ein Baustein im Ablauf, z. B. „Begrüßung“ (Moderation):
//   { id, type, title, time: '19:05', duration: 5 (Minuten), notes (für alle),
//     blocks: [ { id, team: 'Licht', ref: 'LX 12', text: 'Bühne warm, Saal aus' }, … ],
//     version, createdAt, updatedAt, updatedBy }
//
// Die Blöcke gehören zu einem Team-Label (Licht, Ton, Stage …). In der
// Live-Ansicht sieht jede Person die Blöcke ihrer Teams – passend zu den
// Team-Labels, die bei den Benutzern eingetragen sind.

export const CUE_TYPES = [
  { id: 'programm', label: 'Programmpunkt', icon: '🎬' },
  { id: 'moderation', label: 'Moderation', icon: '🎤' },
  { id: 'musik', label: 'Musik / Auftritt', icon: '🎵' },
  { id: 'rede', label: 'Rede', icon: '🗣️' },
  { id: 'video', label: 'Video / Präsentation', icon: '📽️' },
  { id: 'umbau', label: 'Umbau', icon: '🔧' },
  { id: 'pause', label: 'Pause', icon: '☕' },
  { id: 'einlass', label: 'Einlass', icon: '🚪' },
  { id: 'ende', label: 'Ende', icon: '🏁' },
];
export const CUE_TYPE = Object.fromEntries(CUE_TYPES.map((t) => [t.id, t]));

export const MAX_CUES = 300;
export const MAX_BLOCKS_PER_CUE = 20;

export const LIVE_STATUSES = ['off', 'running', 'ended'];
export const LIVE_STATUS_LABEL = { off: 'Noch nicht gestartet', running: 'Live', ended: 'Beendet' };
export const LIVE_ACTIONS = ['start', 'next', 'prev', 'goto', 'stop', 'reset'];

class ScriptValidationError extends Error {
  constructor(message) { super(message); this.name = 'ValidationError'; this.status = 400; }
}

const str = (value, field, { required = false, max = 500 } = {}) => {
  const v = (value ?? '').toString().trim();
  if (required && !v) throw new ScriptValidationError(`„${field}“ darf nicht leer sein.`);
  if (v.length > max) throw new ScriptValidationError(`„${field}“ ist zu lang (max. ${max} Zeichen).`);
  return v;
};

/** „7:5“ → „07:05“, leer bleibt leer. */
function clockTime(value) {
  const v = str(value, 'Uhrzeit', { max: 5 });
  if (!v) return '';
  const m = /^(\d{1,2}):(\d{2})$/.exec(v);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new ScriptValidationError('Die Uhrzeit muss im Format HH:MM sein (z. B. 19:30).');
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

function minutes(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 1440) throw new ScriptValidationError('Die Dauer muss eine ganze Zahl an Minuten sein (0–1440).');
  return n;
}

const validId = (id) => typeof id === 'string' && /^[\w-]{1,64}$/.test(id);

/** Prüft die Felder eines Cues. Blöcke ohne Text und Cue-Nummer fallen weg. */
export function sanitizeCue(input = {}, newId = () => globalThis.crypto.randomUUID()) {
  const type = input.type || 'programm';
  if (!CUE_TYPE[type]) throw new ScriptValidationError(`Unbekannte Art von Baustein: ${type}`);
  const rawBlocks = Array.isArray(input.blocks) ? input.blocks : [];
  const blocks = [];
  const seen = new Set();
  for (const b of rawBlocks) {
    const text = str(b?.text, 'Anweisung', { max: 1000 });
    const ref = str(b?.ref, 'Cue-Nr.', { max: 24 });
    if (!text && !ref) continue;
    const team = str(b?.team, 'Team', { required: true, max: 30 });
    let id = validId(b?.id) && !seen.has(b.id) ? b.id : newId();
    seen.add(id);
    blocks.push({ id, team, ref, text });
  }
  if (blocks.length > MAX_BLOCKS_PER_CUE) throw new ScriptValidationError(`Höchstens ${MAX_BLOCKS_PER_CUE} Anweisungen pro Baustein.`);
  return {
    type,
    title: str(input.title, 'Titel', { required: true, max: 120 }),
    time: clockTime(input.time),
    duration: minutes(input.duration),
    notes: str(input.notes, 'Hinweis für alle', { max: 2000 }),
    blocks,
  };
}

export function emptyLive() {
  return { status: 'off', cueId: null, startedAt: null, cueStartedAt: null, endedAt: null, by: null, seq: 0 };
}

const sameTeam = (a, b) => a.toLowerCase() === b.toLowerCase();

/** Gehört der Block zu einem der Teams? Leere Auswahl = alle Teams. */
export const blockMatches = (block, teams) => !teams?.length || teams.some((t) => sameTeam(t, block.team));

/** Die Blöcke eines Cues für die gewählten Teams (leer = alle). */
export const blocksFor = (cue, teams) => (cue?.blocks ?? []).filter((b) => blockMatches(b, teams));

/** Alle Teams, für die es im Ablauf Anweisungen gibt (Reihenfolge des ersten Auftretens). */
export function scriptTeams(event) {
  const out = [];
  for (const cue of event.cues ?? []) for (const b of cue.blocks) if (!out.some((t) => sameTeam(t, b.team))) out.push(b.team);
  return out;
}

/**
 * Wo steht die Veranstaltung gerade?
 * -> { status, index (-1 = noch keiner), current, next, previous, total }
 * Vor dem Start ist `next` der erste Cue, nach dem Ende ist alles vorbei.
 */
export function liveState(event) {
  const cues = event.cues ?? [];
  const live = event.live ?? emptyLive();
  let index = live.cueId ? cues.findIndex((c) => c.id === live.cueId) : -1;
  if (live.status === 'ended') index = cues.length;
  else if (live.status === 'off') index = -1;
  else if (index < 0) index = cues.length ? 0 : -1; // Cue wurde gelöscht
  return {
    status: live.status,
    live,
    index,
    current: cues[index] ?? null,
    next: cues[index + 1] ?? null,
    previous: index > 0 ? cues[index - 1] ?? null : null,
    total: cues.length,
  };
}

/**
 * Der nächste Cue NACH `fromIndex`, bei dem eins der Teams etwas zu tun hat.
 * -> { cue, index, distance } oder null. Ohne Teams immer null.
 */
export function nextCueFor(event, fromIndex, teams) {
  if (!teams?.length) return null;
  const cues = event.cues ?? [];
  for (let i = Math.max(-1, fromIndex) + 1; i < cues.length; i++) {
    if (blocksFor(cues[i], teams).length) return { cue: cues[i], index: i, distance: i - fromIndex };
  }
  return null;
}

/**
 * Kurzer Text für „hier steht die Regie gerade“: '' (nicht gestartet),
 * die id des aktuellen Cues oder '#ende'. Die Regie schickt ihn mit.
 */
export function liveMarker(event) {
  const st = liveState(event);
  if (st.status === 'ended') return '#ende';
  return st.status === 'running' ? st.current?.id ?? '' : '';
}

/**
 * Wendet einen Klick der Regie an und liefert den neuen Live-Zustand.
 * `from` ist der Cue, den die Regie beim Klicken gesehen hat: Hat inzwischen
 * jemand anderes weitergeschaltet, wird nicht doppelt weitergeschaltet.
 * Wirft bei Unsinn einen Fehler mit `status` (400) bzw. `stale: true`.
 */
export function applyLiveAction(event, { action, cueId, from } = {}, { ts, by }) {
  if (!LIVE_ACTIONS.includes(action)) throw new ScriptValidationError(`Unbekannte Aktion: ${action}`);
  const cues = event.cues ?? [];
  const live = { ...emptyLive(), ...(event.live ?? {}) };
  const indexOf = (id) => cues.findIndex((c) => c.id === id);
  const state = liveState(event);
  if (from !== undefined && from !== null && ['next', 'prev'].includes(action) && String(from) !== liveMarker(event)) {
    const err = new Error('Inzwischen hat jemand anderes schon weitergeschaltet.');
    err.status = 409; err.stale = true;
    throw err;
  }
  const go = (index) => {
    live.status = 'running';
    if (live.cueId !== cues[index].id || state.status !== 'running') live.cueStartedAt = ts;
    live.cueId = cues[index].id;
    live.endedAt = null;
    live.startedAt ??= ts;
  };
  const needCues = () => { if (!cues.length) throw new ScriptValidationError('Das Live-Script ist noch leer.'); };

  switch (action) {
    case 'start':
    case 'goto': {
      needCues();
      const i = cueId ? indexOf(cueId) : 0;
      if (i < 0) throw new ScriptValidationError('Diesen Baustein gibt es nicht (mehr).');
      if (action === 'start' && state.status !== 'running') live.startedAt = ts;
      go(i);
      break;
    }
    case 'next': {
      needCues();
      if (state.status === 'off') { live.startedAt = ts; go(0); break; }
      if (state.status === 'ended') break;
      if (state.index >= cues.length - 1) {
        live.status = 'ended'; live.cueId = null; live.endedAt = ts; live.cueStartedAt = ts;
      } else go(state.index + 1);
      break;
    }
    case 'prev': {
      needCues();
      if (state.status === 'off') break;
      go(Math.max(0, state.status === 'ended' ? cues.length - 1 : state.index - 1));
      break;
    }
    case 'stop':
      if (state.status === 'off') break;
      live.status = 'ended'; live.cueId = null; live.endedAt = ts; live.cueStartedAt = ts;
      break;
    case 'reset':
      Object.assign(live, emptyLive(), { seq: live.seq });
      break;
    default:
  }
  live.seq += 1;
  live.by = by;
  live.updatedAt = ts;
  return live;
}

/** Bekannte Teams bekommen feste Farben, alle anderen eine aus dem Namen. */
const TEAM_HUES = { licht: 38, ton: 205, stage: 150, video: 275, leitung: 0, regie: 330, moderation: 15, kamera: 255 };
export function teamHue(team = '') {
  const key = String(team).toLowerCase();
  if (TEAM_HUES[key] !== undefined) return TEAM_HUES[key];
  let h = 0;
  for (const c of key) h = (h * 31 + c.codePointAt(0)) % 360;
  return h;
}

const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const fromMin = (n) => `${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

/**
 * Geplante Uhrzeiten aller Cues. Fehlt bei einem Cue die Uhrzeit, wird sie
 * aus dem vorigen Cue (Uhrzeit + Dauer) geschätzt.
 * -> [{ time: '19:05' | '', estimated: true|false }, …]
 */
export function plannedTimes(cues = []) {
  let prev = null; // { start (Minuten), duration }
  return cues.map((c) => {
    if (c.time) { prev = { start: toMin(c.time), duration: c.duration }; return { time: c.time, estimated: false }; }
    if (prev && prev.duration !== null && prev.duration !== undefined) {
      const start = prev.start + prev.duration;
      prev = { start, duration: c.duration };
      return { time: fromMin(start), estimated: true };
    }
    prev = null;
    return { time: '', estimated: false };
  });
}

/** Summe der eingetragenen Dauern in Minuten (Cues ohne Dauer zählen nicht). */
export const totalMinutes = (cues = []) => cues.reduce((sum, c) => sum + (c.duration ?? 0), 0);
