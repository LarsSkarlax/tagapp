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
//     durationSec: 222 (nur bei sekundengenauer Dauer, z. B. Song 3:42; duration ist dann 4),
//     color: '#e11d48' (optional, Farbe im Fortschrittsbalken der Live-Ansicht; bei Akten erben
//            die Bausteine darin die Farbe, wenn sie selbst keine haben – siehe cueColors),
//     groups: ['Tanz 5b', 'Chor'] (optional: wer in diesem Baustein auftritt – Tanzgruppen,
//            Chor, Band … Keine Rollen im Textbuch, nur für den Countdown „Wann sind wir dran?“
//            in der Live-Ansicht, siehe nextGroupCue),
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
// Team-Labels der Benutzer. Das Textbuch dient der Crew zur Orientierung
// (Schauspieler benutzen die App nicht).
//
// Austausch mit anderen Programmen / KI: shared/ablauf.js (gleiche Felder).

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
export const MAX_GROUPS_PER_CUE = 12;

export const LIVE_STATUSES = ['off', 'running', 'ended'];
export const LIVE_STATUS_LABEL = { off: 'Noch nicht gestartet', running: 'Live', ended: 'Beendet' };
export const LIVE_ACTIONS = ['start', 'next', 'prev', 'goto', 'stop', 'reset', 'line', 'nextLine', 'prevLine', 'session', 'timer'];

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

// ---------- Dauer ----------
// Gespeichert wird die Dauer in ganzen Minuten (`duration`, für die Planung
// und ältere App-Versionen). Ist sie sekundengenau – z. B. ein Song mit
// 3:42 –, steht zusätzlich `durationSec` (222) am Baustein. Live zählt die
// App dann die Restzeit herunter.

export const MAX_DURATION_SEC = 1440 * 60;

const MIN_UNIT = '(?:min\\.?|minuten|m|′|\')';
const SEC_UNIT = '(?:s|sek\\.?|sekunden|″|")';
const DURATION_FORMS = [
  // „5“, „5 Min.“, „1,5“ (Minuten mit Komma)
  [new RegExp(`^(\\d{1,4})(?:[.,](\\d))?\\s*${MIN_UNIT}?$`), (m) => Number(m[1]) * 60 + (m[2] ? Number(m[2]) * 6 : 0)],
  // „3:42“, „3.42“, „3,42“, „3'42“ = Minuten:Sekunden
  [new RegExp(`^(\\d{1,4})\\s*[:.,′']\\s*([0-5]\\d)\\s*(?:${MIN_UNIT}|${SEC_UNIT})?$`), (m) => Number(m[1]) * 60 + Number(m[2])],
  // „1:05:30“ = Stunden:Minuten:Sekunden
  [/^(\d{1,2}):([0-5]\d):([0-5]\d)$/, (m) => Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])],
  // „1:30 h“, „1:30 Std.“
  [/^(\d{1,2})\s*[:.]\s*([0-5]\d)\s*(?:h|std\.?|stunden?)$/, (m) => Number(m[1]) * 3600 + Number(m[2]) * 60],
  // „2 h“, „1 Std. 30“, „1h30m“
  [new RegExp(`^(\\d{1,2})\\s*(?:h|std\\.?|stunden?)\\s*(?:(\\d{1,2})\\s*${MIN_UNIT}?)?$`), (m) => Number(m[1]) * 3600 + Number(m[2] ?? 0) * 60],
  // „45 s“, „90 Sek.“
  [new RegExp(`^(\\d{1,5})\\s*${SEC_UNIT}$`), (m) => Number(m[1])],
  // „3 Min. 42 s“, „3m42s“
  [new RegExp(`^(\\d{1,4})\\s*${MIN_UNIT}\\s*(\\d{1,2})\\s*${SEC_UNIT}?$`), (m) => (Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : NaN)],
];

/**
 * Dauer aus einer Eingabe in Sekunden:
 *   5 / „5“ / „5 Min.“ -> 300   „3:42“ / „3.42“ -> 222   „1,5“ -> 90   „1:05:00“ -> 3900   „90 s“ -> 90
 * Zahlen gelten als Minuten. Leer -> null, nicht verstanden -> undefined.
 */
export function parseDuration(value) {
  if (value === undefined || value === null) return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 && value <= 1440 ? Math.round(value * 60) : undefined;
  }
  const s = String(value).trim().toLowerCase().replace(/\s+/g, ' ');
  if (!s) return null;
  for (const [re, toSec] of DURATION_FORMS) {
    const m = re.exec(s);
    if (!m) continue;
    const sec = toSec(m);
    return Number.isFinite(sec) && sec <= MAX_DURATION_SEC ? sec : undefined;
  }
  return undefined;
}

