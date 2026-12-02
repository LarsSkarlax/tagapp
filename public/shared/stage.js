// Bühnenpläne: Orte (Aula, Forum, Schulhof …) als wiederverwendbare Vorlage
// und pro Veranstaltung ein oder mehrere Pläne, auf denen man Mikrofone,
// Monitore, Scheinwerfer, Instrumente, Podeste, Personen, Requisiten …
// frei platziert, beschriftet und dreht.
//
// Diese Datei läuft im Browser UND auf dem Server. Sie enthält nur reine
// Funktionen (prüfen, Vorgaben). Gespeichert wird über InventoryService
// (shared/inventory.js): createVenue, createStagePlan, addStageElement …
//
// Aufbau (alle Maße in Metern, Ursprung oben links, y wächst nach unten –
// üblich ist: oben = hinten auf der Bühne, unten = Publikum):
//
//   data.venues = [ Venue, … ]
//     { id, name, notes, width, depth, elements: [Element, …], version, … }
//     Feste Dinge des Ortes: Bühnenfläche, Publikum, Wände, Steckdosen,
//     Stagebox-Anschluss, Traversen, Notausgänge …
//
//   data.stageTypes = [ Type, … ]      (fehlt = DEFAULT_STAGE_TYPES)
//     Die Bausteine in der Seitenleiste: { id, name, category, shape, w, h, color, symbol }
//     Lässt sich unter Einstellungen › Bühnenplan beliebig erweitern.
//
//   event.stage = { plans: [ Plan, … ] }   (fehlt = noch kein Plan)
//     { id, name, venueId | null, width, depth, notes, elements: [Element, …],
//       base: null | [Element, …], version, … }
//     Mehrere Pläne je Veranstaltung, z. B. „Band“, „Theater Akt 1“,
//     „Tanz – Formation 2“. Mit `venueId` liegt der Ort als feste Ebene
//     darunter (immer der aktuelle Stand des Ortes). Wird der Ort gelöscht,
//     bekommt der Plan eine Kopie davon in `base`.
//
//   Element = { id, typeId, kind, category, shape, color, symbol,
//               label, x, y, w, h, rot, note, itemId, channel, updatedAt, updatedBy }
//     x/y = Mitte, w = Breite, h = Tiefe, rot = Drehung in Grad (im Uhrzeigersinn).
//     kind/category/shape/color/symbol werden beim Anlegen vom Baustein
//     übernommen und lassen sich danach pro Element ändern – so bleibt ein
//     Plan unverändert, auch wenn jemand die Bausteine umbaut.
//     itemId = verknüpfter Inventar-Eintrag, channel = { deviceId, dir, n }
//     verknüpfter Kanal aus der Kanalbelegung (shared/patch.js).

import { portInfo } from './patch.js';

export const SHAPES = ['rect', 'round', 'wedge', 'triangle', 'person', 'line', 'dashed', 'area', 'mark', 'text'];
export const SHAPE_LABEL = {
  rect: 'Rechteck', round: 'Kreis / Oval', wedge: 'Monitor-Keil', triangle: 'Dreieck (Richtung)', person: 'Person (mit Blickrichtung)',
  line: 'Linie (Wand, Vorhang, Traverse)', dashed: 'Gestrichelte Linie (Kabel)', area: 'Fläche / Bereich', mark: 'Markierung (Kreuz)', text: 'Text',
};
/** Formen, die keine „Fläche“ haben, sondern nur eine Länge. */
export const LINE_SHAPES = ['line', 'dashed'];

export const MAX_VENUES = 50;
export const MAX_PLANS = 20;
export const MAX_ELEMENTS = 600;
export const MAX_STAGE_TYPES = 200;
export const MAX_SIZE = 200; // Meter
export const MIN_ELEMENT = 0.05;

/** Kategorie der festen Ebene eines Ortes (für Filter und Legende). */
export const VENUE_LAYER = 'Ort';

/**
 * Bausteine, mit denen die App startet. Bewusst eine breite Auswahl für Band,
 * Theater, Tanz, Chor, Moderation … – alles lässt sich in den Einstellungen
 * ändern, löschen oder ergänzen.
 */
