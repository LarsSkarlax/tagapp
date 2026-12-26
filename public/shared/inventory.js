// Fachlogik der Inventar-App.
//
// Diese Datei läuft unverändert im Browser UND auf dem Server (Node.js).
// Sie kennt keinen Speicherort, sondern bekommt einen "Store" übergeben:
//
//   store.read()            -> Promise<Daten>   (nur lesen, Kopie)
//   store.transaction(fn)   -> Promise<Ergebnis> (fn darf Daten verändern)
//
// und optional, wer gerade angemeldet ist:
//
//   new InventoryService(store, { actor: () => angemeldeterBenutzer | null })
//
// Bereiche:
//   - Inventar (items):          die Geräte der AG.
//                                Ein Eintrag hat eine Art (`kind`):
//                                  geraet     – normales Gerät mit Anzahl
//                                  verbrauch  – Verbrauchsmaterial mit Bestand,
//                                               Einheit und Mindestbestand
//                                  set        – fest bestücktes Set/Case; andere
//                                               Einträge verweisen mit `setId` darauf
//   - Lager (locations):         Lagerorte als Baum, z. B. Kabelwagen 1 › Box 3
//   - Veranstaltungen (events):  Details, mitgenommene Geräte, Rückkontrolle
//                                und das Live-Script (cues + live, siehe
//                                shared/script.js), die Kanalbelegung von
//                                Mischpult und Stagebox (patch, siehe
//                                shared/patch.js) und die Team-Besetzung
//                                (shifts, siehe shared/shifts.js): Wie viele Leute
//                                braucht es je Rolle, und wer hat sich eingetragen?
//                                Dazu Bühnenpläne (stage, siehe shared/stage.js)
//                                und bei Theaterstücken die Mikrofon-Belegung
//                                (mics, siehe shared/mics.js).
//   - Orte (venues):             Aula, Forum, Schulhof … als Vorlage für Bühnenpläne
//   - Wissen (articles):         Anleitungen, optional mit Geräten verknüpft und
//                                mit Datei-Anhängen (PDF, Bilder …). Die erste
//                                Anleitung erklärt die App selbst (shared/guide.js).
//   - Benutzer (users, sessions) mit Team-Labels (Licht, Ton …) und Verlauf (history)
//
// Regeln:
//   - Lesen darf jeder (auf dem Server nur Angemeldete, siehe src/app.js).
//   - Ändern dürfen Mitglieder und Admins, Gäste (z. B. Lehrkräfte) nur lesen.
//   - Die Regie im Live-Script führen Admins und Mitglieder mit Regie-Recht.
//   - Benutzerverwaltung und Sicherungen nur Admins.
//   - Jede Änderung landet im Verlauf (wer, wann, was).
//   - Jeder Datensatz hat `id` (UUID) und `version`. Wer einen veralteten
//     Stand speichern will, bekommt einen ConflictError statt still die
//     Änderung eines anderen zu überschreiben.

import { hashPassword, verifyPassword, needsRehash, randomHex, sha256 } from './auth.js';
import { GUIDE_ID, GUIDE_REVISION, guideArticle } from './guide.js';
import { sanitizeCue, emptyLive, applyLiveAction, MAX_CUES, liveState, isSection } from './script.js';
import { recordRun, runTimes } from './runs.js';
import { readAblauf, exportAblauf, cueToExchange } from './ablauf.js';
import { sanitizeShifts as checkShifts, addToShift as addShiftPerson } from './shifts.js';
import { sanitizeSessions as checkSessions, applySessionDates, showFor, sessionText, sessionTitle } from './sessions.js';
import {
  deviceFields, sanitizePatchDefaults, patchDefaults, checkDirection, checkChannelNumber, channelPatch, channelUsed,
  channelContent, emptyChannel, MAX_PATCH_DEVICES,
} from './patch.js';
import {
  venueFields, planFields, boardSize, elementPatch, newElementFields, elementContent, stageTypes, sanitizeStageTypes,
  presetElements, VENUE_PRESETS, MAX_VENUES, MAX_PLANS, MAX_ELEMENTS, stagePlans,
} from './stage.js';
import { micFields, newMicRow, MAX_MIC_ROWS, micRowUsed } from './mics.js';
import { isTrashExpired, trashSummary, trashFiles, trashTypeLabel } from './trash.js';
import { backupSettings, sanitizeBackupSettings as checkBackupSettings, backupSettingsText } from './backup.js';

export const SCHEMA_VERSION = 7;

export const KINDS = ['geraet', 'verbrauch', 'set'];
export const KIND_LABEL = { geraet: 'Gerät', verbrauch: 'Verbrauchsmaterial', set: 'Set / Case' };

export const CONDITIONS = ['ok', 'defekt', 'reparatur', 'ausgemustert'];
export const CONDITION_LABEL = { ok: 'In Ordnung', defekt: 'Defekt', reparatur: 'In Reparatur', ausgemustert: 'Ausgemustert' };

export const RETURN_STATUSES = ['offen', 'vorhanden', 'fehlt', 'beschaedigt'];
export const RETURN_STATUS_LABEL = { offen: 'Offen', vorhanden: 'Vorhanden', fehlt: 'Fehlt', beschaedigt: 'Beschädigt' };

export const ROLES = ['gast', 'mitglied', 'admin'];
export const ROLE_LABEL = { gast: 'Gast', mitglied: 'Mitglied', admin: 'Admin' };
export const ROLE_INFO = {
  gast: 'darf alles ansehen, aber nichts ändern (z. B. Lehrkräfte)',
  mitglied: 'darf Inventar, Veranstaltungen, Bühnenpläne und Wissen bearbeiten',
  admin: 'darf zusätzlich Benutzer verwalten, Sicherungen machen und immer die Regie führen',
};

/** Darf diese Person Daten ändern? (Gäste nur lesen) */
export const canEditData = (user) => Boolean(user && user.role !== 'gast');
/** Darf diese Person im Live-Script weiterschalten? Admins immer, Mitglieder mit Regie-Recht. */
export const canRunRegie = (user) => Boolean(user && (user.role === 'admin' || (user.role === 'mitglied' && user.regie)));

export const ITEM_FIELD_LABEL = {
  name: 'Name', kind: 'Art', category: 'Kategorie', quantity: 'Anzahl', unit: 'Einheit', minStock: 'Mindestbestand',
  setId: 'Set', locationId: 'Lagerort', locationDetail: 'Platz',
  inventoryNumber: 'Inventarnummer', manufacturer: 'Hersteller', model: 'Modell', serialNumber: 'Seriennummer',
  condition: 'Zustand', notes: 'Notizen',
};

export const MAX_IMAGES_PER_ITEM = 12;

export const MAX_ATTACHMENTS_PER_ARTICLE = 20;
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024; // 25 MB pro Datei
export const MAX_ATTACHMENTS_PER_EVENT = 40;
export const MAX_EVENT_FILE_BYTES = 100 * 1024 * 1024; // Playbacks (WAV), Videos und Präsentationen sind größer

/** Woran Dateien hängen können, und wie viele wie große. */
export const ATTACHMENT_OWNERS = {
  article: { list: 'articles', label: 'Anleitung', count: MAX_ATTACHMENTS_PER_ARTICLE, bytes: MAX_ATTACHMENT_BYTES },
  event: { list: 'events', label: 'Veranstaltung', count: MAX_ATTACHMENTS_PER_EVENT, bytes: MAX_EVENT_FILE_BYTES },
};

// Dateitypen, die die App direkt anzeigen kann. Alles andere (z. B. Szenen-
// Dateien vom Mischpult) lässt sich trotzdem anhängen und herunterladen.
// Bewusst NICHT dabei: HTML und SVG – die könnten Skripte enthalten.
const VIEWABLE = {
  pdf: ['application/pdf', 'pdf'],
  png: ['image/png', 'image'], jpg: ['image/jpeg', 'image'], jpeg: ['image/jpeg', 'image'],
  gif: ['image/gif', 'image'], webp: ['image/webp', 'image'],
  txt: ['text/plain; charset=utf-8', 'text'], md: ['text/plain; charset=utf-8', 'text'], csv: ['text/plain; charset=utf-8', 'text'],
  mp3: ['audio/mpeg', 'audio'], m4a: ['audio/mp4', 'audio'], wav: ['audio/wav', 'audio'],
  mp4: ['video/mp4', 'video'], webm: ['video/webm', 'video'],
};

/**
 * Was ist das für eine Datei (nach der Endung)? Wird im Browser und auf dem
 * Server gleich benutzt: { ext, mime, kind, viewable }.
 * kind: pdf | image | text | audio | video | file
 */
export function attachmentInfo(name) {
  const ext = /\.([a-z0-9]{1,8})$/i.exec(String(name ?? ''))?.[1]?.toLowerCase() ?? '';
  const [mime, kind] = VIEWABLE[ext] ?? ['application/octet-stream', 'file'];
  return { ext, mime, kind, viewable: kind !== 'file' };
}

/** Dateiname ohne Pfad und Steuerzeichen, höchstens 120 Zeichen (Endung bleibt). */
export function sanitizeFileName(name) {
  let v = String(name ?? '').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f"<>|?*:]/g, '').replace(/\s+/g, ' ').trim();
  if (v.length > 120) {
    const ext = /\.[^.]{1,8}$/.exec(v)?.[0] ?? '';
    v = v.slice(0, 120 - ext.length).trim() + ext;
  }
  if (!v || /^\.+$/.test(v)) throw new ValidationError('Die Datei braucht einen Namen.');
  return v;
}

/** Vorschläge für Team-Labels und Wissens-Bereiche. Eigene sind jederzeit möglich. */
export const SUGGESTED_TEAMS = ['Licht', 'Ton', 'Mikros', 'Stage', 'Video', 'Leitung'];
const MAX_TEAMS = 10;

/** So lange bleibt man angemeldet, gerechnet ab der letzten Benutzung. */
export const SESSION_DAYS = 30;
// Gilt nur für neue Passwörter; bestehende kürzere funktionieren weiter.
export const MIN_PASSWORD = 8;
const MAX_HISTORY = 5000;

export class ValidationError extends Error {
  constructor(message) { super(message); this.name = 'ValidationError'; this.status = 400; }
}
export class AuthError extends Error {
  constructor(message = 'Bitte zuerst anmelden.') { super(message); this.name = 'AuthError'; this.status = 401; }
}
export class ForbiddenError extends Error {
  constructor(message = 'Dafür brauchst du Admin-Rechte.') { super(message); this.name = 'ForbiddenError'; this.status = 403; }
}
export class NotFoundError extends Error {
  constructor(message) { super(message); this.name = 'NotFoundError'; this.status = 404; }
}
export class ConflictError extends Error {
  constructor(message, current) {
    super(message); this.name = 'ConflictError'; this.status = 409; this.current = current;
  }
}

export function emptyData() {
  return {
    schemaVersion: SCHEMA_VERSION, revision: 0,
    // Ein frischer Bestand bringt die Anleitung zur App gleich mit.
    items: [], locations: [], events: [], venues: [], articles: [guideArticle(now())], users: [], sessions: [], history: [], trash: [],
  };
}

/**
 * Bringt ältere Datenstände auf das aktuelle Format. Wird beim Laden und
 * beim Einlesen einer Sicherung aufgerufen. Neue Formatänderungen hier als
 * weiteren Schritt ergänzen.
 */
export function migrate(input) {
  const data = { ...emptyData(), ...input };
  let v = data.schemaVersion ?? 1;
  if (v < 2) {
    // v1 hatte „Kontrollen“ (checks) ohne eigene Veranstaltung.
    data.events = [...(data.events ?? []), ...(data.checks ?? []).map((c) => ({
      id: c.id,
      title: c.title,
      date: c.eventDate ?? '',
      location: '',
      notes: '',
      items: (c.entries ?? []).map((e) => ({
        itemId: e.itemId, name: e.name, category: e.category ?? '', inventoryNumber: e.inventoryNumber ?? '',
        quantity: e.expected ?? 1, returned: e.returned ?? null, status: e.status ?? 'offen', note: e.note ?? '',
        updatedAt: e.updatedAt ?? c.updatedAt,
      })),
      returnCheck: { completedAt: c.completedAt ?? null },
      version: c.version ?? 1,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    }))];
    delete data.checks;
    v = 2;
  }
  if (v < 3) {
    // v3: Lagerorte als eigene Liste; der alte Freitext wird zur Platz-Angabe.
    data.items = data.items.map(({ location, ...i }) => ({
      manufacturer: '', model: '', serialNumber: '', locationId: null,
      ...i,
      locationDetail: i.locationDetail ?? location ?? '',
    }));
    v = 3;
  }
  if (v < 4) {
    // v4: Verbrauchsmaterial, Sets, Wissen, Team-Labels – alles neue Felder,
    // die unten mit Standardwerten gefüllt werden.
    v = 4;
  }
  if (v < 5) {
    // v5: Datei-Anhänge im Wissen und die vorinstallierte Anleitung zur App.
    if (!(data.articles ?? []).some((a) => a.id === GUIDE_ID)) data.articles = [guideArticle(now()), ...(data.articles ?? [])];
    v = 5;
  }
  if (v < 6) {
    // v6: Live-Script (Ablauf mit Cues) und Live-Zustand je Veranstaltung –
    // neue Felder, die unten mit Standardwerten gefüllt werden.
    v = 6;
  }
  if (v < 7) {
    // v7: Textbuch (lines) je Baustein, Stelle im Text (live.lineId) und
    // Akte/Abschnitte – neue Felder, die unten mit Standardwerten gefüllt werden.
    v = 7;
  }
  for (const key of ['items', 'locations', 'events', 'articles', 'users', 'sessions', 'history', 'venues']) data[key] ??= [];
  for (const item of data.items) {
    item.images ??= [];
    item.kind ??= 'geraet';
    item.unit ??= '';
    item.minStock ??= null;
    item.setId ??= null;
  }
  for (const event of data.events) {
    for (const e of event.items ?? []) { e.kind ??= 'geraet'; e.unit ??= ''; e.setId ??= null; }
    event.cues ??= [];
    for (const cue of event.cues) { cue.lines ??= []; cue.blocks ??= []; }
    // Team-Besetzung und Uhrzeit (kamen nach v6 dazu, ohne Formatwechsel).
    event.shifts ??= [];
    event.time ??= '';
    event.endTime ??= ''; // Ende (für die Studio-Uhr), ebenfalls ohne Formatwechsel
    // Mehrtägige Veranstaltungen mit Terminen (ebenfalls ohne Formatwechsel).
    event.sessions ??= [];
    event.endDate ??= '';
    for (const shift of event.shifts) shift.sessionId ??= null;
    event.live = { ...emptyLive(), ...(event.live ?? {}) };
  }
  for (const user of data.users) user.teams ??= [];
  for (const article of data.articles) {
    article.attachments ??= [];
    // Die mitgelieferte Anleitung wird mit neuen App-Versionen aktualisiert,
    // solange niemand sie selbst bearbeitet hat.
    if (article.id === GUIDE_ID && article.builtin && article.version === 1 && (article.builtinRevision ?? 0) < GUIDE_REVISION) {
      Object.assign(article, guideArticle(article.createdAt));
    }
  }
  data.schemaVersion = v;
  return data;
}

// ---------- kleine Helfer ----------

const now = () => new Date().toISOString();
/** Datum (JJJJ-MM-TT) und Uhrzeit (HH:MM) in der Zeitzone dieses Geräts/Servers. */
const localNow = (iso) => {
  const d = new Date(iso);
  return [d.toLocaleDateString('sv-SE'), d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })];
};
const newId = () => globalThis.crypto.randomUUID();

function text(value, field, { required = false, max = 500 } = {}) {
  const v = (value ?? '').toString().trim();
  if (required && !v) throw new ValidationError(`„${field}“ darf nicht leer sein.`);
  if (v.length > max) throw new ValidationError(`„${field}“ ist zu lang (max. ${max} Zeichen).`);
  return v;
}

function count(value, field) {
  const n = Number(value ?? 1);
  if (!Number.isInteger(n) || n < 0) throw new ValidationError(`„${field}“ muss eine ganze Zahl ≥ 0 sein.`);
  return n;
}

