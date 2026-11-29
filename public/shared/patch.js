// Kanalbelegung (Patchliste) einer Veranstaltung: Welcher Ein- und Ausgang
// am Mischpult und an der Stagebox wird wofür benutzt?
//
// Diese Datei läuft im Browser UND auf dem Server. Sie enthält nur reine
// Funktionen (prüfen, zählen). Gespeichert wird über InventoryService
// (shared/inventory.js): createPatch, setPatchChannel …
//
// Aufbau:
//   data.patchDefaults = [ { name: 'Mischpult', inputs: 20, outputs: 20 }, … ]
//       Welche Geräte eine neue Kanalbelegung bekommt (Einstellungen).
//   event.patch = { devices: [ Device, … ] }
//       Fehlt bei Veranstaltungen, die noch keine Kanalbelegung haben.
//
// Ein Device ist ein Gerät mit nummerierten Anschlüssen, z. B. das Mischpult:
//   { id, name, inputs: 20, outputs: 20,
//     channels: [ { dir: 'in', n: 3, label: 'Gesang Lead', device: 'Shure SM58 (T-012)',
//                   itemId: '…' | null, phantom: false, note: '', updatedAt, updatedBy }, … ],
//     version, createdAt, updatedAt, updatedBy }
//
// Gespeichert werden nur belegte Kanäle. Wird die Anzahl der Eingänge
// verkleinert, bleiben Einträge dahinter erhalten (und werden als
// „außerhalb“ angezeigt), damit nichts aus Versehen verloren geht.

export const DIRECTIONS = ['in', 'out'];
export const DIRECTION_LABEL = { in: 'Eingänge', out: 'Ausgänge' };
export const MAX_PATCH_DEVICES = 12;
export const MAX_CHANNELS = 128;

/** So ist die AG ausgestattet – lässt sich in den Einstellungen ändern. */
export const DEFAULT_PATCH_DEVICES = Object.freeze([
  Object.freeze({ name: 'Mischpult', inputs: 20, outputs: 20 }),
  Object.freeze({ name: 'Stagebox', inputs: 20, outputs: 20 }),
]);

class PatchValidationError extends Error {
  constructor(message) { super(message); this.name = 'ValidationError'; this.status = 400; }
}

const str = (value, field, { required = false, max = 200 } = {}) => {
  const v = (value ?? '').toString().trim();
  if (required && !v) throw new PatchValidationError(`„${field}“ darf nicht leer sein.`);
  if (v.length > max) throw new PatchValidationError(`„${field}“ ist zu lang (max. ${max} Zeichen).`);
  return v;
};

function channelCount(value, field) {
  const n = Number(value ?? 0);
  if (!Number.isInteger(n) || n < 0 || n > MAX_CHANNELS) {
    throw new PatchValidationError(`„${field}“ muss eine ganze Zahl von 0 bis ${MAX_CHANNELS} sein.`);
  }
  return n;
}

/** Name und Anzahl der Anschlüsse eines Geräts. */
export function deviceFields(input = {}) {
  const fields = {
    name: str(input.name, 'Name', { required: true, max: 60 }),
    inputs: channelCount(input.inputs, 'Eingänge'),
    outputs: channelCount(input.outputs, 'Ausgänge'),
  };
  if (!fields.inputs && !fields.outputs) throw new PatchValidationError('Ein Gerät braucht mindestens einen Ein- oder Ausgang.');
  return fields;
}

/** Liste der Standard-Geräte (Einstellungen). */
export function sanitizePatchDefaults(list) {
  if (!Array.isArray(list)) throw new PatchValidationError('Bitte eine Liste von Geräten angeben.');
  if (list.length > MAX_PATCH_DEVICES) throw new PatchValidationError(`Höchstens ${MAX_PATCH_DEVICES} Geräte.`);
  return list.map((d) => deviceFields(d));
}

export const patchDefaults = (data) => (Array.isArray(data?.patchDefaults) ? data.patchDefaults : DEFAULT_PATCH_DEVICES.map((d) => ({ ...d })));

