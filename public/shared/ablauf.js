// Austauschformat für Abläufe („Technik AG Ablauf“, Version 1).
//
// Damit lässt sich ein Ablauf aus der App herausholen und wieder einlesen –
// z. B. einen Ablaufplan, den eine KI aus einem Theaterskript erstellt hat.
// Diese Datei läuft im Browser UND auf dem Server und enthält nur reine
// Funktionen. Gespeichert wird über InventoryService.importScript.
//
// Es gibt zwei Schreibweisen desselben Inhalts:
//
// 1. JSON (vollständig, für Dateien und KI) – Schema: /ablauf-schema.json
//    {
//      "format": "technik-ag-ablauf", "version": 1,
//      "title": "Romeo und Julia",                       (nur zur Info)
//      "cues": [
//        { "type": "abschnitt", "title": "1. Akt" },
//        { "type": "szene", "title": "Szene 1 – Marktplatz", "time": "19:05", "duration": 12,
//          "notes": "Hinweis für alle", "color": "#3b82f6",   (Farbe, optional)
//          "groups": ["Tanz 5b"],                             (wer auftritt, optional)
//          (sekundengenau, z. B. ein Song mit 3:42: zusätzlich "durationSec": 222)
//          "blocks": [ { "team": "Licht", "ref": "LX 1", "text": "Bühne warm" } ],   zu Beginn
//          "lines":  [ { "kind": "dialog", "speaker": "ROMEO", "text": "…" },
//                      { "kind": "direction", "text": "Er geht ab." },
//                      { "kind": "tech", "team": "Licht", "ref": "LX 2", "text": "Blackout" } ] }
//      ]
//    }
//    Die Felder sind genau die, mit denen die App intern arbeitet (event.cues,
//    siehe shared/script.js). Ein Export enthält zusätzlich die `id`s: Wird
//    er bearbeitet und wieder eingelesen („ersetzen“), bleiben die Bausteine
//    dieselben – auch die Stelle, an der die Regie gerade steht.
//
// 2. Ablauf-Text (zum Lesen, Abtippen oder Einfügen aus einem KI-Chat):
//      # 1. Akt                              -> Akt / Abschnitt
//      ## Szene 1 – Marktplatz               -> Baustein
//      Art: Szene                            (optional, sonst Programmpunkt)
//      Zeit: 19:05 · Dauer: 12               (je eine Zeile, beides optional; Dauer auch 3:42 = Min:Sek)
//      Hinweis: Nebel vorher an
//      Farbe: #3b82f6                        (optional, Farbe im Live-Fortschrittsbalken)
//      Gruppen: Tanz 5b, Chor                (optional, wer auftritt – Countdown in der Live-Ansicht)
//      @Licht (LX 1): Bühne warm             -> Anweisung zu Beginn
//      Textbuch:                             ab hier das Textbuch (wie im Baustein-Dialog)
//      ROMEO: …
//      (Er geht ab.)
//      @Licht (LX 2): Blackout

import {
  CUE_TYPES, CUE_TYPE, LINE_KINDS, MAX_CUES, MAX_DURATION_SEC, sanitizeCue, parseScript, formatScript, isSection,
  parseDuration, cueSeconds, durationText, cueColorValue, sanitizeGroups, cueGroups, MAX_GROUPS_PER_CUE,
} from './script.js';

export const ABLAUF_FORMAT = 'technik-ag-ablauf';
export const ABLAUF_VERSION = 1;
export const ABLAUF_SCHEMA_URL = '/ablauf-schema.json';

class AblaufError extends Error {
  constructor(message) { super(message); this.name = 'ValidationError'; this.status = 400; }
}

// ---------- Export ----------