export const DEFAULT_STAGE_TYPES = Object.freeze([
  // Bühne & Raum
  ['area', 'Bühnenfläche', 'Bühne & Raum', 'area', 8, 5, '#64748b', ''],
  ['audience', 'Publikum', 'Bühne & Raum', 'area', 8, 4, '#94a3b8', ''],
  ['riser', 'Podest', 'Bühne & Raum', 'rect', 2, 1, '#a16207', 'P'],
  ['stairs', 'Treppe', 'Bühne & Raum', 'rect', 1, 0.6, '#78716c', '≡'],
  ['curtain', 'Vorhang', 'Bühne & Raum', 'line', 6, 0.15, '#991b1b', ''],
  ['wall', 'Wand', 'Bühne & Raum', 'line', 4, 0.2, '#475569', ''],
  ['door', 'Tür / Notausgang', 'Bühne & Raum', 'rect', 1, 0.25, '#16a34a', 'EXIT'],
  ['pillar', 'Säule', 'Bühne & Raum', 'round', 0.5, 0.5, '#475569', ''],
  // Ton
  ['mic', 'Mikrofon (Stativ)', 'Ton', 'round', 0.35, 0.35, '#2563eb', 'M'],
  ['wireless', 'Funkmikrofon', 'Ton', 'round', 0.35, 0.35, '#0891b2', 'F'],
  ['di', 'DI-Box', 'Ton', 'rect', 0.3, 0.2, '#1d4ed8', 'DI'],
  ['monitor', 'Monitor', 'Ton', 'wedge', 0.7, 0.5, '#4338ca', 'Mon'],
  ['speaker', 'Lautsprecher (PA)', 'Ton', 'rect', 0.6, 0.5, '#312e81', 'PA'],
  ['sub', 'Subwoofer', 'Ton', 'rect', 0.7, 0.7, '#1e1b4b', 'Sub'],
  ['stagebox', 'Stagebox', 'Ton', 'rect', 0.5, 0.35, '#7c3aed', 'SB'],
  ['foh', 'Mischpult (FOH)', 'Ton', 'rect', 1.4, 0.8, '#6d28d9', 'FOH'],
  // Licht
  ['spot', 'Scheinwerfer', 'Licht', 'triangle', 0.4, 0.5, '#ea580c', 'L'],
  ['movinghead', 'Moving Head', 'Licht', 'round', 0.45, 0.45, '#d97706', 'MH'],
  ['followspot', 'Verfolger', 'Licht', 'triangle', 0.6, 0.8, '#c2410c', 'V'],
  ['truss', 'Traverse', 'Licht', 'line', 6, 0.3, '#57534e', ''],
  ['lightstand', 'Lichtstativ', 'Licht', 'round', 0.6, 0.6, '#a8a29e', 'T'],
  ['lightdesk', 'Lichtpult', 'Licht', 'rect', 1, 0.6, '#b45309', 'LX'],
  // Instrumente
  ['drums', 'Schlagzeug', 'Instrumente', 'round', 2, 1.8, '#be123c', 'Drums'],
  ['keys', 'Keyboard', 'Instrumente', 'rect', 1.4, 0.45, '#9f1239', 'Keys'],
  ['piano', 'Klavier / Flügel', 'Instrumente', 'rect', 1.5, 1.8, '#881337', 'Piano'],
  ['guitaramp', 'Gitarren-Amp', 'Instrumente', 'rect', 0.65, 0.35, '#e11d48', 'Gtr'],
  ['bassamp', 'Bass-Amp', 'Instrumente', 'rect', 0.7, 0.5, '#e11d48', 'Bass'],
  ['musicstand', 'Notenständer', 'Instrumente', 'rect', 0.5, 0.12, '#71717a', ''],
  ['chair', 'Stuhl', 'Instrumente', 'rect', 0.45, 0.45, '#a1a1aa', ''],
  // Personen
  ['person', 'Person', 'Personen', 'person', 0.55, 0.55, '#0f766e', ''],
  ['actor', 'Darsteller:in', 'Personen', 'person', 0.55, 0.55, '#059669', ''],
  ['dancer', 'Tänzer:in', 'Personen', 'person', 0.55, 0.55, '#db2777', ''],
  ['singer', 'Sänger:in / Chor', 'Personen', 'person', 0.55, 0.55, '#7c3aed', ''],
  // Requisiten & Kulissen
  ['prop', 'Requisite', 'Requisite & Kulisse', 'rect', 0.8, 0.8, '#ca8a04', 'R'],
  ['table', 'Tisch', 'Requisite & Kulisse', 'rect', 1.4, 0.8, '#92400e', ''],
  ['flat', 'Kulisse / Stellwand', 'Requisite & Kulisse', 'line', 2, 0.12, '#854d0e', ''],
  ['screen', 'Leinwand / Beamer', 'Requisite & Kulisse', 'line', 3, 0.1, '#334155', ''],
  // Strom & Kabel
  ['outlet', 'Steckdose', 'Strom & Kabel', 'rect', 0.3, 0.3, '#eab308', '⚡'],
  ['distro', 'Stromverteiler', 'Strom & Kabel', 'rect', 0.5, 0.35, '#ca8a04', '⚡V'],
  ['cable', 'Kabelweg', 'Strom & Kabel', 'dashed', 3, 0.06, '#f59e0b', ''],
  ['multicore', 'Multicore', 'Strom & Kabel', 'line', 4, 0.08, '#7c3aed', ''],
  // Markierungen
  ['spike', 'Markierung (Spike)', 'Markierung', 'mark', 0.3, 0.3, '#dc2626', ''],
  ['text', 'Text', 'Markierung', 'text', 2, 0.4, '#151a2d', ''],
].map(([id, name, category, shape, w, h, color, symbol]) => Object.freeze({ id, name, category, shape, w, h, color, symbol })));

