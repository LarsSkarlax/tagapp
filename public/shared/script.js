// Live-Script (Ablauf / Cue-Liste / Textbuch) einer Veranstaltung.
//
// Diese Datei läuft im Browser UND auf dem Server. Sie enthält nur reine
// Funktionen (prüfen, filtern, „wo sind wir gerade?“). Gespeichert wird über
// InventoryService (shared/inventory.js): addCue, updateCue, liveControl …
//
// Aufbau einer Veranstaltung:
//   event.cues = [ Cue, Cue, … ]                Reihenfolge = Ablauf
//   event.live = { status, cueId, lineId, … }   wo die Regie gerade ist
//
// Ein Cue ist ein Baustein im Ablauf, z. B. „Begrüßung“ (Moderation) oder
// „Szene 3 – Der Balkon“:
//   { id, type, title, time: '19:05', duration: 5 (Minuten), notes (für alle),
//     blocks: [ { id, team: 'Licht', ref: 'LX 12', text: 'Bühne warm' }, … ],   zu Beginn
//     lines:  [ Zeile, … ],                                                     Textbuch
//     version, createdAt, updatedAt, updatedBy }
//
// Zeilen im Textbuch (z. B. für Theater):
//   { id, kind: 'dialog',    speaker: 'Julia', text: 'Romeo, Romeo …' }
//   { id, kind: 'direction', text: 'Sie tritt ans Fenster.' }             Regieanweisung
//   { id, kind: 'tech',      team: 'Licht', ref: 'LX 14', text: 'Mond' }  Technik genau an dieser Stelle
// Eingegeben wird das Textbuch als einfacher Text (parseScript/formatScript):
//   JULIA: Romeo, Romeo …          (Sie tritt ans Fenster.)          @Licht (LX 14): Mond
//
// Bausteine der Art „Akt / Abschnitt“ gliedern lange Abläufe (1. Akt, 2. Akt …).
// Sie werden beim Weiterschalten übersprungen und bekommen keine Nummer.
//
// Die Blöcke und Technik-Zeilen gehören zu einem Team-Label (Licht, Ton …).
// In der Live-Ansicht sieht jede Person die ihrer Teams – passend zu den
// Team-Labels der Benutzer. Schauspielerinnen und Schauspieler wählen ihre
// Rolle und sehen ihren Text hervorgehoben.