const DURATION_HELP = 'Die Dauer bitte in Minuten (z. B. 5) oder Minuten:Sekunden (z. B. 3:42) angeben – höchstens 24 Stunden.';

/** Sekunden aus den Feldern einer Eingabe: `durationSec` (Sekunden) geht vor `duration` (Minuten oder Text). */
function durationInput(input) {
  const raw = input.durationSec;
  if (raw !== undefined && raw !== null && raw !== '') {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0 || n > MAX_DURATION_SEC) throw new ScriptValidationError(DURATION_HELP);
    return n;
  }
  const sec = parseDuration(input.duration);
  if (sec === undefined) throw new ScriptValidationError(DURATION_HELP);
  return sec;
}

/** Dauer eines Bausteins in Sekunden (oder null, wenn keine eingetragen ist). */
export function cueSeconds(cue) {
  if (!cue) return null;
  if (Number.isInteger(cue.durationSec)) return cue.durationSec;
  return cue.duration === null || cue.duration === undefined ? null : cue.duration * 60;
}

/** Ist die Dauer sekundengenau angegeben (z. B. ein Song mit 3:42)? */
export const hasExactDuration = (cue) => Number.isInteger(cue?.durationSec);

const pad2 = (n) => String(n).padStart(2, '0');

/** Zum Bearbeiten: ganze Minuten als „5“, sonst „3:42“. */
export function formatDurationInput(sec) {
  if (sec === null || sec === undefined) return '';
  return sec % 60 ? `${Math.floor(sec / 60)}:${pad2(sec % 60)}` : String(sec / 60);
}

/** Zum Lesen: „5 Min.“, „3:42 Min.“, „45 Sek.“ (kurz: „5′“, „3:42“, „0:45“). */
export function durationText(sec, { short = false } = {}) {
  if (sec === null || sec === undefined) return '';
  if (sec % 60) {
    if (!short && sec < 60) return `${sec} Sek.`;
    return `${Math.floor(sec / 60)}:${pad2(sec % 60)}${short ? '' : ' Min.'}`;
  }
  return short ? `${sec / 60}′` : `${sec / 60} Min.`;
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
  const seconds = section ? null : durationInput(input);
  return {
    type,
    title: str(input.title, 'Titel', { required: true, max: 120 }),
    time: section ? '' : clockTime(input.time),
    duration: seconds === null ? null : Math.ceil(seconds / 60),
    durationSec: seconds !== null && seconds % 60 ? seconds : null,
    notes: str(input.notes, 'Hinweis für alle', { max: 2000 }),
    color: cueColorValue(input.color),
    groups: section ? [] : sanitizeGroups(input.groups),
    blocks,
    lines: sanitizeLines(rawLines, oldLines, newId),
  };
}

// ---------- Auftritts-Gruppen ----------

/**
 * „Tanz 5b, Chor“ oder ['Tanz 5b', 'Chor'] -> ['Tanz 5b', 'Chor'].
 * Doppelte (auch in anderer Schreibweise) fallen weg.
 */
export function sanitizeGroups(value) {
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,;\n]/) : [];
  const out = [];
  for (const g of raw) {
    const name = str(typeof g === 'string' ? g.replace(/\s+/g, ' ') : '', 'Gruppe', { max: 40 });
    if (name && !out.some((x) => same(x, name))) out.push(name);
  }
  if (out.length > MAX_GROUPS_PER_CUE) throw new ScriptValidationError(`Höchstens ${MAX_GROUPS_PER_CUE} Gruppen pro Baustein.`);
  return out;
}

/** Die Gruppen eines Bausteins (ältere Bausteine haben das Feld noch nicht). */
export const cueGroups = (cue) => (Array.isArray(cue?.groups) ? cue.groups : []);

/** Tritt die Gruppe in diesem Baustein auf? */
export const cueHasGroup = (cue, group) => Boolean(group) && cueGroups(cue).some((g) => same(g, group));

/** Alle Gruppen im Ablauf (Reihenfolge des ersten Auftritts). */
export function scriptGroups(event) {
  const out = [];
  for (const cue of event.cues ?? []) for (const g of cueGroups(cue)) if (!out.some((x) => same(x, g))) out.push(g);
  return out;
}