class StageValidationError extends Error {
  constructor(message) { super(message); this.name = 'ValidationError'; this.status = 400; }
}

const str = (value, field, { required = false, max = 200 } = {}) => {
  const v = (value ?? '').toString().trim();
  if (required && !v) throw new StageValidationError(`„${field}“ darf nicht leer sein.`);
  if (v.length > max) throw new StageValidationError(`„${field}“ ist zu lang (max. ${max} Zeichen).`);
  return v;
};

/** Zahl auf cm gerundet, mit Grenzen. */
function meters(value, field, { min = 0, max = MAX_SIZE } = {}) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw new StageValidationError(`„${field}“ muss zwischen ${min} und ${max} m liegen.`);
  return Math.round(n * 100) / 100;
}

const color = (value, field = 'Farbe') => {
  const v = String(value ?? '').trim().toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(v)) throw new StageValidationError(`„${field}“ muss eine Farbe wie #2563eb sein.`);
  return v;
};

const shape = (value) => {
  if (!SHAPES.includes(value)) throw new StageValidationError(`Unbekannte Form (erlaubt: ${SHAPES.join(', ')}).`);
  return value;
};

/** Grad, 0 ≤ rot < 360, auf 0,5° gerundet. */
export function normalizeRotation(value) {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) throw new StageValidationError('„Drehung“ muss eine Zahl sein.');
  return ((Math.round(n * 2) / 2) % 360 + 360) % 360;
}

/** Größe eines Ortes oder einer freien Fläche. */
export function boardSize(input = {}) {
  return {
    width: meters(input.width, 'Breite', { min: 1 }),
    depth: meters(input.depth, 'Tiefe', { min: 1 }),
  };
}

export function venueFields(input = {}) {
  return {
    name: str(input.name, 'Name', { required: true, max: 80 }),
    notes: str(input.notes, 'Hinweise', { max: 2000 }),
    ...boardSize(input),
  };
}

export function planFields(input = {}) {
  return {
    name: str(input.name, 'Name', { required: true, max: 60 }),
    notes: str(input.notes, 'Hinweise', { max: 2000 }),
    venueId: input.venueId ? String(input.venueId) : null,
    ...boardSize(input),
  };
}

function channelRef(value) {
  if (value === null || value === undefined || value === '') return null;
  const deviceId = str(value.deviceId, 'Kanal-Gerät', { required: true, max: 80 });
  const dir = value.dir === 'out' ? 'out' : value.dir === 'in' ? 'in' : null;
  if (!dir) throw new StageValidationError('Kanal: Richtung muss „in“ oder „out“ sein.');
  const n = Number(value.n);
  if (!Number.isInteger(n) || n < 1 || n > 128) throw new StageValidationError('Kanal muss zwischen 1 und 128 liegen.');
  return { deviceId, dir, n };
}

const ELEMENT_FIELDS = {
  typeId: (v) => str(v, 'Baustein', { max: 60 }),
  kind: (v) => str(v, 'Art', { max: 40 }),
  category: (v) => str(v, 'Bereich', { max: 30 }),
  shape,
  color: (v) => color(v),
  symbol: (v) => str(v, 'Kürzel', { max: 6 }),
  label: (v) => str(v, 'Beschriftung', { max: 80 }),
  note: (v) => str(v, 'Notiz', { max: 300 }),
  x: (v) => meters(v, 'X', { min: -MAX_SIZE, max: MAX_SIZE * 2 }),
  y: (v) => meters(v, 'Y', { min: -MAX_SIZE, max: MAX_SIZE * 2 }),
  w: (v) => meters(v, 'Breite', { min: MIN_ELEMENT }),
  h: (v) => meters(v, 'Tiefe', { min: MIN_ELEMENT }),
  rot: normalizeRotation,
  itemId: (v) => (v ? String(v) : null),
  channel: channelRef,
};
export const ELEMENT_KEYS = Object.keys(ELEMENT_FIELDS);