export const CUE_TYPES = [
  { id: 'abschnitt', label: 'Akt / Abschnitt', icon: '📂', section: true },
  { id: 'szene', label: 'Szene', icon: '🎭' },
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

export const MAX_CUES = 500;
export const MAX_BLOCKS_PER_CUE = 20;
export const MAX_LINES_PER_CUE = 1500;
export const LINE_KINDS = ['dialog', 'direction', 'tech'];

export const LIVE_STATUSES = ['off', 'running', 'ended'];
export const LIVE_STATUS_LABEL = { off: 'Noch nicht gestartet', running: 'Live', ended: 'Beendet' };
export const LIVE_ACTIONS = ['start', 'next', 'prev', 'goto', 'stop', 'reset', 'line', 'nextLine', 'prevLine', 'session'];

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

export const isSection = (cue) => Boolean(CUE_TYPE[cue?.type]?.section);

// ---------- Textbuch: Text <-> Zeilen ----------

// „JULIA: …“ – Name ohne Ziffer am Anfang/Ende (sonst wäre „um 19:30“ eine Rolle), höchstens 40 Zeichen.
const SPEAKER = /^([^\s:@([\d][^:]{0,39}?)\s*:\s?(.*)$/;
const TECH = /^@\s*([^:(]{1,30}?)\s*(?:\(([^)]{0,24})\))?\s*:\s*(.*)$/;

/**
 * Liest ein Textbuch aus einfachem Text:
 *   NAME: Text              -> Dialog (weitere Zeilen ohne „NAME:“ gehören dazu)
 *   (Text) oder [Text]      -> Regieanweisung
 *   @Team: Text             -> Technik-Anweisung an dieser Stelle
 *   @Team (LX 14): Text     -> … mit Cue-Nummer
 * Leere Zeilen trennen nur. -> [{ kind, speaker, team, ref, text }]
 */
export function parseScript(source = '') {
  const out = [];
  let last = null;
  for (const raw of String(source).replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) { last = null; continue; }
    let m;
    if ((m = TECH.exec(line))) {
      last = null;
      out.push({ kind: 'tech', speaker: '', team: m[1].trim(), ref: (m[2] ?? '').trim(), text: m[3].trim() });
    } else if (/^[([].*[)\]]$/.test(line)) {
      last = null;
      out.push({ kind: 'direction', speaker: '', team: '', ref: '', text: line.slice(1, -1).trim() });
    } else if ((m = SPEAKER.exec(line)) && m[1].split(/\s+/).length <= 4 && !/\d$/.test(m[1])) {
      last = { kind: 'dialog', speaker: m[1].trim(), team: '', ref: '', text: m[2].trim() };
      out.push(last);
    } else if (last) {
      last.text = last.text ? `${last.text}\n${line}` : line;
    } else {
      last = { kind: 'direction', speaker: '', team: '', ref: '', text: line };
      out.push(last);
    }
  }
  return out;
}

/** Gegenstück zu parseScript: Zeilen als Text zum Bearbeiten. */
export function formatScript(lines = []) {
  return lines.map((l) => {
    if (l.kind === 'tech') return `@${l.team}${l.ref ? ` (${l.ref})` : ''}: ${l.text}`;
    if (l.kind === 'direction') return `(${l.text.replace(/\s*\n\s*/g, ' ')})`;
    return `${l.speaker}: ${l.text}`;
  }).join('\n');
}

/**
 * Prüft die Zeilen. Bleibt eine Zeile gleich, behält sie ihre id – so bleibt
 * die Stelle der Regie erhalten, auch wenn jemand während der Show etwas ändert.
 */
function sanitizeLines(raw, oldLines, newId) {
  if (raw.length > MAX_LINES_PER_CUE) throw new ScriptValidationError(`Höchstens ${MAX_LINES_PER_CUE} Zeilen Text pro Baustein – bitte auf mehrere Szenen aufteilen.`);
  const key = (l) => `${l.kind}|${l.speaker ?? ''}|${l.team ?? ''}|${l.text}`;
  const pool = new Map();
  for (const l of oldLines ?? []) {
    if (!pool.has(key(l))) pool.set(key(l), []);
    pool.get(key(l)).push(l.id);
  }
  const seen = new Set();
  const out = [];
  for (const l of raw) {
    const kind = LINE_KINDS.includes(l?.kind) ? l.kind : 'dialog';
    const line = {
      kind,
      speaker: kind === 'dialog' ? str(l.speaker, 'Rolle', { required: true, max: 40 }) : '',
      team: kind === 'tech' ? str(l.team, 'Team', { required: true, max: 30 }) : '',
      ref: kind === 'tech' ? str(l.ref, 'Cue-Nr.', { max: 24 }) : '',
      text: str(l.text, 'Text', { max: 4000 }),
    };
    if (!line.text && !line.ref) continue;
    let id = validId(l.id) && !seen.has(l.id) ? l.id : null;
    if (!id) {
      const reuse = pool.get(key(line));
      while (reuse?.length && !id) { const c = reuse.shift(); if (!seen.has(c)) id = c; }
    }
    id ??= newId();
    seen.add(id);
    out.push({ id, ...line });
  }
  return out;
}

/**
 * Prüft die Felder eines Cues. Blöcke ohne Text und Cue-Nummer fallen weg.
 * Das Textbuch kommt als `scriptText` (einfacher Text) oder als `lines`.
 */
export function sanitizeCue(input = {}, newId = () => globalThis.crypto.randomUUID(), { oldLines = [] } = {}) {
  const type = input.type || 'programm';
  if (!CUE_TYPE[type]) throw new ScriptValidationError(`Unbekannte Art von Baustein: ${type}`);
  const section = CUE_TYPE[type].section;
  const rawBlocks = Array.isArray(input.blocks) && !section ? input.blocks : [];
  const blocks = [];
  const seen = new Set();
  for (const b of rawBlocks) {
    const text = str(b?.text, 'Anweisung', { max: 1000 });
    const ref = str(b?.ref, 'Cue-Nr.', { max: 24 });
    if (!text && !ref) continue;
    const team = str(b?.team, 'Team', { required: true, max: 30 });
    const id = validId(b?.id) && !seen.has(b.id) ? b.id : newId();
    seen.add(id);
    blocks.push({ id, team, ref, text });
  }
  if (blocks.length > MAX_BLOCKS_PER_CUE) throw new ScriptValidationError(`Höchstens ${MAX_BLOCKS_PER_CUE} Anweisungen pro Baustein.`);
  const rawLines = section ? []
    : typeof input.scriptText === 'string' ? parseScript(input.scriptText)
      : Array.isArray(input.lines) ? input.lines : [];
  return {
    type,
    title: str(input.title, 'Titel', { required: true, max: 120 }),
    time: section ? '' : clockTime(input.time),
    duration: section ? null : minutes(input.duration),
    notes: str(input.notes, 'Hinweis für alle', { max: 2000 }),
    blocks,
    lines: sanitizeLines(rawLines, oldLines, newId),
  };
}

export function emptyLive() {
  return { status: 'off', cueId: null, lineId: null, startedAt: null, cueStartedAt: null, endedAt: null, by: null, seq: 0, sessionId: null };
}

// ---------- Filtern nach Team und Rolle ----------

const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const inList = (list, v) => list.some((x) => same(x, v));

/** Gehört der Block zu einem der Teams? Leere Auswahl = alle Teams. */
export const blockMatches = (block, teams) => !teams?.length || inList(teams, block.team);

/** Die Blöcke eines Cues für die gewählten Teams (leer = alle). */
export const blocksFor = (cue, teams) => (cue?.blocks ?? []).filter((b) => blockMatches(b, teams));

/** Technik-Zeilen im Textbuch für die gewählten Teams (leer = alle). */
export const techLinesFor = (cue, teams) => (cue?.lines ?? []).filter((l) => l.kind === 'tech' && blockMatches(l, teams));

/** Hat eins der Teams in diesem Cue etwas zu tun (am Anfang oder im Text)? */
export const cueHasTeam = (cue, teams) => Boolean(teams?.length) && (blocksFor(cue, teams).length > 0 || techLinesFor(cue, teams).length > 0);

/** Spricht eine der Rollen in diesem Cue? */
export const cueHasRole = (cue, roles) => Boolean(roles?.length) && (cue?.lines ?? []).some((l) => l.kind === 'dialog' && inList(roles, l.speaker));

/** Alle Teams, für die es im Ablauf Anweisungen gibt (Reihenfolge des ersten Auftretens). */
export function scriptTeams(event) {
  const out = [];
  const add = (t) => { if (t && !inList(out, t)) out.push(t); };
  for (const cue of event.cues ?? []) {
    for (const b of cue.blocks ?? []) add(b.team);
    for (const l of cue.lines ?? []) if (l.kind === 'tech') add(l.team);
  }
  return out;
}

/** Alle Rollen im Textbuch, nach Anzahl ihrer Zeilen (die größten zuerst). */
export function scriptRoles(event) {
  const count = new Map();
  for (const cue of event.cues ?? []) {
    for (const l of cue.lines ?? []) {
      if (l.kind !== 'dialog') continue;
      const k = [...count.keys()].find((x) => same(x, l.speaker)) ?? l.speaker;
      count.set(k, (count.get(k) ?? 0) + 1);
    }
  }
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de')).map(([name]) => name);
}

// ---------- Nummern, Abschnitte, Zeiten ----------

/** Laufende Nummer je Cue (Akte/Abschnitte bekommen keine): Map id -> Nummer|null */
export function cueNumbers(cues = []) {
  const map = new Map();
  let n = 0;
  for (const c of cues) map.set(c.id, isSection(c) ? null : ++n);
  return map;
}

/** Der Akt/Abschnitt, in dem der Cue an `index` liegt (oder null). */
export function sectionAt(cues = [], index) {
  for (let i = Math.min(index, cues.length - 1); i >= 0; i--) if (isSection(cues[i])) return cues[i];
  return null;
}

/** Abschnitte mit ihren Cues: [{ section|null, start, cues: [{ cue, index }] }] */
export function groupBySection(cues = []) {
  const groups = [];
  let cur = null;
  cues.forEach((cue, index) => {
    if (isSection(cue)) { cur = { section: cue, start: index, cues: [] }; groups.push(cur); return; }
    if (!cur) { cur = { section: null, start: index, cues: [] }; groups.push(cur); }
    cur.cues.push({ cue, index });
  });
  return groups;
}

// ---------- Wo sind wir gerade? ----------

const playable = (cues, from, step) => {
  for (let i = from; i >= 0 && i < cues.length; i += step) if (!isSection(cues[i])) return i;
  return -1;
};

/**
 * Wo steht die Veranstaltung gerade?
 * -> { status, index (-1 = noch keiner), current, next, nextIndex, previous,
 *      total (ohne Abschnitte), number, section, line, lineIndex }
 * Vor dem Start ist `next` der erste Cue, nach dem Ende ist alles vorbei.
 */
export function liveState(event) {
  const cues = event.cues ?? [];
  const live = { ...emptyLive(), ...(event.live ?? {}) };
  let index = live.cueId ? cues.findIndex((c) => c.id === live.cueId) : -1;
  if (live.status === 'ended') index = cues.length;
  else if (live.status === 'off') index = -1;
  else if (index < 0 || isSection(cues[index])) index = playable(cues, Math.max(0, index), 1); // Cue gelöscht
  const current = index >= 0 ? cues[index] ?? null : null;
  const nextIndex = live.status === 'ended' ? -1 : playable(cues, index + 1, 1);
  const prevIndex = index > 0 ? playable(cues, Math.min(index, cues.length) - 1, -1) : -1;
  const lines = current?.lines ?? [];
  const lineIndex = current && live.lineId ? lines.findIndex((l) => l.id === live.lineId) : -1;
  const numbers = cueNumbers(cues);
  return {
    status: live.status,
    live,
    index,
    current,
    number: current ? numbers.get(current.id) : null,
    next: nextIndex >= 0 ? cues[nextIndex] : null,
    nextIndex,
    previous: prevIndex >= 0 ? cues[prevIndex] : null,
    total: cues.filter((c) => !isSection(c)).length,
    section: current ? sectionAt(cues, index) : null,
    line: lineIndex >= 0 ? lines[lineIndex] : null,
    lineIndex,
  };
}

/**
 * Der nächste Cue NACH `fromIndex`, bei dem eins der Teams etwas zu tun hat.
 * -> { cue, index, distance (in Bausteinen) } oder null. Ohne Teams immer null.
 */
export function nextCueFor(event, fromIndex, teams) {
  if (!teams?.length) return null;
  const cues = event.cues ?? [];
  let distance = 0;
  for (let i = Math.max(-1, fromIndex) + 1; i < cues.length; i++) {
    if (isSection(cues[i])) continue;
    distance += 1;
    if (cueHasTeam(cues[i], teams)) return { cue: cues[i], index: i, distance };
  }
  return null;
}

/**
 * Die nächste Textzeile einer der Rollen ab der aktuellen Stelle (ohne die
 * Zeile, an der die Regie gerade steht). -> { cue, index, line, lineIndex, sameCue } oder null
 */
export function nextLineFor(event, roles) {
  if (!roles?.length) return null;
  const st = liveState(event);
  if (st.status === 'ended') return null;
  const cues = event.cues ?? [];
  const startCue = st.status === 'off' ? 0 : Math.max(0, st.index);
  for (let i = startCue; i < cues.length; i++) {
    const lines = cues[i].lines ?? [];
    const from = i === st.index && st.status === 'running' ? st.lineIndex + 1 : 0;
    for (let j = from; j < lines.length; j++) {
      if (lines[j].kind === 'dialog' && inList(roles, lines[j].speaker)) {
        return { cue: cues[i], index: i, line: lines[j], lineIndex: j, sameCue: i === st.index && st.status === 'running' };
      }
    }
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

const stale = () => {
  const err = new Error('Inzwischen hat jemand anderes schon weitergeschaltet.');
  err.status = 409; err.stale = true;
  return err;
};

/**
 * Wendet einen Klick der Regie an und liefert den neuen Live-Zustand.
 *   start / goto (cueId)       zu einem Baustein (bei einem Akt: dessen erste Szene)
 *   next / prev                nächster / voriger Baustein (Akte werden übersprungen)
 *   line (cueId?, lineId)      an diese Stelle im Textbuch
 *   nextLine / prevLine        eine Zeile weiter / zurück
 *   stop / reset
 * `from` (Cue) bzw. `fromLine` (Zeile) ist der Stand, den die Regie beim
 * Klicken gesehen hat: Hat inzwischen jemand anderes geschaltet, wird nicht
 * doppelt geschaltet. Wirft bei Unsinn einen Fehler mit `status` (400) bzw. `stale: true`.
 */
export function applyLiveAction(event, { action, cueId, lineId, from, fromLine } = {}, { ts, by }) {
  if (!LIVE_ACTIONS.includes(action)) throw new ScriptValidationError(`Unbekannte Aktion: ${action}`);
  const cues = event.cues ?? [];
  const live = { ...emptyLive(), ...(event.live ?? {}) };
  const indexOf = (id) => cues.findIndex((c) => c.id === id);
  const state = liveState(event);
  if (from !== undefined && from !== null && ['next', 'prev', 'nextLine', 'prevLine'].includes(action) && String(from) !== liveMarker(event)) throw stale();
  if (fromLine !== undefined && fromLine !== null && ['nextLine', 'prevLine'].includes(action) && String(fromLine) !== (state.line?.id ?? '')) throw stale();

  const go = (index) => {
    if (live.cueId !== cues[index].id || state.status !== 'running') { live.cueStartedAt = ts; live.lineId = null; }
    live.status = 'running';
    live.cueId = cues[index].id;
    live.endedAt = null;
    live.startedAt ??= ts;
  };
  const end = () => { live.status = 'ended'; live.cueId = null; live.lineId = null; live.endedAt = ts; live.cueStartedAt = ts; };
  const first = playable(cues, 0, 1);
  const needCues = () => { if (first < 0) throw new ScriptValidationError('Das Live-Script hat noch keine Bausteine zum Abspielen.'); };
  const lines = state.current?.lines ?? [];

  switch (action) {
    case 'start':
    case 'goto': {
      needCues();
      let i = cueId ? indexOf(cueId) : first;
      if (i < 0) throw new ScriptValidationError('Diesen Baustein gibt es nicht (mehr).');
      if (isSection(cues[i])) i = playable(cues, i, 1);
      if (i < 0) throw new ScriptValidationError('In diesem Abschnitt gibt es keine Bausteine.');
      if (action === 'start' && state.status !== 'running') live.startedAt = ts;
      go(i);
      break;
    }
    case 'next': {
      needCues();
      if (state.status === 'off') { live.startedAt = ts; go(first); break; }
      if (state.status === 'ended') break;
      if (state.nextIndex < 0) end(); else go(state.nextIndex);
      break;
    }
    case 'prev': {
      needCues();
      if (state.status === 'off') break;
      const i = state.status === 'ended' ? playable(cues, cues.length - 1, -1) : playable(cues, state.index - 1, -1);
      go(i >= 0 ? i : state.index);
      break;
    }
    case 'line': {
      needCues();
      let i = cueId ? indexOf(cueId) : state.index;
      if (i < 0 || i >= cues.length || isSection(cues[i])) throw new ScriptValidationError('Diesen Baustein gibt es nicht (mehr).');
      if (lineId && !(cues[i].lines ?? []).some((l) => l.id === lineId)) throw new ScriptValidationError('Diese Zeile gibt es nicht (mehr).');
      go(i);
      live.lineId = lineId || null;
      break;
    }
    case 'nextLine': {
      if (state.status !== 'running' || !lines.length) break;
      live.lineId = lines[Math.min(lines.length - 1, state.lineIndex + 1)].id;
      break;
    }
    case 'prevLine': {
      if (state.status !== 'running' || !lines.length) break;
      live.lineId = state.lineIndex > 0 ? lines[state.lineIndex - 1].id : null;
      break;
    }
    case 'stop':
      if (state.status === 'off') break;
      end();
      break;
    case 'reset':
      Object.assign(live, emptyLive(), { seq: live.seq });
      break;
    case 'session':
      // Nur die Show wählen (mehrtägige Veranstaltungen), siehe liveControl.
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
 * aus dem vorigen Cue (Uhrzeit + Dauer) geschätzt. Abschnitte zählen nicht mit.
 * -> [{ time: '19:05' | '', estimated: true|false }, …]
 */
export function plannedTimes(cues = []) {
  let prev = null; // { start (Minuten), duration }
  return cues.map((c) => {
    if (isSection(c)) return { time: '', estimated: false };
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

/** Text für die Suche im Ablauf (klein geschrieben). */
export function cueSearchText(cue) {
  return [cue.title, cue.notes, ...(cue.blocks ?? []).flatMap((b) => [b.team, b.ref, b.text]),
    ...(cue.lines ?? []).flatMap((l) => [l.speaker, l.team, l.ref, l.text])].join(' ').toLowerCase();
}