export function checkDirection(dir) {
  if (!DIRECTIONS.includes(dir)) throw new PatchValidationError('Unbekannte Richtung (erlaubt: in, out).');
  return dir;
}

export function checkChannelNumber(n) {
  const v = Number(n);
  if (!Number.isInteger(v) || v < 1 || v > MAX_CHANNELS) throw new PatchValidationError(`Kanal muss zwischen 1 und ${MAX_CHANNELS} liegen.`);
  return v;
}

const CHANNEL_KEYS = ['label', 'device', 'itemId', 'phantom', 'note'];

/**
 * Nur die mitgeschickten Felder eines Kanals (der Rest bleibt, wie er ist):
 * So können zwei Leute gleichzeitig verschiedene Spalten derselben Zeile
 * ausfüllen, ohne sich zu überschreiben.
 */
export function channelPatch(input = {}) {
  const out = {};
  if ('label' in input) out.label = str(input.label, 'Verwendung', { max: 80 });
  if ('device' in input) out.device = str(input.device, 'Gerät / Quelle', { max: 120 });
  if ('itemId' in input) out.itemId = input.itemId ? String(input.itemId) : null;
  if ('phantom' in input) out.phantom = Boolean(input.phantom);
  if ('note' in input) out.note = str(input.note, 'Notiz', { max: 300 });
  // Gerät als Text geändert, aber keine Verknüpfung mitgeschickt → Verknüpfung lösen.
  if ('device' in input && !('itemId' in input)) out.itemId = null;
  return out;
}

/** Ist in dem Kanal überhaupt etwas eingetragen? */
export const channelUsed = (c) => Boolean(c && (c.label || c.device || c.itemId || c.phantom || c.note));

/** Leerer Kanal mit allen Feldern. */
export const emptyChannel = (dir, n) => ({ dir, n, label: '', device: '', itemId: null, phantom: false, note: '' });

/** Kopie eines Kanals ohne Verwaltungsfelder (zum Übernehmen in andere Veranstaltungen). */
export const channelContent = (c) => Object.fromEntries(['dir', 'n', ...CHANNEL_KEYS].map((k) => [k, c[k] ?? emptyChannel(c.dir, c.n)[k]]));

export const patchDevices = (event) => event?.patch?.devices ?? [];

/** Count für eine Richtung: 20 Eingänge … */
export const deviceCount = (device, dir) => (dir === 'in' ? device.inputs : device.outputs);

/**
 * Alle Zeilen einer Richtung, 1 … Anzahl, plus belegte Kanäle dahinter
 * (falls die Anzahl verkleinert wurde). `outside: true` markiert diese.
 */
export function channelRows(device, dir) {
  const byN = new Map(device.channels.filter((c) => c.dir === dir).map((c) => [c.n, c]));
  const count = deviceCount(device, dir);
  const rows = [];
  for (let n = 1; n <= count; n += 1) rows.push({ ...emptyChannel(dir, n), ...byN.get(n), outside: false });
  for (const [n, c] of [...byN].sort((a, b) => a[0] - b[0])) if (n > count) rows.push({ ...emptyChannel(dir, n), ...c, outside: true });
  return rows;
}

/** { used, total, outside } für ein Gerät (beide Richtungen). */
export function deviceSummary(device) {
  const used = device.channels.filter(channelUsed);
  const outside = used.filter((c) => c.n > deviceCount(device, c.dir)).length;
  return {
    usedIn: used.filter((c) => c.dir === 'in' && c.n <= device.inputs).length,
    usedOut: used.filter((c) => c.dir === 'out' && c.n <= device.outputs).length,
    outside,
  };
}

/** Wie viele Kanäle sind bei der Veranstaltung insgesamt belegt? */
export const patchUsedCount = (event) => patchDevices(event)
  .reduce((sum, d) => sum + d.channels.filter(channelUsed).length, 0);

/** Alle Inventar-Einträge, die in der Kanalbelegung verknüpft sind (ohne Doppelte). */
export function patchItemIds(event) {
  const ids = new Set();
  for (const d of patchDevices(event)) for (const c of d.channels) if (c.itemId) ids.add(c.itemId);
  return [...ids];
}