/** Ein Baustein im Austauschformat (ohne Versionsdaten, leere Felder weggelassen). */
export function cueToExchange(cue, { withIds = true } = {}) {
  const out = {};
  if (withIds && cue.id) out.id = cue.id;
  out.type = cue.type;
  out.title = cue.title;
  if (!isSection(cue)) {
    if (cue.time) out.time = cue.time;
    if (cue.duration !== null && cue.duration !== undefined) out.duration = cue.duration;
    if (Number.isInteger(cue.durationSec)) out.durationSec = cue.durationSec;
  }
  if (cue.notes) out.notes = cue.notes;
  if (cue.color) out.color = cue.color;
  if (!isSection(cue) && cueGroups(cue).length) out.groups = [...cueGroups(cue)];
  if (cue.blocks?.length) out.blocks = cue.blocks.map((b) => ({ ...(withIds ? { id: b.id } : {}), team: b.team, ...(b.ref ? { ref: b.ref } : {}), text: b.text }));
  if (cue.lines?.length) {
    out.lines = cue.lines.map((l) => {
      const line = { ...(withIds ? { id: l.id } : {}), kind: l.kind };
      if (l.kind === 'dialog') line.speaker = l.speaker;
      if (l.kind === 'tech') { line.team = l.team; if (l.ref) line.ref = l.ref; }
      line.text = l.text;
      return line;
    });
  }
  return out;
}

/** Der ganze Ablauf einer Veranstaltung als Austausch-Dokument. */
export function exportAblauf(event, { ts = new Date().toISOString(), withIds = true } = {}) {
  return {
    format: ABLAUF_FORMAT,
    version: ABLAUF_VERSION,
    title: event.title ?? '',
    ...(event.date ? { date: event.date } : {}),
    exportedAt: ts,
    cues: (event.cues ?? []).map((c) => cueToExchange(c, { withIds })),
  };
}

// ---------- Ablauf-Text ----------

const oneLine = (s) => String(s ?? '').replace(/\s*\n\s*/g, ' ').trim();

/** Austausch-Dokument -> Ablauf-Text. Mehrzeilige Hinweise werden eingerückt fortgesetzt. */
export function ablaufToText(doc) {
  const out = [`Technik AG Ablauf ${ABLAUF_VERSION}`];
  if (doc.title) out.push(`Titel: ${oneLine(doc.title)}`);
  const notes = (text) => {
    const [first, ...rest] = String(text).split('\n');
    out.push(`Hinweis: ${first}`, ...rest.map((r) => `  ${r}`));
  };
  for (const cue of doc.cues ?? []) {
    out.push('');
    if (CUE_TYPE[cue.type]?.section) {
      out.push(`# ${oneLine(cue.title)}`);
      if (cue.color) out.push(`Farbe: ${cue.color}`);
      if (cue.notes) notes(cue.notes);
      continue;
    }
    out.push(`## ${oneLine(cue.title)}`);
    out.push(`Art: ${CUE_TYPE[cue.type]?.label ?? cue.type}`);
    if (cue.time) out.push(`Zeit: ${cue.time}`);
    const seconds = cueSeconds(cue);
    if (seconds !== null) out.push(`Dauer: ${durationText(seconds)}`);
    if (cue.color) out.push(`Farbe: ${cue.color}`);
    if (cueGroups(cue).length) out.push(`Gruppen: ${cueGroups(cue).map(oneLine).join(', ')}`);
    if (cue.notes) notes(cue.notes);
    for (const b of cue.blocks ?? []) out.push(`@${oneLine(b.team)}${b.ref ? ` (${oneLine(b.ref)})` : ''}: ${oneLine(b.text)}`);
    if (cue.lines?.length) out.push('Textbuch:', formatScript(cue.lines));
  }
  return `${out.join('\n')}\n`;
}