/**
 * Nur die mitgeschickten Felder eines Elements (der Rest bleibt, wie er ist):
 * So kann eine Person ein Element verschieben, während eine andere die
 * Beschriftung ändert.
 */
export function elementPatch(input = {}) {
  const out = {};
  for (const [key, check] of Object.entries(ELEMENT_FIELDS)) if (key in input) out[key] = check(input[key]);
  return out;
}

/** Leeres Element mit allen Feldern. */
export const emptyElement = () => ({
  typeId: '', kind: 'Element', category: '', shape: 'rect', color: '#64748b', symbol: '',
  label: '', note: '', x: 1, y: 1, w: 0.5, h: 0.5, rot: 0, itemId: null, channel: null,
});

/** Neues Element: Vorgaben, dann der Baustein (`type`), dann die Eingabe. */
export function newElementFields(input = {}, type = null) {
  const fromType = type ? { typeId: type.id, kind: type.name, category: type.category, shape: type.shape, color: type.color, symbol: type.symbol, w: type.w, h: type.h } : {};
  return { ...emptyElement(), ...elementPatch({ ...fromType, ...input }) };
}

/** Kopie eines Elements ohne Verwaltungsfelder (für Übernehmen/Duplizieren). */
export const elementContent = (el) => Object.fromEntries(ELEMENT_KEYS.map((k) => [k, el[k] ?? emptyElement()[k]]));

// ---------- Bausteine ----------

export const stageTypes = (data) => (Array.isArray(data?.stageTypes) ? data.stageTypes : DEFAULT_STAGE_TYPES.map((t) => ({ ...t })));

export function typeFields(input = {}) {
  return {
    name: str(input.name, 'Name', { required: true, max: 40 }),
    category: str(input.category, 'Bereich', { max: 30 }) || 'Sonstiges',
    shape: shape(input.shape),
    w: meters(input.w, 'Breite', { min: MIN_ELEMENT }),
    h: meters(input.h, 'Tiefe', { min: MIN_ELEMENT }),
    color: color(input.color),
    symbol: str(input.symbol, 'Kürzel', { max: 6 }),
  };
}

/** Liste der Bausteine (Einstellungen). Neue bekommen eine id. */
export function sanitizeStageTypes(list, newId = () => globalThis.crypto.randomUUID()) {
  if (!Array.isArray(list)) throw new StageValidationError('Bitte eine Liste von Bausteinen angeben.');
  if (list.length > MAX_STAGE_TYPES) throw new StageValidationError(`Höchstens ${MAX_STAGE_TYPES} Bausteine.`);
  const seen = new Set();
  return list.map((t) => {
    let id = t?.id ? str(t.id, 'id', { max: 60 }) : '';
    if (!id || seen.has(id)) id = newId();
    seen.add(id);
    return { id, ...typeFields(t) };
  });
}

/** Bausteine nach Bereich gruppiert, in der Reihenfolge des ersten Auftretens. */
export function typesByCategory(types) {
  const map = new Map();
  for (const t of types) {
    if (!map.has(t.category)) map.set(t.category, []);
    map.get(t.category).push(t);
  }
  return map;
}

// ---------- Vorlagen für neue Orte ----------

export const VENUE_PRESETS = {
  leer: 'Leer (nur die Fläche)',
  buehne: 'Bühne vorne, Publikum davor',
  arena: 'Spielfläche in der Mitte, Publikum ringsum',
  podium: 'Ohne Bühne (z. B. Forum, Mensa)',
};

const presetArea = (kind, label, x, y, w, h, colorHex) => ({ ...emptyElement(), typeId: kind === 'Publikum' ? 'audience' : 'area', kind, category: VENUE_LAYER, shape: 'area', color: colorHex, label, x, y, w, h });