/** Leer = „nicht gesetzt“ (null), sonst ganze Zahl ≥ 0. */
function optionalCount(value, field) {
  if (value === undefined || value === null || value === '') return null;
  return count(value, field);
}

/** Liste kurzer Labels: getrimmt, ohne Doppelte (Groß/klein egal). */
function labels(value, field, { max = MAX_TEAMS, maxLength = 30 } = {}) {
  const list = Array.isArray(value) ? value : String(value ?? '').split(',');
  const out = [];
  for (const raw of list) {
    const v = text(raw, field, { max: maxLength });
    if (v && !out.some((x) => x.toLowerCase() === v.toLowerCase())) out.push(v);
  }
  if (out.length > max) throw new ValidationError(`Höchstens ${max} ${field}.`);
  return out;
}

function isoDate(value, field) {
  const v = text(value, field, { max: 10 });
  if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new ValidationError(`„${field}“ muss ein Datum (JJJJ-MM-TT) sein.`);
  return v;
}

// shifts.js wirft einfache Fehler mit status 400 – hier werden daraus ValidationErrors.
function validated(fn) {
  return (...args) => {
    try { return fn(...args); } catch (err) { throw err.status === 400 ? new ValidationError(err.message) : err; }
  };
}
const sanitizeShifts = validated(checkShifts);
const sanitizeSessions = validated(checkSessions);
const addToShift = validated(addShiftPerson);

function clock(value, field) {
  const v = text(value, field, { max: 5 });
  if (v && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new ValidationError(`„${field}“ muss eine Uhrzeit (HH:MM) sein.`);
  return v;
}

function checkVersion(record, expectedVersion, what) {
  if (expectedVersion !== undefined && expectedVersion !== null && expectedVersion !== ''
      && Number(expectedVersion) !== record.version) {
    throw new ConflictError(
      `${what} wurde inzwischen von jemand anderem geändert. Bitte neu laden und erneut versuchen.`,
      record,
    );
  }
}

function find(list, id, what) {
  const record = list.find((r) => r.id === id);
  if (!record) throw new NotFoundError(`${what} nicht gefunden.`);
  return record;
}

const userRef = (user) => (user ? { id: user.id, name: user.displayName } : null);

function touch(record, user, ts = now()) {
  record.version += 1;
  record.updatedAt = ts;
  record.updatedBy = userRef(user);
}

/** Benutzer ohne Passwort-Daten – nur das darf nach außen. */
export function publicUser(u) {
  if (!u) return null;
  const { id, username, displayName, role, active, teams = [], createdAt, updatedAt, version } = u;
  return { id, username, displayName, role, active, regie: Boolean(u.regie), teams, createdAt, updatedAt, version };
}

// ---------- Lagerorte ----------

/**
 * Hilfsobjekt für den Lagerort-Baum: Pfad („Kabelwagen 1 › Box 3“),
 * Kinder, alle Unterorte. Wird auch in der Oberfläche benutzt.
 */
export function locationIndex(locations) {
  const byId = new Map(locations.map((l) => [l.id, l]));
  const kids = new Map();
  for (const l of locations) {
    const k = l.parentId ?? null;
    if (!kids.has(k)) kids.set(k, []);
    kids.get(k).push(l);
  }
  for (const list of kids.values()) list.sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
  const chain = (id) => {
    const out = [];
    const seen = new Set();
    for (let l = byId.get(id); l && !seen.has(l.id); l = byId.get(l.parentId)) { seen.add(l.id); out.unshift(l); }
    return out;
  };
  const descendants = (id) => (kids.get(id) ?? []).flatMap((c) => [c, ...descendants(c.id)]);
  return {
    byId,
    get: (id) => byId.get(id) ?? null,
    chain,
    path: (id, sep = ' › ') => chain(id).map((l) => l.name).join(sep),
    children: (id = null) => kids.get(id) ?? [],
    descendants,
    /** Alle Orte in Baum-Reihenfolge mit Tiefe – z. B. für Auswahllisten. */
    tree: () => {
      const out = [];
      const walk = (id, depth) => { for (const c of kids.get(id) ?? []) { out.push({ location: c, depth }); walk(c.id, depth + 1); } };
      walk(null, 0);
      return out;
    },
  };
}

/**
 * Wo gehört ein Eintrag hin? Teile eines Sets liegen dort, wo das Set liegt:
 * „Technikraum › Regal 2 › Funk-Case 1“. Wird auch in der Oberfläche benutzt.
 */
export function placeIndex(items, locations, loc = locationIndex(locations)) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const setOf = (item) => {
    const set = item?.setId ? byId.get(item.setId) : null;
    return set?.kind === 'set' ? set : null;
  };
  const locationIdOf = (item) => {
    const set = setOf(item);
    return (set ? set.locationId : item?.locationId) ?? null;
  };
  const byName = (a, b) => a.name.localeCompare(b.name, 'de', { numeric: true });
  return {
    loc,
    get: (id) => byId.get(id) ?? null,
    setOf,
    /** Lagerort, auch für Teile eines Sets (dann der des Sets). */
    locationIdOf,
    /** „Kabelwagen 1 › Box 3“ bzw. „Technikraum › Funk-Case 1“ */
    path: (item, sep = ' › ') => {
      const set = setOf(item);
      return [loc.path(locationIdOf(item), sep), set?.name].filter(Boolean).join(sep);
    },
    /** Inhalt eines Sets */
    contents: (setId) => items.filter((i) => i.setId === setId && i.id !== setId).sort(byName),
    sets: () => items.filter((i) => i.kind === 'set').sort(byName),
  };
}

// ---------- Verbrauchsmaterial ----------

// Für „1 Rolle“ statt „1 Rollen“ – die Einheit ist freier Text, daher nur die üblichen.
const SINGULAR = { rollen: 'Rolle', packungen: 'Packung', dosen: 'Dose', flaschen: 'Flasche', kartons: 'Karton', tuben: 'Tube', kisten: 'Kiste', schachteln: 'Schachtel', tüten: 'Tüte' };

/** „3 Rollen“ / „1 Rolle“ bei Verbrauchsmaterial, sonst „3×“. */
export function amountText(quantity, item) {
  if (item?.kind !== 'verbrauch') return `${quantity}×`;
  const unit = item.unit || 'Stück';
  return `${quantity} ${quantity === 1 ? SINGULAR[unit.toLowerCase()] ?? unit : unit}`;
}

/**
 * Bestand von Verbrauchsmaterial: 'leer', 'niedrig' (höchstens Mindestbestand)
 * oder 'ok'. Für alle anderen Einträge null.
 */
export function stockStatus(item) {
  if (item?.kind !== 'verbrauch') return null;
  if (item.quantity === 0) return 'leer';
  if (item.minStock !== null && item.minStock !== undefined && item.quantity <= item.minStock) return 'niedrig';
  return 'ok';
}
export const STOCK_LABEL = { leer: 'Leer', niedrig: 'Nachkaufen', ok: 'Genug da' };

/** Muss nachgekauft werden? (Ausgemustertes zählt nicht.) */
export const needsRestock = (item) => item?.condition !== 'ausgemustert' && ['leer', 'niedrig'].includes(stockStatus(item));

// ---------- Felder prüfen ----------

/** Prüft und normalisiert die Felder eines Inventar-Eintrags. */
export function sanitizeItem(input) {
  const condition = input.condition ?? 'ok';
  if (!CONDITIONS.includes(condition)) throw new ValidationError(`Unbekannter Zustand: ${condition}`);
  const kind = input.kind || 'geraet';
  if (!KINDS.includes(kind)) throw new ValidationError(`Unbekannte Art: ${kind}`);
  const consumable = kind === 'verbrauch';
  // Ein Set liegt nie in einem anderen Set. Teile eines Sets haben keinen eigenen Lagerort.
  const setId = kind !== 'set' && input.setId ? String(input.setId) : null;
  return {
    name: text(input.name, 'Name', { required: true, max: 120 }),
    kind,
    category: text(input.category, 'Kategorie', { max: 60 }),
    quantity: kind === 'set' ? 1 : count(input.quantity, consumable ? 'Bestand' : 'Anzahl'),
    unit: consumable ? text(input.unit, 'Einheit', { max: 20 }) : '',
    minStock: consumable ? optionalCount(input.minStock, 'Mindestbestand') : null,
    setId,
    locationId: !setId && input.locationId ? String(input.locationId) : null,
    locationDetail: text(input.locationDetail, 'Platz', { max: 120 }),
    inventoryNumber: text(input.inventoryNumber, 'Inventarnummer', { max: 60 }),
    manufacturer: text(input.manufacturer, 'Hersteller', { max: 80 }),
    model: text(input.model, 'Modell', { max: 80 }),
    serialNumber: text(input.serialNumber, 'Seriennummer', { max: 80 }),
    condition,
    notes: text(input.notes, 'Notizen', { max: 10000 }),
  };
}

export function sanitizeLocation(input) {
  return {
    name: text(input.name, 'Name', { required: true, max: 80 }),
    parentId: input.parentId ? String(input.parentId) : null,
    notes: text(input.notes, 'Notizen', { max: 1000 }),
  };
}

/** Prüft und normalisiert die Grunddaten einer Veranstaltung. */
export function sanitizeEvent(input) {
  return {
    title: text(input.title, 'Veranstaltung', { required: true, max: 120 }),
    date: isoDate(input.date, 'Datum'),
    time: clock(input.time, 'Uhrzeit'),
    endTime: clock(input.endTime, 'Ende'),
    location: text(input.location, 'Ort', { max: 120 }),
    notes: text(input.notes, 'Notizen', { max: 4000 }),
  };
}

/** Prüft und normalisiert einen Artikel der Wissensdatenbank. */
export function sanitizeArticle(input) {
  return {
    title: text(input.title, 'Titel', { required: true, max: 140 }),
    topic: text(input.topic, 'Bereich', { max: 40 }),
    body: text(input.body, 'Text', { max: 50000 }),
    itemIds: [...new Set((Array.isArray(input.itemIds) ? input.itemIds : []).map(String))].slice(0, 200),
  };
}

function sanitizeUsername(value) {
  const v = text(value, 'Benutzername', { required: true, max: 32 }).toLowerCase();
  if (!/^[a-z0-9._-]{2,32}$/.test(v)) {
    throw new ValidationError('Der Benutzername darf nur Kleinbuchstaben, Ziffern, Punkt, Minus und Unterstrich enthalten (2–32 Zeichen).');
  }
  return v;
}

function checkPassword(pw) {
  if (typeof pw !== 'string' || pw.length < MIN_PASSWORD) throw new ValidationError(`Das Passwort muss mindestens ${MIN_PASSWORD} Zeichen lang sein.`);
  if (pw.length > 200) throw new ValidationError('Das Passwort ist zu lang.');
  return pw;
}

/** Gerät als Eintrag in einer Veranstaltung (Momentaufnahme von Name usw.). */
function eventItemFrom(item, ts) {
  const kind = item.kind ?? 'geraet';
  return {
    itemId: item.id,
    name: item.name,
    kind,
    unit: item.unit ?? '',
    setId: item.setId ?? null,
    category: item.category,
    inventoryNumber: item.inventoryNumber,
    // Verbrauchsmaterial: nicht gleich den ganzen Bestand einplanen – außer es
    // gehört fest in ein Set (z. B. die Batterien im Funk-Case).
    quantity: kind === 'verbrauch' && !item.setId ? 1 : item.quantity,
    returned: null,
    status: 'offen',
    note: '',
    checkedBy: null,
    updatedAt: ts,
  };
}

function assertReturnCheckOpen(event) {
  if (event.returnCheck.completedAt) {
    throw new ValidationError('Die Rückkontrolle dieser Veranstaltung ist bereits abgeschlossen.');
  }
}

/** Beschreibt Änderungen an einem Gerät lesbar für den Verlauf. */
function describeItemChanges(before, after, data) {
  const loc = locationIndex(data.locations);
  const show = (field, value) => {
    if (field === 'locationId') return value ? loc.path(value) : '–';
    if (field === 'setId') return value ? data.items.find((i) => i.id === value)?.name ?? '?' : '–';
    if (field === 'condition') return CONDITION_LABEL[value] ?? value;
    if (field === 'kind') return KIND_LABEL[value] ?? value;
    return value === '' || value === null || value === undefined ? '–' : String(value);
  };
  const label = (field) => (field === 'quantity' && after.kind === 'verbrauch' ? 'Bestand' : ITEM_FIELD_LABEL[field]);
  const changes = [];
  for (const field of Object.keys(ITEM_FIELD_LABEL)) {
    if ((before[field] ?? null) === (after[field] ?? null)) continue;
    if (field === 'notes') changes.push('Notizen geändert');
    else changes.push(`${label(field)}: ${show(field, before[field])} → ${show(field, after[field])}`);
  }
  return changes.join(', ');
}

/** Prüft, ob Lagerort und Set eines Eintrags passen. */
function checkPlace(data, fields, selfId = null) {
  if (fields.locationId) find(data.locations, fields.locationId, 'Lagerort');
  if (fields.setId) {
    const set = find(data.items, fields.setId, 'Set');
    if (set.kind !== 'set') throw new ValidationError(`„${set.name}“ ist kein Set.`);
    if (set.id === selfId) throw new ValidationError('Ein Set kann nicht in sich selbst liegen.');
  }
  if (selfId && fields.kind !== 'set' && data.items.some((i) => i.setId === selfId)) {
    throw new ValidationError('Dieses Set enthält noch Teile. Bitte die Teile zuerst herausnehmen oder es als Set lassen.');
  }
}

/** Felder eines Cues prüfen (shared/script.js), Fehler als ValidationError. */
function cueFields(input, oldLines = []) {
  try { return sanitizeCue(input, newId, { oldLines }); } catch (err) { throw err.status === 400 ? new ValidationError(err.message) : err; }
}

/** Ein Baustein als Vorlage für eine Kopie: im Austauschformat ohne ids, damit alles neue bekommt. */
const copyOfCue = (cue) => cueToExchange(cue, { withIds: false });

/** Kurzbeschreibung für „angelegt“ im Verlauf. */
function createdText(item, data) {
  const where = placeIndex(data.items, data.locations).path(item);
  const at = where ? ` in ${where}` : '';
  if (item.kind === 'set') return `Set angelegt${at}`;
  if (item.kind === 'verbrauch') return `Verbrauchsmaterial angelegt (Bestand ${amountText(item.quantity, item)}${at})`;
  return `Gerät angelegt (${item.quantity}×${at})`;
}

// ======================================================================

export class InventoryService {
  constructor(store, { actor } = {}) {
    this.store = store;
    this.actor = actor ?? (() => null);
    this.extending = new Map(); // laufende Verlängerungen von Anmeldungen
  }

  /**
   * Der aktuelle Stand NUR zum Lesen. Der Server-Speicher gibt ihn ohne Kopie
   * heraus (peek), das spart bei jeder Anfrage viel Zeit. Deshalb: nichts daran
   * ändern, auch nicht sortieren – vorher kopieren.
   */
  #peek() { return this.store.peek ? this.store.peek() : this.store.read(); }

  /** Ein einzelner Datensatz als eigene Kopie. */
  #copy(record) { return this.store.peek ? structuredClone(record) : record; }

  async revision() {
    return (await this.#peek()).revision;
  }

  // ---------- Rechte ----------

  /** Angemeldet, egal mit welcher Rolle (auch Gast). */
  async #requireLogin() {
    const user = await this.actor();
    if (!user) throw new AuthError();
    return user;
  }