/**
 * Wann ist die Gruppe dran? Ab dem laufenden Baustein (vor dem Start ab dem
 * ersten) der nächste Auftritt:
 * -> { cue, index, distance (so viele Bausteine kommen noch davor, der laufende mitgezählt),
 *      now (läuft gerade), later (so viele Auftritte danach noch) }
 * oder null (kein Auftritt mehr bzw. Show vorbei).
 */
export function nextGroupCue(event, group) {
  if (!group) return null;
  const st = liveState(event);
  if (st.status === 'ended') return null;
  const cues = event.cues ?? [];
  const from = st.status === 'running' ? st.index : 0;
  let distance = 0;
  let hit = null;
  let later = 0;
  for (let i = Math.max(0, from); i < cues.length; i++) {
    if (isSection(cues[i])) continue;
    if (cueHasGroup(cues[i], group)) {
      if (hit) later += 1;
      else hit = { cue: cues[i], index: i, distance, now: st.status === 'running' && i === st.index };
    }
    if (!hit) distance += 1;
  }
  return hit ? { ...hit, later } : null;
}

// ---------- Farben ----------

/** Vorschläge im Baustein-Dialog (gut unterscheidbar, hell und dunkel lesbar). */
export const CUE_COLORS = [
  { value: '#e11d48', label: 'Rot' },
  { value: '#f97316', label: 'Orange' },
  { value: '#eab308', label: 'Gelb' },
  { value: '#22c55e', label: 'Grün' },
  { value: '#14b8a6', label: 'Türkis' },
  { value: '#3b82f6', label: 'Blau' },
  { value: '#8b5cf6', label: 'Lila' },
  { value: '#ec4899', label: 'Pink' },
];

/** „#ABC“, „#aabbcc“, „aabbcc“ -> „#aabbcc“; leer -> ''; Unsinn -> Fehler. */
export function cueColorValue(value) {
  if (value === undefined || value === null) return '';
  const v = String(value).trim().toLowerCase();
  if (!v) return '';
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/.exec(v);
  if (!m) throw new ScriptValidationError(`Farbe „${String(value).slice(0, 20)}“ nicht verstanden – bitte z. B. #e11d48.`);
  const hex = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  return `#${hex}`;
}

/** Farbe je Baustein-id: eigene Farbe, sonst die des Akts darüber, sonst keine. */
export function cueColors(cues = []) {
  const out = new Map();
  let sectionColor = '';
  for (const cue of cues) {
    if (isSection(cue)) { sectionColor = cue.color || ''; if (cue.color) out.set(cue.id, cue.color); continue; }
    const color = cue.color || sectionColor;
    if (color) out.set(cue.id, color);
  }
  return out;
}

export function emptyLive() {
  return { status: 'off', cueId: null, lineId: null, startedAt: null, cueStartedAt: null, endedAt: null, by: null, seq: 0, sessionId: null, ready: [] };
}

// ---------- „Bereit“ vor dem Start ----------
// live.ready = [{ team, at, by }]: Welche Teams sind startklar? Beim
// Zurücksetzen (nächste Show) fängt es wieder von vorn an.

/** So lange gilt eine Meldung. Die von der Probe gestern zählt heute nicht mehr. */
export const READY_MS = 12 * 3600 * 1000;

/** Teams, auf die die Regie wartet: alle mit Anweisungen im Ablauf (`extra`: z. B. Mikros). */
export function readyState(event, { extra = [], nowMs = Date.now() } = {}) {
  const teams = [...scriptTeams(event)];
  for (const t of extra) if (!inList(teams, t)) teams.push(t);
  const reports = (event.live?.ready ?? []).filter((r) => nowMs - Date.parse(r.at) < READY_MS);
  for (const r of reports) if (!inList(teams, r.team)) teams.push(r.team);
  const list = teams.map((team) => ({ team, report: reports.find((r) => same(r.team, team)) ?? null }));
  return { list, missing: list.filter((x) => !x.report).map((x) => x.team) };
}

// ---------- Filtern nach Team ----------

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

/** Text oder Regieanweisung (keine Technik-Zeile): durch diese Zeilen geht die Regie. */
export const isStageLine = (l) => l?.kind === 'dialog' || l?.kind === 'direction';

/**
 * Für „Zeile 5 von 30“: nur Text und Regieanweisungen gezählt.
 * -> { number (0 = noch vor der ersten), total, hasNext, hasPrev }
 */