/** Elemente einer Vorlage für einen Ort der Größe width × depth. */
export function presetElements(preset, width, depth) {
  const r = (n) => Math.round(n * 100) / 100;
  if (preset === 'buehne') {
    const stageDepth = r(Math.min(depth * 0.45, Math.max(2, depth - 2)));
    return [
      presetArea('Bühnenfläche', 'Bühne', width / 2, stageDepth / 2, width, stageDepth, '#64748b'),
      presetArea('Publikum', 'Publikum', width / 2, r(stageDepth + (depth - stageDepth) / 2 + 0.5), r(width - 1), r(depth - stageDepth - 1.5), '#94a3b8'),
      { ...emptyElement(), typeId: 'curtain', kind: 'Bühnenkante', category: VENUE_LAYER, shape: 'line', color: '#991b1b', label: 'Bühnenkante', x: width / 2, y: stageDepth, w: width, h: 0.1 },
    ].map((e) => ({ ...e, x: r(e.x), y: r(e.y) }));
  }
  if (preset === 'arena') {
    const w = r(width * 0.5); const h = r(depth * 0.5);
    return [
      presetArea('Bühnenfläche', 'Spielfläche', width / 2, depth / 2, w, h, '#64748b'),
      presetArea('Publikum', 'Publikum', width / 2, r((depth - h) / 4), r(width - 1), r((depth - h) / 2 - 0.5), '#94a3b8'),
      presetArea('Publikum', 'Publikum', width / 2, r(depth - (depth - h) / 4), r(width - 1), r((depth - h) / 2 - 0.5), '#94a3b8'),
    ].map((e) => ({ ...e, x: r(e.x), y: r(e.y) }));
  }
  if (preset === 'podium') {
    return [presetArea('Bühnenfläche', 'Auftrittsbereich', width / 2, r(Math.min(2, depth / 4)), r(Math.min(6, width - 1)), r(Math.min(3, depth / 3)), '#64748b'),
      presetArea('Publikum', 'Publikum', width / 2, r(depth * 0.66), r(width - 1), r(depth * 0.5), '#94a3b8')].map((e) => ({ ...e, x: r(e.x), y: r(e.y) }));
  }
  return [];
}

// ---------- Lesen ----------

export const stagePlans = (event) => event?.stage?.plans ?? [];

/** Feste Ebene eines Plans: der Ort (aktueller Stand) oder die gespeicherte Kopie. */
export function planBase(plan, venues = []) {
  const venue = plan.venueId ? venues.find((v) => v.id === plan.venueId) : null;
  return { venue, elements: venue ? venue.elements : plan.base ?? [] };
}

/** Größe eines Plans: die des Ortes, sonst die eigene. */
export function planSize(plan, venues = []) {
  const venue = plan.venueId ? venues.find((v) => v.id === plan.venueId) : null;
  return venue ? { width: venue.width, depth: venue.depth } : { width: plan.width, depth: plan.depth };
}

/** Alle Inventar-Einträge, die auf den Bühnenplänen verknüpft sind (ohne Doppelte). */
export function stageItemIds(event) {
  const ids = new Set();
  for (const p of stagePlans(event)) for (const el of p.elements) if (el.itemId) ids.add(el.itemId);
  return [...ids];
}

/** Wie viele Elemente liegen auf allen Plänen einer Veranstaltung? */
export const stageElementCount = (event) => stagePlans(event).reduce((sum, p) => sum + p.elements.length, 0);

/** In welchen Plänen (welcher Veranstaltungen) wird ein Ort benutzt? */
export function venueUsage(venueId, events) {
  const out = [];
  for (const e of events) for (const p of stagePlans(e)) if (p.venueId === venueId) out.push({ event: e, plan: p });
  return out;
}

/** Text des Elements für Legende und Druck: „Gesang Lead“ bzw. die Art. */
export const elementTitle = (el) => el.label || el.kind || 'Element';

/** Umrandung (achsenparallel) eines gedrehten Elements – zum Einpassen der Ansicht. */
export function elementBounds(el) {
  const a = (el.rot * Math.PI) / 180;
  const hw = el.w / 2; const hh = LINE_SHAPES.includes(el.shape) ? 0 : el.h / 2;
  const ex = Math.abs(hw * Math.cos(a)) + Math.abs(hh * Math.sin(a));
  const ey = Math.abs(hw * Math.sin(a)) + Math.abs(hh * Math.cos(a));
  return { x1: el.x - ex, y1: el.y - ey, x2: el.x + ex, y2: el.y + ey };
}

/** Kanal-Kurzform: „Stagebox 3“, „Mischpult Aus 2“. */
export function channelText(channel, devices = []) {
  if (!channel) return '';
  const device = devices.find((d) => d.id === channel.deviceId);
  if (!device) return '';
  return `${device.name} ${channel.dir === 'out' ? 'Aus ' : ''}${portInfo(device, channel.dir, channel.n).name}`;
}