  /** Angemeldet und darf ändern (Mitglied oder Admin). */
  async #requireUser() {
    const user = await this.#requireLogin();
    if (!canEditData(user)) throw new ForbiddenError('Als Gast kannst du nur lesen, nichts ändern.');
    return user;
  }

  async #requireRegie() {
    const user = await this.#requireLogin();
    if (!canRunRegie(user)) {
      throw new ForbiddenError('Die Regie dürfen nur Admins und Mitglieder mit Regie-Recht führen. Ein Admin kann das unter Einstellungen › Benutzer freigeben.');
    }
    return user;
  }

  async #requireAdmin() {
    const user = await this.#requireUser();
    if (user.role !== 'admin') throw new ForbiddenError();
    return user;
  }

  #log(data, user, entry) {
    data.history.push({ id: newId(), at: now(), user: userRef(user), relatedIds: [], ...entry });
    if (data.history.length > MAX_HISTORY) data.history.splice(0, data.history.length - MAX_HISTORY);
  }

  /** Legt einen gelöschten Datensatz in den Papierkorb (shared/trash.js). -> id des Eintrags */
  #toTrash(data, user, type, record, ctx = {}) {
    data.trash ??= [];
    const entry = {
      id: newId(), type, entityId: record.id, name: record.name ?? record.title ?? '',
      deletedAt: now(), deletedBy: userRef(user), data: structuredClone(record), ctx,
    };
    data.trash.unshift(entry);
    return entry.id;
  }

  /** Nur zum Prüfen von Rechten von außen (z. B. Sicherungen auf dem Server). */
  async assertAdmin() {
    return this.#requireAdmin();
  }

  // ======================= Anmeldung & Benutzer =======================

  async hasUsers() {
    return (await this.#peek()).users.length > 0;
  }

  /** Ganz am Anfang: Den ersten Benutzer (Admin) anlegen. */
  async setupFirstAdmin({ username, displayName, password } = {}) {
    if (await this.hasUsers()) throw new ForbiddenError('Es gibt bereits Benutzer. Bitte anmelden.');
    const fields = {
      username: sanitizeUsername(username),
      displayName: text(displayName || username, 'Name', { required: true, max: 60 }),
    };
    const pw = await hashPassword(checkPassword(password));
    await this.store.transaction((data) => {
      if (data.users.length) throw new ForbiddenError('Es gibt bereits Benutzer. Bitte anmelden.');
      const ts = now();
      const user = { id: newId(), ...fields, role: 'admin', active: true, password: pw, version: 1, createdAt: ts, updatedAt: ts };
      data.users.push(user);
      this.#log(data, user, { type: 'user', entityId: user.id, entityName: user.displayName, action: 'create', text: 'Ersten Admin angelegt' });
    });
    return this.login(fields.username, password);
  }

  /** -> { token, user } oder AuthError */
  async login(username, password) {
    const name = String(username ?? '').trim().toLowerCase();
    const { users } = await this.store.read();
    const user = users.find((u) => u.username === name && u.active);
    // Auch bei unbekanntem Namen rechnen, damit man daran nichts erkennt.
    const ok = await verifyPassword(String(password ?? ''), user?.password ?? { salt: '00', hash: '' });
    if (!user || !ok) throw new AuthError('Benutzername oder Passwort falsch.');
    const token = randomHex(32);
    const tokenHash = await sha256(token);
    // Ältere Passwort-Hashes mit weniger Durchläufen still auf den neuen Stand bringen.
    const rehash = needsRehash(user.password) ? await hashPassword(String(password)) : null;
    await this.store.transaction((data) => {
      const ts = Date.now();
      if (rehash) { const u = data.users.find((x) => x.id === user.id); if (u) u.password = rehash; }
      data.sessions = data.sessions.filter((s) => s.expiresAt > ts);
      data.sessions.push({ tokenHash, userId: user.id, createdAt: new Date(ts).toISOString(), expiresAt: ts + SESSION_DAYS * 86400000 });
    }, { quiet: true });
    return { token, user: publicUser(user) };
  }

  async logout(token) {
    if (!token) return { ok: true };
    const tokenHash = await sha256(token);
    await this.store.transaction((data) => { data.sessions = data.sessions.filter((s) => s.tokenHash !== tokenHash); }, { quiet: true });
    return { ok: true };
  }

  /**
   * Wer gehört zu diesem Token? -> Benutzer oder null.
   * `onExtend` wird aufgerufen, wenn die Anmeldung dabei verlängert wurde.
   */
  async userForToken(token, { onExtend } = {}) {
    if (!token) return null;
    const tokenHash = await sha256(token);
    const data = await this.#peek();
    const session = data.sessions.find((s) => s.tokenHash === tokenHash && s.expiresAt > Date.now());
    const user = session && data.users.find((u) => u.id === session.userId && u.active);
    if (!user) return null;
    // Wer die App benutzt, bleibt angemeldet: höchstens einmal am Tag verlängern.
    if (session.expiresAt - Date.now() < (SESSION_DAYS - 1) * 86400000) await this.#extendSession(tokenHash).then(() => onExtend?.(), () => {});
    return publicUser(user);
  }

  /** Anmeldung ab jetzt wieder volle 30 Tage gültig. */
  #extendSession(tokenHash) {
    // Beim Öffnen der App kommen viele Anfragen gleichzeitig: nur einmal speichern.
    if (!this.extending.has(tokenHash)) {
      this.extending.set(tokenHash, this.store.transaction((data) => {
        const s = data.sessions.find((x) => x.tokenHash === tokenHash);
        if (s) s.expiresAt = Date.now() + SESSION_DAYS * 86400000;
      }, { quiet: true }).finally(() => this.extending.delete(tokenHash)));
    }
    return this.extending.get(tokenHash);
  }

  async listUsers() {
    await this.#requireLogin();
    const { users } = await this.store.read();
    return users.map(publicUser).sort((a, b) => a.displayName.localeCompare(b.displayName, 'de'));
  }

  async createUser({ username, displayName, password, role = 'mitglied', teams = [], regie = false } = {}) {
    const admin = await this.#requireAdmin();
    if (!ROLES.includes(role)) throw new ValidationError(`Unbekannte Rolle: ${role}`);
    const fields = {
      username: sanitizeUsername(username),
      displayName: text(displayName, 'Name', { required: true, max: 60 }),
      teams: labels(teams, 'Labels'),
    };
    const pw = await hashPassword(checkPassword(password));
    return this.store.transaction((data) => {
      if (data.users.some((u) => u.username === fields.username)) throw new ValidationError('Diesen Benutzernamen gibt es schon.');
      const ts = now();
      const user = { id: newId(), ...fields, role, regie: Boolean(regie), active: true, password: pw, version: 1, createdAt: ts, updatedAt: ts };
      data.users.push(user);
      this.#log(data, admin, { type: 'user', entityId: user.id, entityName: user.displayName, action: 'create', text: `Benutzer angelegt (${ROLE_LABEL[role]}${user.regie ? ', mit Regie-Recht' : ''})` });
      return publicUser(user);
    });
  }

  /**
   * Admins dürfen Name, Labels, Rolle, Regie-Recht, aktiv und Passwort aller
   * ändern. Alle anderen (auch Gäste) nur den eigenen Namen, die eigenen
   * Labels und das eigene Passwort (dafür muss das aktuelle Passwort
   * mitgeschickt werden). Setzt ein Admin ein Passwort neu, werden alle
   * Geräte dieser Person abgemeldet. Ändert man das eigene Passwort, werden
   * alle ANDEREN Geräte abgemeldet (`keepToken` = Anmeldung dieses Geräts).
   */
  async updateUser(id, input = {}, expectedVersion, { keepToken = null } = {}) {
    const actor = await this.#requireLogin();
    const isAdmin = actor.role === 'admin';
    const self = actor.id === id;
    if (!isAdmin && !self) throw new ForbiddenError();
    if (!isAdmin && (input.role !== undefined || input.active !== undefined || input.regie !== undefined)) throw new ForbiddenError();
    if (input.role !== undefined && !ROLES.includes(input.role)) throw new ValidationError(`Unbekannte Rolle: ${input.role}`);

    let pw;
    if (input.password) {
      checkPassword(input.password);
      if (!isAdmin) {
        const current = (await this.store.read()).users.find((u) => u.id === id);
        if (!(await verifyPassword(String(input.currentPassword ?? ''), current?.password))) {
          throw new ValidationError('Das aktuelle Passwort stimmt nicht.');
        }
      }
      pw = await hashPassword(input.password);
    }
    const keepHash = keepToken ? await sha256(keepToken) : null;

    return this.store.transaction((data) => {
      const user = find(data.users, id, 'Benutzer');
      checkVersion(user, expectedVersion, 'Dieser Benutzer');
      const changes = [];
      if (input.displayName !== undefined) {
        const v = text(input.displayName, 'Name', { required: true, max: 60 });
        if (v !== user.displayName) { changes.push(`Name: ${user.displayName} → ${v}`); user.displayName = v; }
      }
      if (input.teams !== undefined) {
        const v = labels(input.teams, 'Labels');
        const old = user.teams ?? [];
        if (v.join('\n') !== old.join('\n')) { changes.push(`Labels: ${old.join(', ') || '–'} → ${v.join(', ') || '–'}`); user.teams = v; }
      }
      if (input.role !== undefined && input.role !== user.role) { changes.push(`Rolle: ${ROLE_LABEL[user.role]} → ${ROLE_LABEL[input.role]}`); user.role = input.role; }
      if (input.regie !== undefined && Boolean(input.regie) !== Boolean(user.regie)) {
        user.regie = Boolean(input.regie);
        changes.push(user.regie ? 'Regie-Recht erteilt' : 'Regie-Recht entzogen');
      }
      if (input.active !== undefined && Boolean(input.active) !== user.active) {
        user.active = Boolean(input.active);
        changes.push(user.active ? 'wieder aktiviert' : 'deaktiviert');
        if (!user.active) data.sessions = data.sessions.filter((s) => s.userId !== user.id);
      }
      if (pw) {
        user.password = pw;
        changes.push('Passwort geändert');
        data.sessions = data.sessions.filter((s) => s.userId !== user.id || (self && s.tokenHash === keepHash));
      }
      if (!data.users.some((u) => u.active && u.role === 'admin')) {
        throw new ValidationError('Es muss mindestens einen aktiven Admin geben.');
      }
      user.version += 1;
      user.updatedAt = now();
      if (changes.length) {
        this.#log(data, actor, { type: 'user', entityId: user.id, entityName: user.displayName, action: 'update', text: changes.join(', ') });
      }
      return publicUser(user);
    });
  }

  // ======================= Verlauf =======================

  /** Neueste zuerst. `entityId`: nur Einträge zu diesem Gerät/Ort/dieser Veranstaltung. */
  async listHistory({ entityId, limit = 100, before } = {}) {
    await this.#requireLogin();
    const { history } = await this.#peek();
    const out = [];
    for (let i = history.length - 1; i >= 0 && out.length < Number(limit); i--) {
      const h = history[i];
      if (before && h.at >= before) continue;
      if (entityId && h.entityId !== entityId && !h.relatedIds?.includes(entityId)) continue;
      out.push(h);
    }
    return out;
  }

  // ======================= Lager =======================

  async listLocations() {
    return (await this.#peek()).locations;
  }

  async createLocation(input = {}) {
    const user = await this.#requireUser();
    const fields = sanitizeLocation(input);
    return this.store.transaction((data) => {
      if (fields.parentId) find(data.locations, fields.parentId, 'Übergeordneter Lagerort');
      const ts = now();
      const location = { id: newId(), ...fields, version: 1, createdAt: ts, updatedAt: ts, updatedBy: userRef(user) };
      data.locations.push(location);
      const path = locationIndex(data.locations).path(location.id);
      this.#log(data, user, { type: 'location', entityId: location.id, entityName: path, action: 'create', text: 'Lagerort angelegt' });
      return location;
    });
  }

  async updateLocation(id, input = {}, expectedVersion) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const location = find(data.locations, id, 'Lagerort');
      checkVersion(location, expectedVersion, 'Dieser Lagerort');
      const fields = sanitizeLocation({ ...location, ...input });
      const idx = locationIndex(data.locations);
      if (fields.parentId) {
        find(data.locations, fields.parentId, 'Übergeordneter Lagerort');
        if (fields.parentId === id || idx.descendants(id).some((d) => d.id === fields.parentId)) {
          throw new ValidationError('Ein Lagerort kann nicht in sich selbst oder einem eigenen Unterort liegen.');
        }
      }
      const beforePath = idx.path(id);
      Object.assign(location, fields);
      touch(location, user);
      const afterPath = locationIndex(data.locations).path(id);
      this.#log(data, user, {
        type: 'location', entityId: id, entityName: afterPath, action: 'update',
        text: beforePath !== afterPath ? `Umbenannt/verschoben: ${beforePath} → ${afterPath}` : 'Lagerort geändert',
      });
      return location;
    });
  }

  /** Nur ohne Unterorte. Geräte darin wandern eine Ebene höher. */
  async deleteLocation(id, expectedVersion) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const location = find(data.locations, id, 'Lagerort');
      checkVersion(location, expectedVersion, 'Dieser Lagerort');
      if (data.locations.some((l) => l.parentId === id)) {
        throw new ValidationError('Bitte zuerst die Unterorte (z. B. Boxen) löschen oder verschieben.');
      }
      const path = locationIndex(data.locations).path(id);
      const moved = data.items.filter((i) => i.locationId === id);
      for (const item of moved) { item.locationId = location.parentId; touch(item, user); }
      data.locations = data.locations.filter((l) => l.id !== id);
      const trashId = this.#toTrash(data, user, 'location', location, { path, movedIds: moved.map((i) => i.id) });
      this.#log(data, user, {
        type: 'location', entityId: id, entityName: path, action: 'delete', relatedIds: moved.map((i) => i.id),
        text: moved.length ? `Lagerort gelöscht, ${moved.length} Geräte eine Ebene höher verschoben` : 'Lagerort gelöscht',
      });
      return { id, movedItems: moved.length, trashId };
    });
  }

  // ======================= Inventar =======================

  async listItems() {
    const { items } = await this.#peek();
    return [...items].sort((a, b) => a.category.localeCompare(b.category, 'de') || a.name.localeCompare(b.name, 'de'));
  }

  async getItem(id) {
    return this.#copy(find((await this.#peek()).items, id, 'Eintrag'));
  }

  async createItem(input) {
    const user = await this.#requireUser();
    const fields = sanitizeItem(input);
    return this.store.transaction((data) => {
      checkPlace(data, fields);
      const ts = now();
      const item = { id: newId(), ...fields, images: [], version: 1, createdAt: ts, updatedAt: ts, updatedBy: userRef(user) };
      data.items.push(item);
      this.#log(data, user, {
        type: 'item', entityId: item.id, entityName: item.name, action: 'create', text: createdText(item, data),
        relatedIds: item.setId ? [item.setId] : [],
      });
      return item;
    });
  }

  async updateItem(id, input, expectedVersion) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const item = find(data.items, id, 'Eintrag');
      checkVersion(item, expectedVersion, 'Dieser Eintrag');
      const fields = sanitizeItem({ ...item, ...input });
      checkPlace(data, fields, id);
      const changes = describeItemChanges(item, fields, data);
      Object.assign(item, fields);
      touch(item, user);
      if (changes) this.#log(data, user, { type: 'item', entityId: id, entityName: item.name, action: 'update', text: changes });
      return item;
    });
  }

  async deleteItem(id, expectedVersion) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const item = find(data.items, id, 'Eintrag');
      checkVersion(item, expectedVersion, 'Dieser Eintrag');
      data.items = data.items.filter((i) => i.id !== id);
      // Teile eines gelöschten Sets bleiben dort, wo das Set lag.
      const contents = data.items.filter((i) => i.setId === id);
      const trashCtx = {
        contents: contents.map((c) => ({ id: c.id, locationId: c.locationId ?? null })),
        articleIds: data.articles.filter((a) => a.itemIds.includes(id)).map((a) => a.id),
      };
      for (const c of contents) { c.setId = null; c.locationId = item.locationId ?? null; touch(c, user); }
      for (const a of data.articles) a.itemIds = a.itemIds.filter((x) => x !== id);
      const trashId = this.#toTrash(data, user, 'item', item, trashCtx);
      this.#log(data, user, {
        type: 'item', entityId: id, entityName: item.name, action: 'delete', relatedIds: contents.map((c) => c.id),
        text: item.kind === 'set'
          ? `Set gelöscht${contents.length ? `, ${contents.length} Teile liegen jetzt direkt am Lagerort des Sets` : ''}`
          : `${KIND_LABEL[item.kind] ?? 'Gerät'} gelöscht`,
      });
      // Die Fotos bleiben, solange das Gerät im Papierkorb liegt. `images` ist
      // deshalb leer (ältere Aufrufer räumen anhand dieser Liste Fotos weg).
      return { id, images: [], movedItems: contents.length, trashId };
    });
  }

  // ---------- Verbrauchsmaterial: Bestand buchen ----------

  /**
   * Bucht Verbrauchsmaterial: `change` (+3 aufgefüllt, −2 entnommen) oder
   * `counted` (gezählter neuer Bestand). Wie beim Abhaken ohne Versionsprüfung,
   * damit zwei Leute gleichzeitig buchen können, ohne sich zu blockieren.
   */
  async adjustStock(itemId, { change, counted, note } = {}) {
    const user = await this.#requireUser();
    const comment = text(note, 'Notiz', { max: 200 });
    return this.store.transaction((data) => {
      const item = find(data.items, itemId, 'Eintrag');
      if (item.kind !== 'verbrauch') throw new ValidationError('Bestand buchen geht nur bei Verbrauchsmaterial.');
      const before = item.quantity;
      let after;
      let verb;
      if (counted !== undefined && counted !== null && counted !== '') {
        after = count(counted, 'Bestand');
        verb = 'Gezählt';
      } else {
        const delta = Number(change);
        if (!Number.isInteger(delta) || delta === 0) throw new ValidationError('Bitte eine Menge angeben (z. B. −2 oder +5).');
        after = before + delta;
        if (after < 0) throw new ValidationError(`Es sind nur noch ${amountText(before, item)} da.`);
        verb = delta < 0 ? 'Entnommen' : 'Aufgefüllt';
      }
      item.quantity = after;
      touch(item, user);
      const diff = after - before;
      this.#log(data, user, {
        type: 'item', entityId: itemId, entityName: item.name, action: 'stock',
        text: `${verb}${diff ? ` ${diff > 0 ? '+' : '−'}${Math.abs(diff)}` : ''}: Bestand ${before} → ${amountText(after, item)}${comment ? `, ${comment}` : ''}`,
      });
      return item;
    });
  }

  // ---------- Sets ----------

  /** Legt vorhandene Einträge in ein Set (sie gehören dann dorthin, wo das Set liegt). */
  async addToSet(setId, itemIds) {
    const user = await this.#requireUser();
    if (!Array.isArray(itemIds) || !itemIds.length) throw new ValidationError('Bitte mindestens ein Gerät auswählen.');
    return this.store.transaction((data) => {
      const set = find(data.items, setId, 'Set');
      if (set.kind !== 'set') throw new ValidationError(`„${set.name}“ ist kein Set.`);
      const ts = now();
      const moved = [];
      for (const id of new Set(itemIds.map(String))) {
        const item = find(data.items, id, 'Eintrag');
        if (item.kind === 'set') throw new ValidationError(`„${item.name}“ ist selbst ein Set und kann nicht in ein anderes Set.`);
        if (item.setId === setId) continue;
        const from = placeIndex(data.items, data.locations).path(item);
        item.setId = setId;
        item.locationId = null;
        touch(item, user, ts);
        this.#log(data, user, {
          type: 'item', entityId: id, entityName: item.name, action: 'update', relatedIds: [setId],
          text: `In Set „${set.name}“ gelegt${from ? ` (vorher: ${from})` : ''}`,
        });
        moved.push(item);
      }
      if (moved.length) {
        this.#log(data, user, {
          type: 'item', entityId: setId, entityName: set.name, action: 'update', relatedIds: moved.map((i) => i.id),
          text: `Hineingelegt: ${moved.map((i) => i.name).join(', ')}`,
        });
      }
      return { set, moved: moved.length };
    });
  }

  // ---------- Fotos ----------
  // Hier stehen nur die Angaben zu den Fotos (id, Größe, wer, wann). Die
  // Bilddateien selbst liegen getrennt: im Browser in IndexedDB, auf dem
  // Server als Dateien. Sie sind deshalb auch nicht in Sicherung/Export.

  async addItemImage(itemId, { id, width, height, size } = {}) {
    const user = await this.#requireUser();
    if (!/^[0-9a-f-]{36}$/.test(String(id ?? ''))) throw new ValidationError('Ungültige Bild-ID.');
    return this.store.transaction((data) => {
      const item = find(data.items, itemId, 'Eintrag');
      item.images ??= [];
      if (item.images.length >= MAX_IMAGES_PER_ITEM) {
        throw new ValidationError(`Höchstens ${MAX_IMAGES_PER_ITEM} Fotos pro Gerät.`);
      }
      const ts = now();
      item.images.push({
        id, width: Number(width) || null, height: Number(height) || null, size: Number(size) || null,
        createdAt: ts, createdBy: userRef(user),
      });
      touch(item, user, ts);
      this.#log(data, user, { type: 'item', entityId: itemId, entityName: item.name, action: 'image', text: 'Foto hinzugefügt' });
      return item;
    });
  }

  async removeItemImage(itemId, imageId) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const item = find(data.items, itemId, 'Eintrag');
      if (!(item.images ?? []).some((img) => img.id === imageId)) throw new NotFoundError('Foto nicht gefunden.');
      item.images = item.images.filter((img) => img.id !== imageId);
      touch(item, user);
      this.#log(data, user, { type: 'item', entityId: itemId, entityName: item.name, action: 'image', text: 'Foto gelöscht' });
      return item;
    });
  }

  // ======================= Veranstaltungen =======================

  /** Neueste/kommende zuerst. */
  async listEvents() {
    return (await this.eventsSnapshot()).events;
  }

  /** Alle Veranstaltungen und die Revision, zu der sie gehören (für den Server). */
  async eventsSnapshot() {
    const { events, revision } = await this.#peek();
    return { revision, events: [...events].sort((a, b) => (b.date || b.createdAt).localeCompare(a.date || a.createdAt)) };
  }

  async getEvent(id) {
    return this.#copy(find((await this.#peek()).events, id, 'Veranstaltung'));
  }

  /** `itemIds` (optional): Geräte, die gleich mit eingeplant werden. */
  async createEvent(input = {}) {
    const user = await this.#requireUser();
    const fields = sanitizeEvent(input);
    return this.store.transaction((data) => {
      const ts = now();
      const items = (input.itemIds ?? []).map((id) => eventItemFrom(find(data.items, id, 'Eintrag'), ts));
      const sessions = sanitizeSessions(input.sessions ?? [], []);
      const event = {
        id: newId(), ...fields, items,
        returnCheck: { completedAt: null, completedBy: null },
        cues: [], live: emptyLive(),
        sessions,
        shifts: sanitizeShifts(input.shifts ?? [], [], undefined, { sessionIds: sessions.map((x) => x.id) }),
        ...(input.micsEnabled ? { mics: { enabled: true, rows: [] } } : {}),
        version: 1, createdAt: ts, updatedAt: ts, updatedBy: userRef(user),
      };
      applySessionDates(event);
      data.events.push(event);
      this.#log(data, user, { type: 'event', entityId: event.id, entityName: event.title, action: 'create', text: 'Veranstaltung angelegt' });
      return event;
    });
  }

  async updateEvent(id, input, expectedVersion) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const event = find(data.events, id, 'Veranstaltung');
      checkVersion(event, expectedVersion, 'Diese Veranstaltung');
      Object.assign(event, sanitizeEvent({ ...event, ...input }));
      const before = shiftsText(event);
      const sessionsBefore = sessionsText(event);
      if (input.sessions !== undefined) event.sessions = sanitizeSessions(input.sessions, event.sessions ?? []);
      const sessionIds = (event.sessions ?? []).map((x) => x.id);
      if (input.shifts !== undefined) event.shifts = sanitizeShifts(input.shifts, event.shifts, undefined, { sessionIds });
      // Fällt ein Termin weg, fallen auch seine Rollen weg.
      else event.shifts = (event.shifts ?? []).filter((x) => !x.sessionId || sessionIds.includes(x.sessionId));
      if (event.live?.sessionId && !sessionIds.includes(event.live.sessionId)) event.live.sessionId = null;
      // Mikrofon-Belegung ein-/ausschalten. Ausschalten blendet nur aus, die Einträge bleiben.
      const micsBefore = Boolean(event.mics?.enabled);
      if (input.micsEnabled !== undefined && Boolean(input.micsEnabled) !== micsBefore) {
        event.mics = { rows: [], ...event.mics, enabled: Boolean(input.micsEnabled) };
      }
      applySessionDates(event);
      touch(event, user);
      const after = shiftsText(event);
      const sessionsAfter = sessionsText(event);
      const text = [
        sessionsBefore !== sessionsAfter ? `Termine: ${sessionsAfter || '–'}` : '',
        before !== after ? `Besetzung: ${after || '–'}` : '',
        micsBefore !== Boolean(event.mics?.enabled) ? `Mikrofon-Belegung ${event.mics.enabled ? 'eingeschaltet' : 'ausgeschaltet'}` : '',
      ].filter(Boolean).join(', ') || 'Details geändert';
      this.#log(data, user, { type: 'event', entityId: id, entityName: event.title, action: 'update', text });
      return event;
    });
  }

  async deleteEvent(id) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const event = find(data.events, id, 'Veranstaltung');
      data.events = data.events.filter((e) => e.id !== id);
      const trashId = this.#toTrash(data, user, 'event', event);
      this.#log(data, user, { type: 'event', entityId: id, entityName: event.title, action: 'delete', text: 'Veranstaltung gelöscht' });
      return { id, trashId };
    });
  }

  // ---------- Team-Besetzung ----------

  /**
   * Trägt sich (oder als Admin: `userId`) für eine Rolle ein.
   * Man darf mehrere Rollen übernehmen (z. B. Licht und Abbau).
   */
  async joinShift(eventId, shiftId, { userId } = {}) {
    const actor = await this.#requireUser();
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      const shift = find(event.shifts ?? [], shiftId, 'Rolle');
      const person = this.#shiftPerson(data, actor, userId);
      // Ohne touch(): Wer gerade die Details bearbeitet, soll keinen
      // Konflikt bekommen, nur weil sich jemand eingetragen hat.
      if (addToShift(shift, person, now())) {
        const who = person.id === actor.id ? '' : ` (eingetragen von ${actor.displayName})`;
        this.#log(data, actor, { type: 'event', entityId: event.id, entityName: event.title, action: 'shift', text: `${person.displayName} ist dabei: ${shift.role}${who}`, relatedIds: [person.id] });
      }
      return event;
    });
  }

  /** Trägt sich (oder als Admin: `userId`) wieder aus. */
  async leaveShift(eventId, shiftId, { userId } = {}) {
    const actor = await this.#requireUser();
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      const shift = find(event.shifts ?? [], shiftId, 'Rolle');
      const person = this.#shiftPerson(data, actor, userId);
      const entry = shift.people.find((p) => p.userId === person.id);
      if (entry) {
        shift.people = shift.people.filter((p) => p !== entry);
        const who = person.id === actor.id ? '' : ` (ausgetragen von ${actor.displayName})`;
        this.#log(data, actor, { type: 'event', entityId: event.id, entityName: event.title, action: 'shift', text: `${entry.name} ist nicht mehr dabei: ${shift.role}${who}`, relatedIds: [person.id] });
      }
      return event;
    });
  }

  /** Vermerkt im Verlauf, dass jemand alle benachrichtigt hat (nur Server). */
  async noteEventNotification(eventId, text) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      this.#log(data, user, { type: 'event', entityId: event.id, entityName: event.title, action: 'notify', text });
      return { ok: true };
    });
  }

  /** Für sich selbst darf jeder, für andere nur Admins. */
  #shiftPerson(data, actor, userId) {
    if (!userId || userId === actor.id) return actor;
    if (actor.role !== 'admin') throw new ForbiddenError('Andere eintragen oder austragen dürfen nur Admins.');
    const person = find(data.users, userId, 'Benutzer');
    if (!person.active) throw new ValidationError(`${person.displayName} ist deaktiviert.`);
    return person;
  }

  /**
   * Legt fest, welche Geräte bei der Veranstaltung dabei sind. Bereits
   * eingeplante Geräte behalten ihre Angaben (Anzahl, Rückkontrolle).
   */
  async setEventItems(id, itemIds, expectedVersion) {
    const user = await this.#requireUser();
    if (!Array.isArray(itemIds)) throw new ValidationError('Bitte eine Liste von Geräten angeben.');
    return this.store.transaction((data) => {
      const event = find(data.events, id, 'Veranstaltung');
      checkVersion(event, expectedVersion, 'Diese Veranstaltung');
      assertReturnCheckOpen(event);
      const ts = now();
      const existing = new Map(event.items.map((e) => [e.itemId, e]));
      const next = [...new Set(itemIds)].map((itemId) => existing.get(itemId) ?? eventItemFrom(find(data.items, itemId, 'Eintrag'), ts));
      const added = next.filter((e) => !existing.has(e.itemId));
      const removed = event.items.filter((e) => !next.includes(e));
      event.items = next;
      touch(event, user, ts);
      const parts = [
        added.length ? `hinzugefügt: ${added.map((e) => e.name).join(', ')}` : '',
        removed.length ? `entfernt: ${removed.map((e) => e.name).join(', ')}` : '',
      ].filter(Boolean);
      if (parts.length) {
        this.#log(data, user, {
          type: 'event', entityId: id, entityName: event.title, action: 'items',
          relatedIds: [...added, ...removed].map((e) => e.itemId), text: `Geräteliste – ${parts.join('; ')}`,
        });
      }
      return event;
    });
  }

  /**
   * Ändert EIN Gerät einer Veranstaltung: geplante Anzahl (`quantity`) oder
   * Rückkontrolle (`status`, `returned`, `note`). Absichtlich ohne
   * Versionsprüfung der ganzen Veranstaltung: So können mehrere Leute
   * gleichzeitig verschiedene Geräte abhaken, ohne sich zu blockieren.
   */
  async updateEventItem(eventId, itemId, { quantity, status, returned, note } = {}) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      assertReturnCheckOpen(event);
      const entry = event.items.find((e) => e.itemId === itemId);
      if (!entry) throw new NotFoundError('Gerät gehört nicht zu dieser Veranstaltung.');
      const before = { ...entry };
      const consumable = entry.kind === 'verbrauch';
      if (quantity !== undefined) entry.quantity = count(quantity, 'Anzahl');
      if (status !== undefined) {
        if (!RETURN_STATUSES.includes(status)) throw new ValidationError(`Unbekannter Status: ${status}`);
        entry.status = status;
        if (status === 'vorhanden' && returned === undefined) entry.returned = entry.quantity;
        if (status === 'offen' && returned === undefined) entry.returned = null;
      }
      if (returned !== undefined) {
        entry.returned = returned === null || returned === '' ? null : count(returned, 'Zurück');
        if (consumable && entry.returned !== null && entry.returned > entry.quantity) {
          throw new ValidationError(`Es wurden nur ${amountText(entry.quantity, entry)} mitgenommen.`);
        }
        if (entry.returned !== null && status === undefined) {
          // Verbrauchsmaterial, das nicht zurückkommt, ist verbraucht – nicht „fehlt“.
          entry.status = consumable || entry.returned >= entry.quantity ? 'vorhanden' : 'fehlt';
        } else if (entry.returned === null && status === undefined && consumable) {
          entry.status = 'offen';
        }
      }
      if (note !== undefined) entry.note = text(note, 'Notiz', { max: 500 });
      entry.updatedAt = now();
      if (entry.status !== before.status || entry.returned !== before.returned) {
        entry.checkedBy = entry.status === 'offen' ? null : userRef(user);
      }
      touch(event, user, entry.updatedAt);

      const parts = [];
      if (entry.quantity !== before.quantity) parts.push(`Anzahl ${before.quantity} → ${entry.quantity}`);
      if (consumable && entry.returned !== null && (entry.returned !== before.returned || entry.status !== before.status)) {
        parts.push(`${entry.returned} von ${amountText(entry.quantity, entry)} zurück, ${entry.quantity - entry.returned} verbraucht`);
      } else {
        if (entry.status !== before.status) parts.push(`als „${RETURN_STATUS_LABEL[entry.status]}“ markiert`);
        if (entry.returned !== before.returned && entry.returned !== null) parts.push(`${entry.returned} von ${entry.quantity} zurück`);
      }
      if (entry.note !== before.note) parts.push(entry.note ? `Notiz: ${entry.note}` : 'Notiz entfernt');
      if (parts.length) {
        this.#log(data, user, {
          type: 'event', entityId: eventId, entityName: event.title, action: 'check', relatedIds: [itemId],
          text: `${entry.name}: ${parts.join(', ')}`,
        });
      }
      return event;
    });
  }

  /**
   * Hakt ein ganzes Set auf einmal ab: das Case selbst und alle seine Teile,
   * die noch offen sind, werden „vorhanden“. Schon markierte Teile (z. B. ein
   * fehlendes Mikro) bleiben, wie sie sind.
   */
  async checkEventSet(eventId, setId) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      assertReturnCheckOpen(event);
      const setEntry = event.items.find((e) => e.itemId === setId);
      if (!setEntry) throw new NotFoundError('Dieses Set gehört nicht zu dieser Veranstaltung.');
      const open = event.items.filter((e) => (e.itemId === setId || e.setId === setId) && e.status === 'offen');
      if (!open.length) return event;
      const ts = now();
      for (const e of open) { e.status = 'vorhanden'; e.returned = e.quantity; e.checkedBy = userRef(user); e.updatedAt = ts; }
      touch(event, user, ts);
      this.#log(data, user, {
        type: 'event', entityId: eventId, entityName: event.title, action: 'check', relatedIds: open.map((e) => e.itemId),
        text: `${setEntry.name}: ${open.length === 1 ? '1 Teil' : `${open.length} Teile`} auf einmal als „Vorhanden“ markiert`,
      });
      return event;
    });
  }

  /**
   * Schließt die Rückkontrolle ab. Noch offene Geräte werden – wenn gewünscht –
   * als „fehlt“ markiert. Beschädigte Geräte können direkt im Inventar auf
   * „defekt“ gesetzt werden. Verbrauchtes Material (mitgenommen − zurück) wird
   * vom Bestand abgebucht; nach erneutem Öffnen und Abschließen nur die Differenz.
   */
  async completeReturnCheck(eventId, { markOpenAsMissing = false, markDamagedAsDefect = false, bookConsumption = true } = {}) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      if (event.returnCheck.completedAt) return event;
      if (!event.items.length) throw new ValidationError('Bei dieser Veranstaltung sind noch keine Geräte eingeplant.');
      const open = event.items.filter((e) => e.status === 'offen');
      if (open.length && !markOpenAsMissing) {
        throw new ValidationError(`Es sind noch ${open.length} Geräte nicht abgehakt.`);
      }
      const ts = now();
      for (const e of open) { e.status = 'fehlt'; e.returned = e.returned ?? 0; e.updatedAt = ts; e.checkedBy = userRef(user); }
      if (markDamagedAsDefect) {
        for (const e of event.items.filter((x) => x.status === 'beschaedigt')) {
          const item = data.items.find((i) => i.id === e.itemId);
          if (item && item.condition === 'ok') {
            item.condition = 'defekt';
            item.notes = [item.notes, `Beschädigt bei „${event.title}“${event.date ? ` (${event.date})` : ''}${e.note ? `: ${e.note}` : ''}`]
              .filter(Boolean).join('\n');
            touch(item, user, ts);
            this.#log(data, user, { type: 'item', entityId: item.id, entityName: item.name, action: 'update', text: `Zustand: In Ordnung → Defekt (bei „${event.title}“)` });
          }
        }
      }
      let booked = 0;
      if (bookConsumption) {
        for (const e of event.items.filter((x) => x.kind === 'verbrauch')) {
          const used = Math.max(0, e.quantity - (e.returned ?? 0));
          const delta = used - (e.booked ?? 0);
          const item = data.items.find((i) => i.id === e.itemId && i.kind === 'verbrauch');
          if (!delta || !item) continue;
          const before = item.quantity;
          item.quantity = Math.max(0, before - delta);
          e.booked = used;
          touch(item, user, ts);
          booked += 1;
          this.#log(data, user, {
            type: 'item', entityId: item.id, entityName: item.name, action: 'stock', relatedIds: [eventId],
            text: `${delta > 0 ? 'Verbraucht' : 'Korrektur'} bei „${event.title}“: ${delta > 0 ? '−' : '+'}${Math.abs(delta)}, Bestand ${before} → ${amountText(item.quantity, item)}`,
          });
        }
      }
      event.returnCheck = { completedAt: ts, completedBy: userRef(user) };
      touch(event, user, ts);
      const s = summarizeReturnCheck(event);
      this.#log(data, user, {
        type: 'event', entityId: eventId, entityName: event.title, action: 'complete',
        relatedIds: event.items.filter((e) => e.status !== 'vorhanden').map((e) => e.itemId),
        text: `Rückkontrolle abgeschlossen: ${s.vorhanden} vorhanden, ${s.fehlt} fehlt, ${s.beschaedigt} beschädigt${open.length ? ` (${open.length} offene als fehlend markiert)` : ''}${booked ? `, Verbrauch von ${booked} Material${booked === 1 ? '' : 'ien'} abgebucht` : ''}`,
      });
      return event;
    });
  }

  /** Rückkontrolle wieder öffnen, z. B. wenn ein fehlendes Kabel doch auftaucht. */
  async reopenReturnCheck(eventId) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      event.returnCheck = { completedAt: null, completedBy: null };
      touch(event, user);
      this.#log(data, user, { type: 'event', entityId: eventId, entityName: event.title, action: 'reopen', text: 'Rückkontrolle wieder geöffnet' });
      return event;
    });
  }

  // ======================= Live-Script =======================
  //
  // Die Cues haben jeweils eine eigene `version`: So können z. B. die Licht-
  // und die Ton-Leute gleichzeitig ihre Anweisungen in verschiedene Cues
  // eintragen, ohne sich gegenseitig zu blockieren. Die Veranstaltung selbst
  // (Titel, Datum …) behält dabei ihre Version.

  #cueLog(data, user, event, text) {
    this.#log(data, user, { type: 'event', entityId: event.id, entityName: event.title, action: 'script', text });
  }

  /** Neuer Baustein am Ende oder hinter `afterId`. Liefert die Veranstaltung. */
  async addCue(eventId, input = {}, { afterId } = {}) {
    const user = await this.#requireUser();
    const fields = cueFields(input);
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      if (event.cues.length >= MAX_CUES) throw new ValidationError(`Höchstens ${MAX_CUES} Bausteine pro Live-Script.`);
      const ts = now();
      const cue = { id: newId(), ...fields, version: 1, createdAt: ts, updatedAt: ts, updatedBy: userRef(user) };
      const at = afterId ? event.cues.findIndex((c) => c.id === afterId) : -1;
      event.cues.splice(at < 0 ? event.cues.length : at + 1, 0, cue);
      this.#cueLog(data, user, event, `Live-Script: „${cue.title}“ hinzugefügt`);
      return event;
    });
  }

  async updateCue(eventId, cueId, input = {}, expectedVersion) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      const cue = find(event.cues, cueId, 'Baustein');
      checkVersion(cue, expectedVersion, 'Dieser Baustein');
      const merged = { ...cue, ...input };
      // Neue Dauer ohne Sekunden-Feld (z. B. „5“ oder „3:42“ aus dem Dialog): die alte sekundengenaue gilt nicht mehr.
      if ('duration' in input && !('durationSec' in input)) delete merged.durationSec;
      Object.assign(cue, cueFields(merged, cue.lines));
      touch(cue, user);
      this.#cueLog(data, user, event, `Live-Script: „${cue.title}“ geändert`);
      return event;
    });
  }

  async deleteCue(eventId, cueId) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      const index = event.cues.findIndex((c) => c.id === cueId);
      if (index < 0) throw new NotFoundError('Baustein nicht gefunden.');
      const [cue] = event.cues.splice(index, 1);
      this.#toTrash(data, user, 'cue', cue, { eventId, eventTitle: event.title, index });
      // Steht die Regie gerade auf diesem Cue, geht es mit dem nächsten weiter.
      if (event.live.cueId === cueId) {
        const next = event.cues[index] ?? event.cues[index - 1] ?? null;
        event.live.cueId = next?.id ?? null;
        if (!next) Object.assign(event.live, emptyLive(), { seq: event.live.seq + 1 });
      }
      this.#cueLog(data, user, event, `Live-Script: „${cue.title}“ gelöscht`);
      return event;
    });
  }

  /**
   * Schiebt einen Baustein an eine neue Stelle. `to` ist entweder die Nummer
   * (0 = ganz oben) oder { beforeId, withSection }: vor diesen Baustein, ohne
   * `beforeId` ans Ende. `withSection`: ein Akt nimmt alle seine Bausteine mit.
   */
  async moveCue(eventId, cueId, to) {
    if (to && typeof to === 'object') return this.#moveCueBefore(eventId, cueId, to);
    const toIndex = to;
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      const from = event.cues.findIndex((c) => c.id === cueId);
      if (from < 0) throw new NotFoundError('Baustein nicht gefunden.');
      const index = Math.max(0, Math.min(event.cues.length - 1, Number.parseInt(toIndex, 10) || 0));
      if (index === from) return event;
      const [cue] = event.cues.splice(from, 1);
      event.cues.splice(index, 0, cue);
      this.#cueLog(data, user, event, `Live-Script: „${cue.title}“ verschoben (${from + 1} → ${index + 1})`);
      return event;
    });
  }

  async #moveCueBefore(eventId, cueId, { beforeId = null, withSection = false }) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      const { cues } = event;
      const from = cues.findIndex((c) => c.id === cueId);
      if (from < 0) throw new NotFoundError('Baustein nicht gefunden.');
      let end = from + 1;
      if (withSection && isSection(cues[from])) while (end < cues.length && !isSection(cues[end])) end += 1;
      const target = beforeId ? cues.findIndex((c) => c.id === beforeId) : cues.length;
      if (target < 0) throw new NotFoundError('Der Ablauf wurde gerade geändert. Bitte noch einmal verschieben.');
      if (target >= from && target <= end) return event; // bleibt, wo es ist
      const moved = cues.splice(from, end - from);
      const index = target > from ? target - moved.length : target;
      cues.splice(index, 0, ...moved);
      const more = moved.length - 1;
      this.#cueLog(data, user, event, `Live-Script: „${moved[0].title}“${more ? ` mit ${more} ${more === 1 ? 'Baustein' : 'Bausteinen'}` : ''} verschoben (${from + 1} → ${index + 1})`);
      return event;
    });
  }

  /** Kopie direkt dahinter, z. B. für mehrere gleiche Umbauten. */
  async duplicateCue(eventId, cueId) {
    const event = await this.getEvent(eventId);
    const cue = find(event.cues, cueId, 'Baustein');
    return this.addCue(eventId, copyOfCue(cue), { afterId: cueId });
  }

  /** Übernimmt alle Bausteine einer anderen Veranstaltung (hinten angehängt). */
  async copyScript(eventId, fromEventId) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      const source = find(data.events, fromEventId, 'Veranstaltung');
      if (source.id === event.id) throw new ValidationError('Bitte eine andere Veranstaltung wählen.');
      if (!source.cues?.length) throw new ValidationError(`„${source.title}“ hat noch kein Live-Script.`);
      if (event.cues.length + source.cues.length > MAX_CUES) throw new ValidationError(`Höchstens ${MAX_CUES} Bausteine pro Live-Script.`);
      const ts = now();
      for (const c of source.cues) {
        const fields = cueFields(copyOfCue(c));
        event.cues.push({ id: newId(), ...fields, version: 1, createdAt: ts, updatedAt: ts, updatedBy: userRef(user) });
      }
      this.#cueLog(data, user, event, `Live-Script: ${source.cues.length} Bausteine aus „${source.title}“ übernommen`);
      return event;
    });
  }

  /** Der Ablauf im Austauschformat (shared/ablauf.js). Lesen darf jeder, der die Veranstaltung sieht. */
  async exportScript(eventId) {
    return exportAblauf(await this.getEvent(eventId), { ts: now() });
  }

  /**
   * Liest einen Ablauf ein (Austauschformat als Objekt, JSON- oder Ablauf-Text).
   *   mode 'append'  – hinten anhängen (Standard)
   *   mode 'replace' – den bisherigen Ablauf ersetzen. Bausteine mit der id
   *                    eines vorhandenen bleiben derselbe Baustein (Export →
   *                    bearbeiten → Import), so bleibt auch die Stelle der Regie.
   * Alles oder nichts: Ist ein Baustein fehlerhaft, ändert sich nichts.
   * Liefert { event, imported, warnings }.
   */
  async importScript(eventId, input, { mode = 'append', fileName = '' } = {}) {
    const user = await this.#requireUser();
    if (!['append', 'replace'].includes(mode)) throw new ValidationError(`Unbekannte Art zu importieren: ${mode}`);
    let parsed;
    try { parsed = readAblauf(input); } catch (err) { throw err.status === 400 ? new ValidationError(err.message) : err; }
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      const replace = mode === 'replace';
      if (replace && liveState(event).status === 'running') {
        throw new ValidationError('Während das Live-Script läuft, kann der Ablauf nicht ersetzt werden. Bitte erst beenden – oder hinten anhängen.');
      }
      const keep = replace ? event.cues : [];
      if ((replace ? 0 : event.cues.length) + parsed.cues.length > MAX_CUES) throw new ValidationError(`Höchstens ${MAX_CUES} Bausteine pro Live-Script.`);
      const ts = now();
      const used = new Set();
      const cues = parsed.cues.map((raw) => {
        const old = raw.id && !used.has(raw.id) ? keep.find((c) => c.id === raw.id) : null;
        if (old) {
          used.add(old.id);
          const fields = cueFields(raw, old.lines);
          const changed = JSON.stringify(cueToExchange({ ...old, ...fields }, { withIds: false })) !== JSON.stringify(cueToExchange(old, { withIds: false }));
          if (!changed) return old;
          return { ...old, ...fields, version: (old.version ?? 1) + 1, updatedAt: ts, updatedBy: userRef(user) };
        }
        const strip = ({ id, ...rest }) => rest;
        const fields = cueFields({ ...raw, blocks: raw.blocks.map(strip), lines: raw.lines.map(strip) });
        return { id: newId(), ...fields, version: 1, createdAt: ts, updatedAt: ts, updatedBy: userRef(user) };
      });
      event.cues = replace ? cues : [...event.cues, ...cues];
      if (replace && event.live.cueId && !event.cues.some((c) => c.id === event.live.cueId)) {
        Object.assign(event.live, emptyLive(), { seq: (event.live.seq ?? 0) + 1, sessionId: event.live.sessionId ?? null });
      }
      const from = fileName ? ` aus „${String(fileName).slice(0, 80)}“` : '';
      this.#cueLog(data, user, event, `Live-Script: ${cues.length} Bausteine${from} ${replace ? 'importiert (Ablauf ersetzt)' : 'importiert (angehängt)'}`);
      return { event, imported: cues.length, warnings: parsed.warnings };
    });
  }

  /**
   * Die Regie schaltet: { action: start|next|prev|goto|stop|reset|timer|…, cueId, from }.
   * Liefert { id, live }. Nur Start, Ende und Zurücksetzen kommen in den
   * Verlauf – sonst stünde dort jeder einzelne Klick.
   */
  async liveControl(eventId, input = {}) {
    const user = await this.#requireRegie();
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      const before = liveState(event).status;
      let live;
      try {
        live = applyLiveAction(event, input, { ts: now(), by: userRef(user) });
      } catch (err) {
        if (err.stale) throw new ConflictError(err.message, { id: event.id, live: event.live });
        throw err.status === 400 ? new ValidationError(err.message) : err;
      }
      const after = live.status;
      // Mehrere Shows: Für welche läuft das Live-Script? Die Regie kann sie
      // wählen (`sessionId`), sonst nimmt die App die laufende/nächste Show.
      const shows = (event.sessions ?? []).filter((x) => x.type === 'show');
      if (input.sessionId !== undefined) {
        if (input.sessionId && !shows.some((x) => x.id === input.sessionId)) throw new ValidationError('Diese Show gibt es nicht (mehr).');
        live.sessionId = input.sessionId || null;
      }
      const ts = live.updatedAt;
      if (after === 'running' && before !== 'running') {
        const [date, time] = localNow(ts);
        live.sessionId ??= showFor(event, date, time)?.id ?? null;
        const show = shows.find((x) => x.id === live.sessionId);
        if (show) show.liveAt = ts;
      }
      recordRun(event, event.live, live, { action: input.action, ts });
      event.live = live;
      if (before !== after || input.action === 'reset') {
        const show = shows.find((x) => x.id === live.sessionId);
        const text = (after === 'running' ? 'Live-Script gestartet' : after === 'ended' ? 'Live-Script beendet' : 'Live-Script zurückgesetzt')
          + (show && after !== 'off' ? ` (${sessionText(event, show)})` : '');
        this.#cueLog(data, user, event, text);
      }
      // Für die anderen Geräte: Hat sich nur `live` geändert (full: false), setzen sie es
      // direkt ein und müssen nichts nachladen (js/storage/remote-service.js).
      return { id: event.id, live, revision: (data.revision ?? 0) + 1, full: before !== after || input.action === 'reset' };
    });
  }

  /** Vor dem Start: Ein Team meldet sich bereit (oder nimmt es zurück). Darf jeder, der mitarbeitet. */
  async setReady(eventId, { team, ready = true } = {}) {
    const user = await this.#requireUser();
    const [name] = labels([team], 'Team');
    if (!name) throw new ValidationError('Bitte ein Team angeben.');
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      if (liveState(event).status !== 'off') throw new ConflictError('Das Live-Script läuft schon.', { id: event.id, live: event.live });
      const others = (event.live.ready ?? []).filter((r) => r.team.toLowerCase() !== name.toLowerCase());
      if (others.length >= 30) throw new ValidationError('Zu viele Teams.');
      event.live = { ...event.live, ready: ready ? [...others, { team: name, at: now(), by: userRef(user) }] : others };
      return { id: event.id, live: event.live, revision: (data.revision ?? 0) + 1, full: false };
    });
  }

  /** Übernimmt gemessene Zeiten aus einem Lauf als Dauer in den Ablauf (shared/runs.js). */
  async applyRunTimes(eventId, { runId, cueIds } = {}) {
    const user = await this.#requireUser();
    if (!Array.isArray(cueIds) || !cueIds.length) throw new ValidationError('Bitte mindestens einen Baustein auswählen.');
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      if (liveState(event).status === 'running') throw new ValidationError('Während die Show läuft, bleiben die Zeiten, wie sie sind. Bitte erst beenden.');
      const run = (event.runs ?? []).find((r) => r.id === runId);
      if (!run) throw new NotFoundError('Diesen Lauf gibt es nicht mehr.');
      let count = 0;
      for (const { cueId, sec } of runTimes(run)) {
        const cue = cueIds.includes(cueId) && event.cues.find((c) => c.id === cueId);
        if (!cue) continue;
        Object.assign(cue, cueFields({ ...cue, durationSec: sec }, cue.lines));
        touch(cue, user);
        count += 1;
      }
      if (!count) throw new ValidationError('Für diese Bausteine gibt es in dem Lauf keine Zeiten.');
      this.#cueLog(data, user, event, `Live-Script: echte Zeiten für ${count === 1 ? 'einen Baustein' : `${count} Bausteine`} übernommen`);
      return event;
    });
  }

  // ======================= Kanalbelegung =======================
  //
  // Pro Veranstaltung eine Tabelle je Gerät (Mischpult, Stagebox …): welcher
  // Ein- und Ausgang wofür benutzt wird. Siehe shared/patch.js.
  // Einzelne Kanäle werden ohne Versionsprüfung gespeichert (nur die
  // geänderte Spalte), damit mehrere Leute gleichzeitig eintragen können.
  // Name und Anzahl der Anschlüsse eines Geräts haben eine eigene `version`.

  /** Welche Geräte eine neue Kanalbelegung bekommt. Lesen darf jeder. */
  async getPatchDefaults() {
    return patchDefaults(await this.store.read());
  }

  /** Standard-Geräte ändern (z. B. „Stagebox: 16 Eingänge, 8 Ausgänge“). Nur Admins. */
  async setPatchDefaults(devices) {
    const user = await this.#requireAdmin();
    const list = sanitizePatchDefaults(devices);
    return this.store.transaction((data) => {
      data.patchDefaults = list;
      this.#log(data, user, {
        type: 'settings', entityId: null, entityName: 'Kanalbelegung', action: 'update',
        text: `Standard-Geräte: ${list.map((d) => `${d.name} (${d.inputs} ein / ${d.outputs} aus)`).join(', ') || 'keine'}`,
      });
      return list;
    });
  }

  #patchOf(event) {
    event.patch ??= { devices: [] };
    event.patch.devices ??= [];
    return event.patch;
  }

  #newDevice(fields, user, ts, channels = []) {
    return { id: newId(), ...fields, channels, version: 1, createdAt: ts, updatedAt: ts, updatedBy: userRef(user) };
  }

  #patchLog(data, user, event, text) {
    this.#log(data, user, { type: 'event', entityId: event.id, entityName: event.title, action: 'patch', text });
  }

  /**
   * Legt die Kanalbelegung an: mit den ausgewählten Geräten (`devices`, z. B.
   * [{ model: 'sq5' }, { name: 'Stagebox', kind: 'stagebox', inputs: 20, outputs: 20 }]),
   * ohne Auswahl mit den Standard-Geräten, oder als Kopie einer anderen
   * Veranstaltung (`fromEventId`, mit allen Einträgen). Liefert die Veranstaltung.
   */
  async createPatch(eventId, { fromEventId, devices: chosen } = {}) {
    const user = await this.#requireUser();
    if (chosen != null && !Array.isArray(chosen)) throw new ValidationError('Bitte eine Liste von Geräten angeben.');
    if (chosen && !chosen.length && !fromEventId) throw new ValidationError('Bitte mindestens ein Gerät auswählen.');
    if (chosen && chosen.length > MAX_PATCH_DEVICES) throw new ValidationError(`Höchstens ${MAX_PATCH_DEVICES} Geräte pro Kanalbelegung.`);
    const chosenFields = chosen?.length ? chosen.map((d) => deviceFields(d)) : null;
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      const patch = this.#patchOf(event);
      if (patch.devices.length) throw new ValidationError('Diese Veranstaltung hat schon eine Kanalbelegung.');
      const ts = now();
      if (fromEventId) {
        const source = find(data.events, fromEventId, 'Veranstaltung');
        if (source.id === event.id) throw new ValidationError('Bitte eine andere Veranstaltung wählen.');
        const devices = source.patch?.devices ?? [];
        if (!devices.length) throw new ValidationError(`„${source.title}“ hat noch keine Kanalbelegung.`);
        patch.devices = devices.map((d) => this.#newDevice(deviceFields(d), user, ts,
          d.channels.filter(channelUsed).map((c) => ({ ...channelContent(c), updatedAt: ts, updatedBy: userRef(user) }))));
        this.#patchLog(data, user, event, `Kanalbelegung aus „${source.title}“ übernommen`);
      } else if (chosenFields) {
        patch.devices = chosenFields.map((d) => this.#newDevice(d, user, ts));
        this.#patchLog(data, user, event, `Kanalbelegung angelegt (${chosenFields.map((d) => d.name).join(', ')})`);
      } else {
        const defaults = patchDefaults(data);
        if (!defaults.length) throw new ValidationError('In den Einstellungen sind keine Geräte für die Kanalbelegung eingetragen.');
        patch.devices = defaults.map((d) => this.#newDevice(deviceFields(d), user, ts));
        this.#patchLog(data, user, event, 'Kanalbelegung angelegt');
      }
      return event;
    });
  }

  /** Weiteres Gerät, z. B. eine zweite Stagebox oder ein In-Ear-Rack. */
  async addPatchDevice(eventId, input = {}) {
    const user = await this.#requireUser();
    const fields = deviceFields(input);
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      const patch = this.#patchOf(event);
      if (patch.devices.length >= MAX_PATCH_DEVICES) throw new ValidationError(`Höchstens ${MAX_PATCH_DEVICES} Geräte pro Kanalbelegung.`);
      patch.devices.push(this.#newDevice(fields, user, now()));
      this.#patchLog(data, user, event, `Kanalbelegung: Gerät „${fields.name}“ hinzugefügt`);
      return event;
    });
  }

  /** Name oder Anzahl der Ein-/Ausgänge ändern. */
  async updatePatchDevice(eventId, deviceId, input = {}, expectedVersion) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      const device = find(this.#patchOf(event).devices, deviceId, 'Gerät');
      checkVersion(device, expectedVersion, 'Dieses Gerät');
      const before = `${device.inputs}/${device.outputs}`;
      Object.assign(device, deviceFields({ ...device, ...input }));
      touch(device, user);
      const counts = before !== `${device.inputs}/${device.outputs}` ? ` (${device.inputs} ein / ${device.outputs} aus)` : '';
      this.#patchLog(data, user, event, `Kanalbelegung: Gerät „${device.name}“ geändert${counts}`);
      return event;
    });
  }

  async deletePatchDevice(eventId, deviceId) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      const patch = this.#patchOf(event);
      const device = find(patch.devices, deviceId, 'Gerät');
      this.#toTrash(data, user, 'patchDevice', device, { eventId, eventTitle: event.title, index: patch.devices.indexOf(device) });
      patch.devices = patch.devices.filter((d) => d.id !== deviceId);
      this.#patchLog(data, user, event, `Kanalbelegung: Gerät „${device.name}“ entfernt`);
      return event;
    });
  }

  /**
   * Trägt bei einem Kanal etwas ein: dir = 'in' | 'out', n = 1 …
   * `input` enthält nur die geänderten Felder (label, device, itemId, phantom, note).
   * Ein ganz leerer Kanal wird entfernt. Liefert die Veranstaltung.
   */
  async setPatchChannel(eventId, deviceId, dir, n, input = {}) {
    const user = await this.#requireUser();
    checkDirection(dir);
    const number = checkChannelNumber(n);
    const fields = channelPatch(input);
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      const device = find(this.#patchOf(event).devices, deviceId, 'Gerät');
      if (fields.itemId && !data.items.some((i) => i.id === fields.itemId)) throw new NotFoundError('Eintrag im Inventar nicht gefunden.');
      const index = device.channels.findIndex((c) => c.dir === dir && c.n === number);
      const channel = { ...emptyChannel(dir, number), ...device.channels[index], ...fields, updatedAt: now(), updatedBy: userRef(user) };
      if (index >= 0) device.channels.splice(index, 1);
      if (channelUsed(channel)) {
        device.channels.push(channel);
        device.channels.sort((a, b) => a.dir.localeCompare(b.dir) || a.n - b.n);
      }
      return event;
    });
  }

  // ======================= Mikrofon-Belegung =======================
  //
  // Wer trägt welches Mikrofon? Eine Tabelle pro Veranstaltung, die man beim
  // Anlegen oder Bearbeiten einschaltet (micsEnabled). Siehe shared/mics.js.
  // Felder einer Zeile werden ohne Versionsprüfung gespeichert (nur das
  // geänderte Feld), damit mehrere Leute gleichzeitig eintragen können.

  #micsOf(event) {
    event.mics ??= { enabled: true, rows: [] };
    event.mics.rows ??= [];
    return event.mics;
  }

  #micLog(data, user, event, text) {
    this.#log(data, user, { type: 'event', entityId: event.id, entityName: event.title, action: 'mics', text });
  }

  #checkMicItem(data, fields) {
    if (fields.itemId && !data.items.some((i) => i.id === fields.itemId)) throw new NotFoundError('Eintrag im Inventar nicht gefunden.');
  }

  /**
   * Fügt Zeilen hinzu, z. B. [{ mic: 'Headset 1' }, { mic: 'Headset 2' }] oder
   * eine leere Zeile ([{}]). Schaltet die Seite ein, falls sie aus war.
   * `afterId`: hinter dieser Zeile einfügen (sonst ans Ende). Liefert die Veranstaltung.
   */
  async addMicRows(eventId, list = [{}], { afterId } = {}) {
    const user = await this.#requireUser();
    if (!Array.isArray(list) || !list.length) throw new ValidationError('Bitte mindestens eine Zeile angeben.');
    const clean = list.map((r) => micFields(r ?? {}));
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      const mics = this.#micsOf(event);
      if (mics.rows.length + clean.length > MAX_MIC_ROWS) throw new ValidationError(`Höchstens ${MAX_MIC_ROWS} Zeilen pro Mikrofon-Belegung.`);
      for (const f of clean) this.#checkMicItem(data, f);
      const ts = now();
      const rows = clean.map((f) => newMicRow(newId(), f, { updatedAt: ts, updatedBy: userRef(user) }));
      const at = afterId ? mics.rows.findIndex((r) => r.id === afterId) : -1;
      mics.rows.splice(at >= 0 ? at + 1 : mics.rows.length, 0, ...rows);
      mics.enabled = true;
      const names = rows.map((r) => r.mic).filter(Boolean);
      this.#micLog(data, user, event, names.length ? `Mikrofone: ${names.join(', ')} hinzugefügt` : 'Mikrofone: Zeile hinzugefügt');
      return event;
    });
  }

  /** Ändert Felder einer Zeile (mic, channel, person, role, scenes, note, itemId). */
  async updateMicRow(eventId, rowId, input = {}) {
    const user = await this.#requireUser();
    const fields = micFields(input);
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      const row = find(this.#micsOf(event).rows, rowId, 'Zeile');
      this.#checkMicItem(data, fields);
      Object.assign(row, fields, { updatedAt: now(), updatedBy: userRef(user) });
      return event;
    });
  }

  async deleteMicRow(eventId, rowId) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      const mics = this.#micsOf(event);
      const row = find(mics.rows, rowId, 'Zeile');
      mics.rows = mics.rows.filter((r) => r.id !== rowId);
      if (micRowUsed(row)) this.#micLog(data, user, event, `Mikrofone: ${[row.mic, row.person || row.role].filter(Boolean).join(' – ') || 'Zeile'} entfernt`);
      return event;
    });
  }

  /** Zeile an eine andere Stelle schieben (0 = ganz oben). */
  async moveMicRow(eventId, rowId, toIndex) {
    await this.#requireUser();
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      const mics = this.#micsOf(event);
      const from = mics.rows.findIndex((r) => r.id === rowId);
      if (from < 0) throw new NotFoundError('Zeile nicht gefunden.');
      const [row] = mics.rows.splice(from, 1);
      mics.rows.splice(Math.max(0, Math.min(mics.rows.length, Number(toIndex) || 0)), 0, row);
      return event;
    });
  }

  /**
   * Übernimmt die Mikrofone einer anderen Veranstaltung (Name, Kanal, Notiz,
   * Verknüpfung). Mit `withPeople` auch Person, Rolle und Szenen.
   */
  async copyMics(eventId, fromEventId, { withPeople = false } = {}) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      const source = find(data.events, fromEventId, 'Veranstaltung');
      if (source.id === event.id) throw new ValidationError('Bitte eine andere Veranstaltung wählen.');
      const from = (source.mics?.rows ?? []).filter(micRowUsed);
      if (!from.length) throw new ValidationError(`„${source.title}“ hat noch keine Mikrofon-Belegung.`);
      const mics = this.#micsOf(event);
      if (mics.rows.length + from.length > MAX_MIC_ROWS) throw new ValidationError(`Höchstens ${MAX_MIC_ROWS} Zeilen pro Mikrofon-Belegung.`);
      const ts = now();
      const known = new Set(data.items.map((i) => i.id));
      // Geteilte Mikrofone ohne Personen nur einmal übernehmen.
      const seen = new Set();
      for (const r of from) {
        const key = r.mic.trim().toLowerCase();
        if (!withPeople && key && seen.has(key)) continue;
        seen.add(key);
        mics.rows.push(newMicRow(newId(), {
          mic: r.mic, channel: r.channel, note: r.note, itemId: known.has(r.itemId) ? r.itemId : null,
          ...(withPeople ? { person: r.person, role: r.role, scenes: r.scenes } : {}),
        }, { updatedAt: ts, updatedBy: userRef(user) }));
      }
      mics.enabled = true;
      this.#micLog(data, user, event, `Mikrofone aus „${source.title}“ übernommen${withPeople ? ' (mit Personen)' : ''}`);
      return event;
    });
  }

  // ======================= Orte & Bühnenpläne =======================
  //
  // Orte (data.venues) sind Vorlagen: Größe und feste Dinge (Bühne, Wände,
  // Steckdosen …). Pläne hängen an einer Veranstaltung (event.stage.plans)
  // und legen ihre Elemente über einen Ort oder auf eine freie Fläche.
  // Siehe shared/stage.js.
  // Elemente werden ohne Versionsprüfung gespeichert (nur die geänderten
  // Felder), damit mehrere Leute gleichzeitig am Plan arbeiten können.
  // Name/Größe von Ort und Plan haben eine eigene `version`.

  /** Orte nach Name. Lesen darf jeder. */
  async listVenues() {
    const { venues } = await this.#peek();
    return [...venues].sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
  }

  async getVenue(id) {
    return find((await this.store.read()).venues, id, 'Ort');
  }

  /** Neuer Ort; `preset` (siehe VENUE_PRESETS) oder `fromVenueId` (Kopie). */
  async createVenue(input = {}) {
    const user = await this.#requireUser();
    const fields = venueFields(input);
    return this.store.transaction((data) => {
      if (data.venues.length >= MAX_VENUES) throw new ValidationError(`Höchstens ${MAX_VENUES} Orte.`);
      const ts = now();
      let elements;
      if (input.fromVenueId) {
        elements = find(data.venues, input.fromVenueId, 'Ort').elements.map((el) => this.#newElement(elementContent(el), user, ts));
      } else {
        const preset = VENUE_PRESETS[input.preset] ? input.preset : 'leer';
        elements = presetElements(preset, fields.width, fields.depth).map((el) => this.#newElement(newElementFields(el), user, ts));
      }
      const venue = { id: newId(), ...fields, elements, version: 1, createdAt: ts, updatedAt: ts, updatedBy: userRef(user) };
      data.venues.push(venue);
      this.#log(data, user, { type: 'venue', entityId: venue.id, entityName: venue.name, action: 'create', text: `Ort angelegt (${venue.width} × ${venue.depth} m)` });
      return venue;
    });
  }

  async updateVenue(id, input = {}, expectedVersion) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const venue = find(data.venues, id, 'Ort');
      checkVersion(venue, expectedVersion, 'Dieser Ort');
      Object.assign(venue, venueFields({ ...venue, ...input }));
      touch(venue, user);
      this.#log(data, user, { type: 'venue', entityId: venue.id, entityName: venue.name, action: 'update', text: `Ort geändert (${venue.width} × ${venue.depth} m)` });
      return venue;
    });
  }

  /** Pläne, die den Ort benutzen, behalten eine Kopie davon. */
  async deleteVenue(id) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const venue = find(data.venues, id, 'Ort');
      for (const event of data.events) {
        for (const plan of stagePlans(event)) {
          if (plan.venueId !== id) continue;
          plan.venueId = null;
          plan.width = venue.width;
          plan.depth = venue.depth;
          plan.base = structuredClone(venue.elements);
        }
      }
      data.venues = data.venues.filter((v) => v.id !== id);
      const trashId = this.#toTrash(data, user, 'venue', venue);
      this.#log(data, user, { type: 'venue', entityId: id, entityName: venue.name, action: 'delete', text: 'Ort gelöscht' });
      return { id, trashId };
    });
  }

  /** Bausteine für die Seitenleiste. Lesen darf jeder. */
  async getStageTypes() {
    return stageTypes(await this.store.read());
  }

  /** Bausteine ändern/ergänzen; `null` = zurück zur Standard-Auswahl. */
  async setStageTypes(list) {
    const user = await this.#requireUser();
    const clean = list === null ? null : sanitizeStageTypes(list, newId);
    return this.store.transaction((data) => {
      if (clean) data.stageTypes = clean; else delete data.stageTypes;
      this.#log(data, user, {
        type: 'settings', entityId: null, entityName: 'Bühnenplan', action: 'update',
        text: clean ? `Bausteine geändert (${clean.length})` : 'Bausteine auf Standard zurückgesetzt',
      });
      return stageTypes(data);
    });
  }

  #newElement(fields, user, ts = now()) {
    return { id: newId(), ...fields, updatedAt: ts, updatedBy: userRef(user) };
  }

  #stageOf(event) {
    event.stage ??= { plans: [] };
    event.stage.plans ??= [];
    return event.stage;
  }

  #stageLog(data, user, event, text) {
    this.#log(data, user, { type: 'event', entityId: event.id, entityName: event.title, action: 'stage', text });
  }

  /**
   * Neuer Bühnenplan. `venueId` = auf einem Ort, sonst freie Fläche mit
   * width × depth. Mit `fromEventId` + `fromPlanId` eine Kopie eines
   * bestehenden Plans (auch aus einer anderen Veranstaltung).
   * Liefert die Veranstaltung; der neue Plan ist der letzte.
   */
  async createStagePlan(eventId, input = {}) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      const stage = this.#stageOf(event);
      if (stage.plans.length >= MAX_PLANS) throw new ValidationError(`Höchstens ${MAX_PLANS} Bühnenpläne pro Veranstaltung.`);
      const ts = now();
      let source = null;
      if (input.fromPlanId) {
        const from = find(data.events, input.fromEventId || eventId, 'Veranstaltung');
        source = find(stagePlans(from), input.fromPlanId, 'Bühnenplan');
      }
      const venueId = input.venueId !== undefined ? input.venueId : source?.venueId;
      const venue = venueId ? find(data.venues, venueId, 'Ort') : null;
      const size = venue ?? (input.width ? input : source ?? { width: 10, depth: 8 });
      const fields = planFields({
        name: input.name || (source ? `${source.name} (Kopie)` : venue?.name || 'Bühnenplan'),
        notes: input.notes ?? source?.notes ?? '',
        venueId: venue?.id ?? null,
        width: size.width,
        depth: size.depth,
      });
      const plan = {
        id: newId(), ...fields,
        base: venue ? null : source?.base ? structuredClone(source.base) : null,
        elements: (source?.elements ?? []).map((el) => this.#newElement(elementContent(el), user, ts)),
        version: 1, createdAt: ts, updatedAt: ts, updatedBy: userRef(user),
      };
      stage.plans.push(plan);
      this.#stageLog(data, user, event, source ? `Bühnenplan „${plan.name}“ aus „${source.name}“ übernommen` : `Bühnenplan „${plan.name}“ angelegt`);
      return event;
    });
  }

  /** Name, Hinweise, Ort oder Größe (bei freier Fläche) ändern. */
  async updateStagePlan(eventId, planId, input = {}, expectedVersion) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      const plan = find(this.#stageOf(event).plans, planId, 'Bühnenplan');
      checkVersion(plan, expectedVersion, 'Dieser Bühnenplan');
      const fields = planFields({ ...plan, ...input });
      if (fields.venueId) {
        const venue = find(data.venues, fields.venueId, 'Ort');
        Object.assign(fields, boardSize(venue));
        plan.base = null;
      }
      Object.assign(plan, fields);
      touch(plan, user);
      this.#stageLog(data, user, event, `Bühnenplan „${plan.name}“ geändert`);
      return event;
    });
  }

  async deleteStagePlan(eventId, planId) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      const stage = this.#stageOf(event);
      const plan = find(stage.plans, planId, 'Bühnenplan');
      this.#toTrash(data, user, 'stagePlan', plan, { eventId, eventTitle: event.title, index: stage.plans.indexOf(plan) });
      stage.plans = stage.plans.filter((p) => p.id !== planId);
      this.#stageLog(data, user, event, `Bühnenplan „${plan.name}“ gelöscht`);
      return event;
    });
  }

  /**
   * Wo liegen die Elemente? `where` = { venueId } (Ort) oder
   * { eventId, planId } (Bühnenplan einer Veranstaltung).
   * Liefert { board, result } – result ist das, was zurückgegeben wird.
   */
  #board(data, where = {}) {
    if (where.venueId) {
      const venue = find(data.venues, where.venueId, 'Ort');
      return { board: venue, result: venue };
    }
    const event = find(data.events, where.eventId, 'Veranstaltung');
    return { board: find(this.#stageOf(event).plans, where.planId, 'Bühnenplan'), result: event };
  }

  #checkElementLinks(data, fields) {
    if (fields.itemId && !data.items.some((i) => i.id === fields.itemId)) throw new NotFoundError('Eintrag im Inventar nicht gefunden.');
  }

  /**
   * Element hinzufügen. `input.typeId` übernimmt Form, Farbe und Größe des
   * Bausteins; alles andere aus `input` (x, y, label …) gewinnt.
   */
  async addStageElement(where, input = {}) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const { board, result } = this.#board(data, where);
      if (board.elements.length >= MAX_ELEMENTS) throw new ValidationError(`Höchstens ${MAX_ELEMENTS} Elemente pro Plan.`);
      const type = input.typeId ? stageTypes(data).find((t) => t.id === input.typeId) ?? null : null;
      const fields = newElementFields(input, type);
      this.#checkElementLinks(data, fields);
      board.elements.push(this.#newElement(fields, user));
      return result;
    });
  }

  /** Mehrere Elemente auf einmal (z. B. Auswahl duplizieren, Vorlage einfügen). */
  async addStageElements(where, list = []) {
    const user = await this.#requireUser();
    if (!Array.isArray(list) || !list.length) throw new ValidationError('Keine Elemente angegeben.');
    const all = list.map((input) => newElementFields(input));
    return this.store.transaction((data) => {
      const { board, result } = this.#board(data, where);
      if (board.elements.length + all.length > MAX_ELEMENTS) throw new ValidationError(`Höchstens ${MAX_ELEMENTS} Elemente pro Plan.`);
      const ts = now();
      for (const fields of all) { this.#checkElementLinks(data, fields); board.elements.push(this.#newElement(fields, user, ts)); }
      return result;
    });
  }

  /** Nur die mitgeschickten Felder ändern (Position, Drehung, Beschriftung …). */
  async updateStageElement(where, elementId, input = {}) {
    const user = await this.#requireUser();
    const fields = elementPatch(input);
    return this.store.transaction((data) => {
      const { board, result } = this.#board(data, where);
      const el = find(board.elements, elementId, 'Element');
      this.#checkElementLinks(data, fields);
      Object.assign(el, fields, { updatedAt: now(), updatedBy: userRef(user) });
      return result;
    });
  }

  /** Mehrere Elemente auf einmal verschieben: [{ id, x, y, … }]. */
  async updateStageElements(where, changes = []) {
    const user = await this.#requireUser();
    if (!Array.isArray(changes)) throw new ValidationError('Bitte eine Liste von Änderungen angeben.');
    const clean = changes.map((c) => ({ id: String(c?.id ?? ''), fields: elementPatch(c ?? {}) }));
    return this.store.transaction((data) => {
      const { board, result } = this.#board(data, where);
      const ts = now();
      for (const { id, fields } of clean) {
        const el = board.elements.find((e) => e.id === id);
        if (!el) continue; // inzwischen von jemand anderem gelöscht
        this.#checkElementLinks(data, fields);
        Object.assign(el, fields, { updatedAt: ts, updatedBy: userRef(user) });
      }
      return result;
    });
  }

  async deleteStageElements(where, elementIds = []) {
    await this.#requireUser();
    const ids = new Set((Array.isArray(elementIds) ? elementIds : [elementIds]).map(String));
    return this.store.transaction((data) => {
      const { board, result } = this.#board(data, where);
      board.elements = board.elements.filter((e) => !ids.has(e.id));
      return result;
    });
  }

  /** Nach vorne (`front`) oder nach hinten (`back`) – wer wen überdeckt. */
  async arrangeStageElement(where, elementId, to) {
    await this.#requireUser();
    if (!['front', 'back'].includes(to)) throw new ValidationError('Erlaubt: front, back.');
    return this.store.transaction((data) => {
      const { board, result } = this.#board(data, where);
      const el = find(board.elements, elementId, 'Element');
      board.elements = board.elements.filter((e) => e !== el);
      if (to === 'front') board.elements.push(el); else board.elements.unshift(el);
      return result;
    });
  }

  // ======================= Wissen =======================

  /** Alle Anleitungen, nach Bereich und Titel sortiert. Lesen darf jeder. */
  async listArticles() {
    const { articles } = await this.#peek();
    return [...articles].sort((a, b) => (!a.topic - !b.topic) || a.topic.localeCompare(b.topic, 'de')
      || a.title.localeCompare(b.title, 'de', { numeric: true }));
  }

  async getArticle(id) {
    return find((await this.store.read()).articles, id, 'Anleitung');
  }

  async createArticle(input = {}) {
    const user = await this.#requireUser();
    const fields = sanitizeArticle(input);
    return this.store.transaction((data) => {
      fields.itemIds = fields.itemIds.filter((id) => data.items.some((i) => i.id === id));
      const ts = now();
      const article = { id: newId(), ...fields, attachments: [], version: 1, createdAt: ts, updatedAt: ts, updatedBy: userRef(user) };
      data.articles.push(article);
      this.#log(data, user, { type: 'article', entityId: article.id, entityName: article.title, action: 'create', relatedIds: article.itemIds, text: 'Anleitung angelegt' });
      return article;
    });
  }

  async updateArticle(id, input = {}, expectedVersion) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const article = find(data.articles, id, 'Anleitung');
      checkVersion(article, expectedVersion, 'Diese Anleitung');
      const fields = sanitizeArticle({ ...article, ...input });
      fields.itemIds = fields.itemIds.filter((x) => data.items.some((i) => i.id === x));
      const parts = [];
      if (fields.title !== article.title) parts.push(`Titel: ${article.title} → ${fields.title}`);
      if (fields.topic !== article.topic) parts.push(`Bereich: ${article.topic || '–'} → ${fields.topic || '–'}`);
      if (fields.body !== article.body) parts.push('Text geändert');
      const added = fields.itemIds.filter((x) => !article.itemIds.includes(x));
      const removed = article.itemIds.filter((x) => !fields.itemIds.includes(x));
      const name = (x) => data.items.find((i) => i.id === x)?.name ?? '?';
      if (added.length) parts.push(`verknüpft: ${added.map(name).join(', ')}`);
      if (removed.length) parts.push(`nicht mehr verknüpft: ${removed.map(name).join(', ')}`);
      Object.assign(article, fields);
      touch(article, user);
      if (parts.length) {
        this.#log(data, user, {
          type: 'article', entityId: id, entityName: article.title, action: 'update',
          relatedIds: [...new Set([...article.itemIds, ...removed])], text: parts.join(', '),
        });
      }
      return article;
    });
  }

  async deleteArticle(id, expectedVersion) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const article = find(data.articles, id, 'Anleitung');
      checkVersion(article, expectedVersion, 'Diese Anleitung');
      data.articles = data.articles.filter((a) => a.id !== id);
      const trashId = this.#toTrash(data, user, 'article', article);
      this.#log(data, user, { type: 'article', entityId: id, entityName: article.title, action: 'delete', relatedIds: article.itemIds, text: 'Anleitung gelöscht' });
      // Die Dateien bleiben, solange die Anleitung im Papierkorb liegt.
      return { id, attachments: [], trashId };
    });
  }

  /** Die mitgelieferte Anleitung zur App wieder anlegen, falls sie gelöscht wurde. */
  async restoreGuide() {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const existing = data.articles.find((a) => a.id === GUIDE_ID);
      if (existing) return existing;
      const article = guideArticle(now());
      data.articles.push(article);
      this.#log(data, user, { type: 'article', entityId: article.id, entityName: article.title, action: 'create', text: 'Anleitung zur App wieder hinzugefügt' });
      return article;
    });
  }

  // ---------- Datei-Anhänge ----------
  // Wie bei den Fotos stehen hier nur die Angaben (Name, Größe, wer, wann).
  // Die Dateien selbst liegen im Browser in IndexedDB bzw. auf dem Server im
  // Ordner data/anhaenge. Sie sind nicht in der JSON-Sicherung enthalten.

  addArticleAttachment(articleId, file) { return this.#addAttachment('article', articleId, file); }
  removeArticleAttachment(articleId, attachmentId) { return this.#removeAttachment('article', articleId, attachmentId); }
  addEventAttachment(eventId, file) { return this.#addAttachment('event', eventId, file); }
  removeEventAttachment(eventId, attachmentId) { return this.#removeAttachment('event', eventId, attachmentId); }

  // Bei Veranstaltungen bleibt die Version gleich (wie beim Ablauf): Wer gerade
  // die Angaben bearbeitet, soll wegen einer neuen Datei keinen Konflikt bekommen.
  async #addAttachment(type, ownerId, { id, name, size } = {}) {
    const user = await this.#requireUser();
    const { list, label, count, bytes: maxBytes } = ATTACHMENT_OWNERS[type];
    if (!/^[0-9a-f-]{36}$/.test(String(id ?? ''))) throw new ValidationError('Ungültige Datei-ID.');
    const cleanName = sanitizeFileName(name);
    const bytes = Number(size);
    if (!Number.isFinite(bytes) || bytes <= 0) throw new ValidationError('Die Datei ist leer.');
    if (bytes > maxBytes) throw new ValidationError(`„${cleanName}“ ist zu groß (höchstens ${maxBytes / 1024 / 1024} MB).`);
    return this.store.transaction((data) => {
      const owner = find(data[list], ownerId, label);
      owner.attachments ??= [];
      if (owner.attachments.length >= count) throw new ValidationError(`Höchstens ${count} Dateien pro ${label}.`);
      const ts = now();
      owner.attachments.push({ id, name: cleanName, type: attachmentInfo(cleanName).kind, size: bytes, createdAt: ts, createdBy: userRef(user) });
      if (type === 'article') touch(owner, user, ts);
      this.#log(data, user, { type, entityId: ownerId, entityName: owner.title, action: 'attachment', text: `Datei angehängt: ${cleanName}` });
      return owner;
    });
  }

  async #removeAttachment(type, ownerId, attachmentId) {
    const user = await this.#requireUser();
    const { list, label } = ATTACHMENT_OWNERS[type];
    return this.store.transaction((data) => {
      const owner = find(data[list], ownerId, label);
      const att = (owner.attachments ?? []).find((a) => a.id === attachmentId);
      if (!att) throw new NotFoundError('Datei nicht gefunden.');
      owner.attachments = owner.attachments.filter((a) => a.id !== attachmentId);
      if (type === 'article') touch(owner, user);
      this.#log(data, user, { type, entityId: ownerId, entityName: owner.title, action: 'attachment', text: `Datei gelöscht: ${att.name}` });
      return owner;
    });
  }

  /** Sucht einen Anhang über alle Anleitungen und Veranstaltungen (für das Ausliefern der Datei). */
  async findAttachment(attachmentId) {
    const data = await this.#peek();
    for (const { list } of Object.values(ATTACHMENT_OWNERS)) {
      for (const owner of data[list]) {
        const att = (owner.attachments ?? []).find((a) => a.id === attachmentId);
        if (att) return att;
      }
    }
    return null;
  }

  // ======================= Papierkorb =======================
  // Siehe shared/trash.js. Ansehen und wiederherstellen dürfen alle, die
  // ändern dürfen. Endgültig löschen und leeren nur Admins.

  async listTrash() {
    await this.#requireUser();
    const { trash = [] } = await this.store.read();
    return trash.filter((e) => !isTrashExpired(e)).map(trashSummary);
  }

  /**
   * Legt einen Eintrag zurück. `id` ist die id des Papierkorb-Eintrags oder
   * die des gelöschten Datensatzes (dann der zuletzt gelöschte). Liefert
   * { type, id, name, eventId? }.
   */
  async restoreTrash(id) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      data.trash ??= [];
      const entry = data.trash.find((e) => e.id === id) ?? data.trash.find((e) => e.entityId === id);
      if (!entry || isTrashExpired(entry)) throw new NotFoundError('Das liegt nicht (mehr) im Papierkorb.');
      const result = this.#restore(data, user, entry);
      data.trash = data.trash.filter((e) => e !== entry);
      return result;
    });
  }

  #restore(data, user, entry) {
    const record = structuredClone(entry.data);
    const ctx = entry.ctx ?? {};
    const ts = now();
    const exists = (list) => list.some((r) => r.id === record.id);
    const already = () => new ValidationError(`„${entry.name}“ gibt es schon wieder.`);
    const restored = () => { record.version = (record.version ?? 0) + 1; record.updatedAt = ts; record.updatedBy = userRef(user); };
    const eventFor = () => {
      const event = data.events.find((e) => e.id === ctx.eventId);
      if (event) return event;
      const inTrash = data.trash.some((e) => e.type === 'event' && e.entityId === ctx.eventId);
      throw new ValidationError(inTrash
        ? `Die Veranstaltung „${ctx.eventTitle ?? ''}“ liegt selbst im Papierkorb. Bitte zuerst sie wiederherstellen.`
        : `Die Veranstaltung „${ctx.eventTitle ?? ''}“ gibt es nicht mehr.`);
    };
    const log = (type, entityId, entityName, extra = {}) => this.#log(data, user, {
      type, entityId, entityName, action: 'restore', text: `${trashTypeLabel(entry.type)} „${entry.name}“ aus dem Papierkorb wiederhergestellt`, ...extra,
    });

    switch (entry.type) {
      case 'item': {
        if (exists(data.items)) throw already();
        if (record.locationId && !data.locations.some((l) => l.id === record.locationId)) record.locationId = null;
        if (record.setId && !data.items.some((i) => i.id === record.setId && i.kind === 'set')) record.setId = null;
        restored();
        data.items.push(record);
        // Teile, die noch dort liegen, wo das Set lag, kommen wieder hinein.
        for (const c of ctx.contents ?? []) {
          const part = data.items.find((i) => i.id === c.id);
          if (part && !part.setId && (part.locationId ?? null) === (record.locationId ?? null)) {
            part.setId = record.id; part.locationId = c.locationId; touch(part, user);
          }
        }
        for (const a of data.articles) if ((ctx.articleIds ?? []).includes(a.id) && !a.itemIds.includes(record.id)) a.itemIds.push(record.id);
        log('item', record.id, record.name);
        return { type: 'item', id: record.id, name: record.name };
      }
      case 'event': {
        if (exists(data.events)) throw already();
        restored();
        data.events.push(record);
        log('event', record.id, record.title);
        return { type: 'event', id: record.id, name: record.title };
      }
      case 'article': {
        if (exists(data.articles)) throw already();
        record.itemIds = (record.itemIds ?? []).filter((x) => data.items.some((i) => i.id === x));
        restored();
        data.articles.push(record);
        log('article', record.id, record.title);
        return { type: 'article', id: record.id, name: record.title };
      }
      case 'location': {
        if (exists(data.locations)) throw already();
        if (record.parentId && !data.locations.some((l) => l.id === record.parentId)) record.parentId = null;
        restored();
        data.locations.push(record);
        for (const itemId of ctx.movedIds ?? []) {
          const item = data.items.find((i) => i.id === itemId);
          if (item && !item.setId && (item.locationId ?? null) === (record.parentId ?? null)) { item.locationId = record.id; touch(item, user); }
        }
        log('location', record.id, entry.name);
        return { type: 'location', id: record.id, name: record.name };
      }
      case 'venue': {
        if (exists(data.venues)) throw already();
        restored();
        data.venues.push(record);
        log('venue', record.id, record.name);
        return { type: 'venue', id: record.id, name: record.name };
      }
      case 'cue': {
        const event = eventFor();
        if (exists(event.cues)) throw already();
        if (event.cues.length >= MAX_CUES) throw new ValidationError(`Höchstens ${MAX_CUES} Bausteine.`);
        event.cues.splice(Math.min(ctx.index ?? event.cues.length, event.cues.length), 0, record);
        touch(event, user, ts);
        log('event', event.id, event.title);
        return { type: 'cue', id: record.id, name: record.title, eventId: event.id };
      }
      case 'stagePlan': {
        const event = eventFor();
        const stage = this.#stageOf(event);
        if (exists(stage.plans)) throw already();
        if (stage.plans.length >= MAX_PLANS) throw new ValidationError(`Höchstens ${MAX_PLANS} Bühnenpläne.`);
        stage.plans.splice(Math.min(ctx.index ?? stage.plans.length, stage.plans.length), 0, record);
        touch(event, user, ts);
        log('event', event.id, event.title);
        return { type: 'stagePlan', id: record.id, name: record.name, eventId: event.id };
      }
      case 'patchDevice': {
        const event = eventFor();
        const patch = this.#patchOf(event);
        if (exists(patch.devices)) throw already();
        if (patch.devices.length >= MAX_PATCH_DEVICES) throw new ValidationError(`Höchstens ${MAX_PATCH_DEVICES} Geräte.`);
        patch.devices.splice(Math.min(ctx.index ?? patch.devices.length, patch.devices.length), 0, record);
        touch(event, user, ts);
        log('event', event.id, event.title);
        return { type: 'patchDevice', id: record.id, name: record.name, eventId: event.id };
      }
      default:
        throw new ValidationError('Diesen Eintrag kann die App nicht wiederherstellen.');
    }
  }

  /**
   * Endgültig löschen: einen Eintrag (`id`) oder alles (`id` leer). Nur Admins.
   * Liefert { removed, images, attachments } – die Dateien räumt der Aufrufer weg.
   */
  async deleteFromTrash(id = null) {
    const user = await this.#requireAdmin();
    return this.store.transaction((data) => {
      data.trash ??= [];
      const gone = id ? data.trash.filter((e) => e.id === id) : data.trash;
      if (id && !gone.length) throw new NotFoundError('Das liegt nicht (mehr) im Papierkorb.');
      data.trash = id ? data.trash.filter((e) => e.id !== id) : [];
      if (gone.length) {
        this.#log(data, user, {
          type: 'trash', entityId: id, entityName: 'Papierkorb', action: 'delete',
          text: id ? `${trashTypeLabel(gone[0].type)} „${gone[0].name}“ endgültig gelöscht` : `Papierkorb geleert (${gone.length} Einträge)`,
        });
      }
      return { removed: gone.length, ...this.#filesStillUnused(data, gone) };
    });
  }

  /**
   * Räumt abgelaufene Einträge (älter als TRASH_DAYS) weg. Braucht keine
   * Anmeldung (läuft auf dem Server nach Zeitplan, im Browser beim Start).
   * Liefert { removed, images, attachments }.
   */
  async purgeExpiredTrash(nowMs = Date.now()) {
    const { trash = [] } = await this.store.read();
    if (!trash.some((e) => isTrashExpired(e, nowMs))) return { removed: 0, images: [], attachments: [] };
    return this.store.transaction((data) => {
      const gone = (data.trash ?? []).filter((e) => isTrashExpired(e, nowMs));
      data.trash = (data.trash ?? []).filter((e) => !isTrashExpired(e, nowMs));
      return { removed: gone.length, ...this.#filesStillUnused(data, gone) };
    });
  }

  /** Dateien der weggeworfenen Einträge, die nirgends sonst mehr gebraucht werden. */
  #filesStillUnused(data, gone) {
    const { images, attachments } = trashFiles(gone);
    const keep = trashFiles(data.trash ?? []);
    const used = new Set([
      ...data.items.flatMap((i) => (i.images ?? []).map((x) => x.id)),
      ...[...data.articles, ...data.events].flatMap((a) => (a.attachments ?? []).map((x) => x.id)),
      ...keep.images.map((x) => x.id), ...keep.attachments.map((x) => x.id),
    ]);
    return { images: images.filter((x) => !used.has(x.id)), attachments: attachments.filter((x) => !used.has(x.id)) };
  }

  // ======================= Automatische Sicherung (Server) =======================

  async getBackupSettings() {
    await this.#requireAdmin();
    return backupSettings((await this.store.read()).backupSettings);
  }

  async setBackupSettings(input = {}) {
    const user = await this.#requireAdmin();
    const next = validated(checkBackupSettings)(input);
    return this.store.transaction((data) => {
      const old = backupSettings(data.backupSettings);
      data.backupSettings = next;
      if (JSON.stringify(old) !== JSON.stringify(next)) {
        this.#log(data, user, { type: 'backup', entityId: null, entityName: 'Sicherung', action: 'update', text: `Automatische Sicherung: ${backupSettingsText(next)}` });
      }
      return next;
    });
  }

  // ======================= Sicherung =======================

  /** Kompletter Bestand inkl. Benutzern (ohne Anmelde-Sitzungen). Nur Admins. */
  async exportData() {
    await this.#requireAdmin();
    const { sessions, ...rest } = await this.store.read();
    return rest;
  }

  /**
   * Ersetzt den kompletten Bestand durch eine Sicherung. Nur Admins – oder
   * wenn es noch gar keine Benutzer gibt (frisch eingerichtetes Gerät).
   */
  async importData(imported) {
    const actor = await this.actor();
    const { users } = await this.store.read();
    if (users.length && actor?.role !== 'admin') throw actor ? new ForbiddenError() : new AuthError();
    if (!imported || !Array.isArray(imported.items)) {
      throw new ValidationError('Die Datei ist keine gültige Inventar-Datei.');
    }
    const clean = migrate(imported);
    return this.store.transaction((data) => {
      data.schemaVersion = clean.schemaVersion;
      for (const key of ['items', 'locations', 'events', 'articles', 'users', 'history', 'venues', 'trash']) data[key] = clean[key];
      for (const key of ['patchDefaults', 'stageTypes']) if (clean[key]) data[key] = clean[key]; else delete data[key];
      const ids = new Set(data.users.map((u) => u.id));
      data.sessions = data.sessions.filter((s) => ids.has(s.userId));
      this.#log(data, actor, { type: 'backup', entityId: null, entityName: 'Sicherung', action: 'import', text: `Sicherung eingelesen (${data.items.length} Geräte, ${data.events.length} Veranstaltungen)` });
      return { items: data.items.length, events: data.events.length, users: data.users.length };
    });
  }
}