const FIELD = /^(art|typ|zeit|uhrzeit|beginn|dauer|farbe|gruppen?|auftritt|hinweis|notiz|notizen)\s*:\s*(.*)$/i;
const TECH = /^@\s*([^:(]{1,30}?)\s*(?:\(([^)]{0,24})\))?\s*:\s*(.*)$/;
const SPEAKERISH = /^[^\s:@([\d][^:]{0,39}?\s*:/;

/** Ablauf-Text -> Austausch-Dokument (Felder noch ungeprüft). */
export function parseAblaufText(source = '') {
  const doc = { format: ABLAUF_FORMAT, version: ABLAUF_VERSION, title: '', cues: [] };
  let cue = null;
  let script = null; // Zeilen des Textbuchs, solange wir darin sind
  let lastField = null;
  const finish = () => {
    if (cue && script) cue.scriptText = script.join('\n');
    cue = null; script = null; lastField = null;
  };
  for (const raw of String(source).replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      finish();
      const title = heading[2].replace(/\s+#+$/, '').trim();
      cue = heading[1].length === 1
        ? { type: 'abschnitt', title }
        : { type: /^szene\b/i.test(title) ? 'szene' : 'programm', title, blocks: [] };
      doc.cues.push(cue);
      continue;
    }
    if (!cue) {
      const t = /^titel\s*:\s*(.+)$/i.exec(line);
      if (t) doc.title = t[1].trim();
      continue; // Kopfzeile, Leerzeilen, Erklärtext vor dem ersten Baustein
    }
    if (script) { script.push(raw); continue; }
    if (!line) { lastField = null; continue; }
    if (/^textbuch\s*:?\s*$/i.test(line)) { script = []; continue; }
    // Eingerückte Zeile direkt nach „Hinweis:“ = Fortsetzung des Hinweises.
    if (lastField === 'notes' && /^\s/.test(raw)) { cue.notes += `\n${line}`; continue; }
    let m;
    if ((m = FIELD.exec(line))) {
      const key = m[1].toLowerCase();
      const value = m[2].trim();
      lastField = null;
      if (key === 'art' || key === 'typ') cue.type = value;
      else if (key === 'dauer') cue.duration = value;
      else if (key === 'farbe') cue.color = value;
      else if (key.startsWith('gruppe') || key === 'auftritt') cue.groups = value;
      else if (key.startsWith('hinweis') || key.startsWith('notiz')) { cue.notes = cue.notes ? `${cue.notes}\n${value}` : value; lastField = 'notes'; }
      else cue.time = value;
      // „Zeit: 19:05 · Dauer: 5“ in einer Zeile
      const extra = /·\s*dauer\s*:\s*(.+)$/i.exec(value);
      if (extra && key !== 'dauer') { cue.time = value.slice(0, value.indexOf('·')).trim(); cue.duration = extra[1].trim(); }
      continue;
    }
    lastField = null;
    if ((m = TECH.exec(line)) && cue.blocks) {
      cue.blocks.push({ team: m[1].trim(), ref: (m[2] ?? '').trim(), text: m[3].trim() });
      continue;
    }
    // Text ohne „Textbuch:“ davor: Rollen-Text oder Regieanweisung beginnt das Textbuch.
    if (cue.blocks && (SPEAKERISH.test(line) || /^[([].*[)\]]$/.test(line))) { script = [raw]; continue; }
    cue.notes = cue.notes ? `${cue.notes}\n${line}` : line;
  }
  finish();
  return doc;
}

// ---------- Einlesen (JSON oder Text, auch etwas unordentliche KI-Antworten) ----------

const TYPE_ALIASES = {
  akt: 'abschnitt', abschnitt: 'abschnitt', section: 'abschnitt', act: 'abschnitt', teil: 'abschnitt', block: 'abschnitt',
  szene: 'szene', scene: 'szene', auftritt: 'szene',
  programm: 'programm', programmpunkt: 'programm', item: 'programm', cue: 'programm',
  moderation: 'moderation', ansage: 'moderation', host: 'moderation',
  musik: 'musik', song: 'musik', lied: 'musik', music: 'musik', band: 'musik',
  rede: 'rede', speech: 'rede', ansprache: 'rede',
  video: 'video', präsentation: 'video', praesentation: 'video', presentation: 'video', film: 'video',
  umbau: 'umbau', changeover: 'umbau', pause: 'pause', break: 'pause', intermission: 'pause',
  einlass: 'einlass', doors: 'einlass', ende: 'ende', end: 'ende', schluss: 'ende',
};

/** „Szene“, „Akt / Abschnitt“, „scene“ … -> Art-id (oder null). */
export function cueTypeFrom(value) {
  const v = String(value ?? '').trim().toLowerCase();
  if (!v) return null;
  if (CUE_TYPE[v]) return v;
  const byLabel = CUE_TYPES.find((t) => t.label.toLowerCase() === v);
  if (byLabel) return byLabel.id;
  const first = v.split(/[\s/,–-]+/)[0];
  return TYPE_ALIASES[v] ?? TYPE_ALIASES[first] ?? null;
}

/** „19.05“, „19:05 Uhr“, „7:05“ -> „19:05“ / „07:05“; Unsinn -> null */
function normTime(value) {
  if (value === undefined || value === null || value === '') return '';
  const m = /^(\d{1,2})[:.](\d{2})(?:\s*uhr)?$/i.exec(String(value).trim());
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
}

/** 5, „5“, „5 Min.“, „1:30“ (Stunden) -> Minuten; Unsinn -> undefined */
/** Dauer -> Sekunden: Zahl = Minuten, Text auch „3:42“ (Min:Sek), „1:30 h“, „12 Min.“. null = leer, undefined = Unsinn */
function normDuration(value) {
  if (typeof value === 'number' && !Number.isInteger(value)) return undefined;
  return parseDuration(value);
}

/** `durationSec` aus JSON: ganze Sekunden, sonst undefined. */
function normSeconds(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= MAX_DURATION_SEC ? n : undefined;
}

/** Text von KI-Chats: ```json … ``` herausschälen. */
function unwrap(text) {
  const t = String(text).trim();
  const fence = /```(?:json|JSON)?\s*\n([\s\S]*?)\n?```/.exec(t);
  return fence ? fence[1].trim() : t;
}

/**
 * Liest einen Ablauf: Austausch-Dokument (Objekt), JSON-Text, eine reine
 * Liste von Bausteinen oder Ablauf-Text.
 * -> { title, cues: [Felder für sanitizeCue], warnings: [Text], source: 'json'|'text' }
 * Wirft einen Fehler (status 400), wenn gar nichts Brauchbares drin ist.
 */
export function readAblauf(input) {
  let doc = input;
  let source = 'json';
  if (typeof input === 'string') {
    const text = unwrap(input);
    if (/^[[{]/.test(text)) {
      try { doc = JSON.parse(text); } catch (err) {
        throw new AblaufError(`Die Datei sieht nach JSON aus, ist aber fehlerhaft: ${err.message}`);
      }
    } else {
      doc = parseAblaufText(text);
      source = 'text';
    }
  }
  if (Array.isArray(doc)) doc = { cues: doc };
  if (!doc || typeof doc !== 'object') throw new AblaufError('Das ist kein Ablauf.');
  if (doc.format && doc.format !== ABLAUF_FORMAT) throw new AblaufError(`Unbekanntes Format „${doc.format}“ – erwartet wird „${ABLAUF_FORMAT}“.`);
  if (doc.version !== undefined && Number(doc.version) > ABLAUF_VERSION) {
    throw new AblaufError(`Dieser Ablauf hat Format-Version ${doc.version}. Diese App kann bis Version ${ABLAUF_VERSION} lesen – bitte die App aktualisieren.`);
  }
  const rawCues = doc.cues ?? doc.ablauf ?? doc.items;
  if (!Array.isArray(rawCues) || !rawCues.length) throw new AblaufError('Im Ablauf stehen keine Bausteine („cues“).');
  if (rawCues.length > MAX_CUES) throw new AblaufError(`Höchstens ${MAX_CUES} Bausteine pro Ablauf (hier: ${rawCues.length}).`);

  const warnings = [];
  const where = (i, c) => `Baustein ${i + 1}${c?.title ? ` („${String(c.title).slice(0, 40)}“)` : ''}`;
  const cues = rawCues.map((c, i) => {
    if (!c || typeof c !== 'object') throw new AblaufError(`${where(i)} ist kein Objekt.`);
    let type = cueTypeFrom(c.type);
    if (!type) {
      if (c.type) warnings.push(`${where(i, c)}: unbekannte Art „${c.type}“ – als Programmpunkt übernommen.`);
      type = 'programm';
    }
    const time = normTime(c.time);
    if (time === null) warnings.push(`${where(i, c)}: Uhrzeit „${c.time}“ nicht verstanden – weggelassen.`);
    let seconds = normSeconds(c.durationSec);
    if (seconds === undefined) warnings.push(`${where(i, c)}: Dauer „${c.durationSec}“ Sekunden nicht verstanden – weggelassen.`);
    if (seconds === null || seconds === undefined) {
      seconds = normDuration(c.duration);
      if (seconds === undefined) warnings.push(`${where(i, c)}: Dauer „${c.duration}“ nicht verstanden – weggelassen.`);
    }
    let color = '';
    try { color = cueColorValue(c.color); } catch { warnings.push(`${where(i, c)}: Farbe „${c.color}“ nicht verstanden – weggelassen.`); }
    let groups = [];
    try { groups = sanitizeGroups(c.groups); } catch (err) { warnings.push(`${where(i, c)}: Gruppen – ${err.message} Weggelassen.`); }
    const blocks = Array.isArray(c.blocks) ? c.blocks.filter((b) => b && typeof b === 'object').map((b) => ({ id: b.id, team: b.team, ref: b.ref, text: b.text })) : [];
    let lines;
    if (typeof c.scriptText === 'string') lines = parseScript(c.scriptText);
    else if (typeof c.script === 'string') lines = parseScript(c.script);
    else if (Array.isArray(c.lines)) {
      lines = c.lines.filter((l) => l && typeof l === 'object').map((l) => {
        let kind = LINE_KINDS.includes(l.kind) ? l.kind : null;
        if (!kind) kind = l.team ? 'tech' : l.speaker ? 'dialog' : 'direction';
        if (kind === 'dialog' && !String(l.speaker ?? '').trim()) kind = 'direction';
        if (kind === 'tech' && !String(l.team ?? '').trim()) kind = 'direction';
        return { id: l.id, kind, speaker: l.speaker ?? '', team: l.team ?? '', ref: l.ref ?? '', text: l.text ?? '' };
      });
    } else lines = [];
    const fields = {
      id: typeof c.id === 'string' ? c.id : undefined,
      type,
      title: String(c.title ?? '').trim() || CUE_TYPE[type].label,
      time: time ?? '',
      // wie im Export: ganze Minuten, sekundengenau zusätzlich in Sekunden
      duration: seconds === null || seconds === undefined ? null : Math.ceil(seconds / 60),
      ...(seconds % 60 ? { durationSec: seconds } : {}),
      notes: c.notes ?? '',
      ...(color ? { color } : {}),
      ...(groups.length ? { groups } : {}),
      blocks,
      lines,
    };
    // Gleich hier prüfen, damit der Fehler sagt, welcher Baustein es ist.
    try { sanitizeCue(fields, () => 'x'); } catch (err) { throw new AblaufError(`${where(i, c)}: ${err.message}`); }
    return fields;
  });
  return { title: String(doc.title ?? ''), cues, warnings, source };
}

/** „12 Bausteine · 2 Akte · 340 Textzeilen · Teams: Licht, Ton“ */
export function ablaufSummary(cues = []) {
  const sections = cues.filter((c) => CUE_TYPE[c.type]?.section).length;
  const playable = cues.length - sections;
  const lines = cues.reduce((n, c) => n + (c.lines?.length ?? 0), 0);
  const teams = [];
  for (const c of cues) {
    for (const x of [...(c.blocks ?? []), ...(c.lines ?? []).filter((l) => l.kind === 'tech')]) {
      if (x.team && !teams.some((t) => t.toLowerCase() === String(x.team).toLowerCase())) teams.push(x.team);
    }
  }
  return [
    `${playable} ${playable === 1 ? 'Baustein' : 'Bausteine'}`,
    sections ? `${sections} ${sections === 1 ? 'Abschnitt' : 'Abschnitte'}` : '',
    lines ? `${lines} Textzeilen` : '',
    teams.length ? `Teams: ${teams.join(', ')}` : '',
  ].filter(Boolean).join(' · ');
}

// ---------- JSON-Schema (auch unter /ablauf-schema.json) ----------

const text = (max, description) => ({ type: 'string', maxLength: max, ...(description ? { description } : {}) });

export const ABLAUF_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'urn:technik-ag:ablauf:1',
  title: 'Technik AG Ablauf',
  description: 'Ablauf (Live-Script) einer Veranstaltung der Technik AG. Reihenfolge der cues = Reihenfolge im Ablauf.',
  type: 'object',
  required: ['format', 'version', 'cues'],
  properties: {
    format: { const: ABLAUF_FORMAT },
    version: { const: ABLAUF_VERSION },
    title: text(200, 'Name der Veranstaltung oder des Stücks (nur zur Info).'),
    date: { type: 'string', format: 'date' },
    exportedAt: { type: 'string', format: 'date-time' },
    cues: { type: 'array', maxItems: MAX_CUES, items: { $ref: '#/$defs/cue' } },
  },
  $defs: {
    cue: {
      type: 'object',
      required: ['type', 'title'],
      properties: {
        id: { type: 'string', pattern: '^[\\w-]{1,64}$', description: 'Nur beim Export der App. Beim Ersetzen bleibt der Baustein damit derselbe.' },
        type: { enum: CUE_TYPES.map((t) => t.id), description: CUE_TYPES.map((t) => `${t.id} = ${t.label}`).join(', ') },
        title: text(120),
        time: { type: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$', description: 'Geplante Uhrzeit HH:MM (optional).' },
        duration: { type: 'integer', minimum: 0, maximum: 1440, description: 'Dauer in Minuten (optional).' },
        durationSec: { type: 'integer', minimum: 0, maximum: MAX_DURATION_SEC, description: 'Genaue Dauer in Sekunden (optional, z. B. 222 für einen Song mit 3:42). Geht vor duration.' },
        notes: text(2000, 'Hinweis für alle.'),
        color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', description: 'Farbe im Fortschrittsbalken der Live-Ansicht, z. B. #3b82f6 (optional). Bei einem Akt gilt sie für alle Bausteine darin ohne eigene Farbe.' },
        groups: { type: 'array', maxItems: MAX_GROUPS_PER_CUE, items: { type: 'string', maxLength: 40 }, description: 'Wer in diesem Baustein auftritt (optional), z. B. ["Tanz 5b", "Chor"] – keine Rollen im Textbuch. In der Live-Ansicht sieht jede Gruppe, wann sie dran ist.' },
        blocks: { type: 'array', maxItems: 20, items: { $ref: '#/$defs/block' }, description: 'Anweisungen an die Teams zu Beginn des Bausteins.' },
        lines: { type: 'array', maxItems: 1500, items: { $ref: '#/$defs/line' }, description: 'Textbuch: Zeile für Zeile.' },
      },
    },
    block: {
      type: 'object',
      required: ['team', 'text'],
      properties: {
        id: { type: 'string' },
        team: text(30, 'z. B. Licht, Ton, Stage, Video'),
        ref: text(24, 'Cue-Nummer am Pult, z. B. LX 12'),
        text: text(1000),
      },
    },
    line: {
      type: 'object',
      required: ['kind', 'text'],
      properties: {
        id: { type: 'string' },
        kind: { enum: ['dialog', 'direction', 'tech'] },
        speaker: text(40, 'Bei dialog: wer spricht.'),
        team: text(30, 'Bei tech: welches Team.'),
        ref: text(24, 'Bei tech: Cue-Nummer.'),
        text: text(4000),
      },
      allOf: [
        { if: { properties: { kind: { const: 'dialog' } } }, then: { required: ['speaker'] } },
        { if: { properties: { kind: { const: 'tech' } } }, then: { required: ['team'] } },
      ],
    },
  },
};

// ---------- Vorlage für die KI ----------

/** Anweisung zum Kopieren in einen KI-Chat; danach das Skript einfügen. */
export function aiPrompt({ teams = ['Licht', 'Ton', 'Stage'] } = {}) {
  return `Erstelle aus dem Skript unten einen Ablaufplan für die Veranstaltungstechnik im Format „Technik AG Ablauf“ (JSON, Version 1).

Antworte NUR mit dem JSON, ohne Erklärung. Aufbau:
{
  "format": "${ABLAUF_FORMAT}",
  "version": ${ABLAUF_VERSION},
  "title": "Name des Stücks",
  "cues": [
    { "type": "abschnitt", "title": "1. Akt" },
    { "type": "szene", "title": "Szene 1 – Marktplatz", "duration": 8,
      "notes": "Hinweis für alle (optional)",
      "blocks": [ { "team": "Licht", "ref": "LX 1", "text": "Bühne warm, Marktplatz" } ],
      "lines": [
        { "kind": "direction", "text": "Marktplatz in Verona. Sampson und Gregory treten auf." },
        { "kind": "dialog", "speaker": "SAMPSON", "text": "Text der Rolle …" },
        { "kind": "tech", "team": "Ton", "ref": "SQ 3", "text": "Glocken einspielen" }
      ] }
  ]
}

Regeln:
- "cues" ist der Ablauf in der richtigen Reihenfolge. "type" ist eins von: ${CUE_TYPES.map((t) => `${t.id} (${t.label})`).join(', ')}.
- Akte/Teile werden zu "abschnitt" (nur "title" und optional "notes"). Jede Szene wird ein Baustein "szene"; Pausen, Umbauten, Begrüßung usw. eigene Bausteine.
- "lines" ist das Textbuch: "dialog" (mit "speaker" in GROSSBUCHSTABEN, Text wörtlich aus dem Skript), "direction" (Regieanweisung), "tech" (Technik-Einsatz genau an dieser Stelle im Text, mit "team").
- "blocks" sind Anweisungen an die Teams zu Beginn des Bausteins (Licht-Stimmung, Mikrofone, Requisiten, Umbau).
- Teams: ${teams.join(', ')} (weitere nur, wenn nötig). "ref" (Cue-Nummer wie "LX 4" oder "SQ 2") nur, wenn sie im Skript steht oder fortlaufend vergeben werden soll.
- "time" (HH:MM) und "duration" (Minuten) nur angeben, wenn sie bekannt oder gut geschätzt sind.
- Treten Gruppen ohne Text im Textbuch auf (Tanzgruppe, Chor, Band), sie als "groups" am Baustein angeben, z. B. "groups": ["Tanz 5b"] – nicht als Rollen.
- Steht bei Musik, Tanz oder Video die genaue Länge im Skript (z. B. „Song 3:42“), sie als "durationSec" in Sekunden angeben (3:42 = 222).
- Nichts erfinden, was nicht im Skript steht oder sich direkt daraus ergibt (z. B. Blackout am Szenenende, Musik, die im Text vorkommt).

Hier das Skript:
`;
}