export function stageLinePosition(lines = [], lineIndex = -1) {
  let number = 0;
  let total = 0;
  let hasNext = false;
  lines.forEach((l, i) => {
    if (!isStageLine(l)) return;
    total += 1;
    if (i <= lineIndex) number += 1;
    else hasNext = true;
  });
  return { number, total, hasNext, hasPrev: lineIndex >= 0 };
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
 *   timer                      Zeit im laufenden Baustein ab jetzt neu zählen
 *                              (z. B. wenn die Musik erst später gestartet wurde)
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
    // Die Regie geht nur durch Text und Regieanweisungen – die Technik-Zeilen
    // dazwischen überspringt sie (die sind Sache der Teams).
    case 'nextLine': {
      if (state.status !== 'running') break;
      const i = lines.findIndex((l, n) => n > state.lineIndex && isStageLine(l));
      if (i >= 0) live.lineId = lines[i].id;
      break;
    }
    case 'prevLine': {
      if (state.status !== 'running' || !lines.length) break;
      let i = state.lineIndex - 1;
      while (i >= 0 && !isStageLine(lines[i])) i -= 1;
      live.lineId = i >= 0 ? lines[i].id : null;
      break;
    }
    case 'stop':
      if (state.status === 'off') break;
      end();
      break;
    case 'reset':
      Object.assign(live, emptyLive(), { seq: live.seq });
      break;
    case 'timer':
      if (state.status === 'running') live.cueStartedAt = ts;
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
const fromSec = (n) => { const m = Math.round(n / 60); return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

/**
 * Geplante Uhrzeiten aller Cues. Fehlt bei einem Cue die Uhrzeit, wird sie
 * aus dem vorigen Cue (Uhrzeit + Dauer, sekundengenau) geschätzt. Abschnitte zählen nicht mit.
 * -> [{ time: '19:05' | '', estimated: true|false }, …]
 */
export function plannedTimes(cues = []) {
  let prev = null; // { start (Sekunden), seconds }
  return cues.map((c) => {
    if (isSection(c)) return { time: '', estimated: false };
    if (c.time) { prev = { start: toMin(c.time) * 60, seconds: cueSeconds(c) }; return { time: c.time, estimated: false }; }
    if (prev && prev.seconds !== null) {
      const start = prev.start + prev.seconds;
      prev = { start, seconds: cueSeconds(c) };
      return { time: fromSec(start), estimated: true };
    }
    prev = null;
    return { time: '', estimated: false };
  });
}

/** Summe der eingetragenen Dauern in Sekunden (Cues ohne Dauer zählen nicht). */
export const totalSeconds = (cues = []) => cues.reduce((sum, c) => sum + (cueSeconds(c) ?? 0), 0);

/** Summe der eingetragenen Dauern in Minuten (gerundet). */
export const totalMinutes = (cues = []) => Math.round(totalSeconds(cues) / 60);

// ---------- Restzeit (live) ----------

/**
 * Wann endet der laufende Baustein? -> Zeitpunkt in ms, oder null, wenn nichts
 * läuft oder er keine Dauer hat. Gezählt wird ab `live.cueStartedAt`
 * (GO der Regie bzw. „Zeit neu starten“).
 */
export function cueEndsAt(event) {
  const st = liveState(event);
  if (st.status !== 'running' || !st.current || !st.live.cueStartedAt) return null;
  const sec = cueSeconds(st.current);
  const start = Date.parse(st.live.cueStartedAt);
  return sec === null || Number.isNaN(start) ? null : start + sec * 1000;
}

/**
 * Wann beginnt voraussichtlich der Baustein an `index`? Nur ausrechenbar, wenn
 * der laufende Baustein und alle dazwischen eine Dauer haben. -> ms oder null
 */
export function startsAt(event, index) {
  const st = liveState(event);
  const cues = event.cues ?? [];
  let at = cueEndsAt(event);
  if (at === null || index <= st.index || index >= cues.length) return null;
  for (let i = st.index + 1; i < index; i++) {
    if (isSection(cues[i])) continue;
    const sec = cueSeconds(cues[i]);
    if (sec === null) return null;
    at += sec * 1000;
  }
  return at;
}

/** Text für die Suche im Ablauf (klein geschrieben). */
export function cueSearchText(cue) {
  return [cue.title, cue.notes, ...(cue.blocks ?? []).flatMap((b) => [b.team, b.ref, b.text]),
    ...(cue.lines ?? []).flatMap((l) => [l.speaker, l.team, l.ref, l.text])].join(' ').toLowerCase();
}