/**
 * Was wurde bei einer Veranstaltung verbraucht? Nur Verbrauchsmaterial, das
 * schon abgehakt ist: [{ itemId, name, unit, kind, taken, returned, used }]
 */
/** „1× Licht, 3× Auf-/Abbau“ – für den Verlauf. */
function shiftsText(event) {
  return (event.shifts ?? []).map((s) => {
    const session = s.sessionId ? (event.sessions ?? []).find((x) => x.id === s.sessionId) : null;
    return `${s.needed}× ${s.role}${session ? ` (${sessionTitle(event, session)})` : ''}`;
  }).join(', ');
}

function sessionsText(event) {
  return (event.sessions ?? []).map((s) => sessionText(event, s)).join(', ');
}

export function eventConsumption(event) {
  return event.items
    .filter((e) => e.kind === 'verbrauch' && e.status !== 'offen')
    .map((e) => ({ itemId: e.itemId, name: e.name, unit: e.unit, kind: e.kind, taken: e.quantity, returned: e.returned ?? 0, used: Math.max(0, e.quantity - (e.returned ?? 0)) }))
    .filter((c) => c.used > 0);
}

/** Zählt die Geräte einer Veranstaltung nach Rückkontroll-Status. */
export function summarizeReturnCheck(event) {
  const s = { total: event.items.length, offen: 0, vorhanden: 0, fehlt: 0, beschaedigt: 0 };
  for (const e of event.items) s[e.status] += 1;
  return s;
}
