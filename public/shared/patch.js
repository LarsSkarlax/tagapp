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
//   { id, name, kind: 'mischpult', model: 'sq5' | undefined, inputs: 20, outputs: 20,
//     channels: [ { dir: 'in', n: 3, label: 'Gesang Lead', device: 'Shure SM58 (T-012)',
//                   itemId: '…' | null, phantom: false, note: '', updatedAt, updatedBy }, … ],
//     version, createdAt, updatedAt, updatedBy }
//
// Gespeichert werden nur belegte Kanäle. Wird die Anzahl der Eingänge
// verkleinert, bleiben Einträge dahinter erhalten (und werden als
// „außerhalb“ angezeigt), damit nichts aus Versehen verloren geht.
//
// Gerätetyp (`kind`): Mischpult, Stagebox, Funk … – nur fürs Symbol und die Auswahl.
// Modell (`model`): feste Gerätevorlage mit benannten Anschlüssen (DEVICE_MODELS,
// z. B. Allen&Heath SQ5: „ST1 L“, „USB“, „AES Out“). Kanal n ist dann der n-te
// Anschluss der Liste; Anzahl der Ein-/Ausgänge kommt aus dem Modell.

export const DIRECTIONS = ['in', 'out'];
export const DIRECTION_LABEL = { in: 'Eingänge', out: 'Ausgänge' };
export const MAX_PATCH_DEVICES = 12;
export const MAX_CHANNELS = 128;

/** Gerätetypen für Auswahl und Symbol. */
export const DEVICE_KINDS = Object.freeze({
  mischpult: { label: 'Mischpult', icon: 'sliders' },
  stagebox: { label: 'Stagebox', icon: 'plug' },
  funk: { label: 'Funk-Empfänger', icon: 'bolt' },
  monitor: { label: 'In-Ear / Monitor', icon: 'users' },
  sonstiges: { label: 'Sonstiges', icon: 'box' },
});

/** Aus dem Namen raten, wenn ein Gerät noch keinen Typ hat (ältere Daten). */
export function deviceKind(device) {
  if (device?.kind && DEVICE_KINDS[device.kind]) return device.kind;
  const n = (device?.name ?? '').toLowerCase();
  if (/stage ?box|stagebox|multicore|snake/.test(n)) return 'stagebox';
  if (/pult|mixer|sq ?\d|console/.test(n)) return 'mischpult';
  if (/funk|wireless|empfänger/.test(n)) return 'funk';
  if (/in-?ear|monitor/.test(n)) return 'monitor';
  return 'sonstiges';
}

/** So ist die AG ausgestattet – lässt sich unter Vorlagen ändern. */
export const DEFAULT_PATCH_DEVICES = Object.freeze([
  Object.freeze({ name: 'Mischpult', kind: 'mischpult', inputs: 20, outputs: 20 }),
  Object.freeze({ name: 'Stagebox', kind: 'stagebox', inputs: 20, outputs: 20 }),
]);

// Anschluss-Arten (für Gruppen-Überschriften und Kürzel in der Tabelle).
const XLR = 'XLR';
const JACK = 'Klinke 6,3 mm';
const MINI = 'Klinke 3,5 mm';
const USB = 'USB';
const AES = 'AES/EBU digital';

const ports = (conn, names, extra = {}) => names.map((name) => ({ name, conn, ...extra }));
const numbered = (from, to, prefix = '') => Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${from + i}`);

/**
 * Feste Gerätevorlagen mit benannten Anschlüssen. `phantom: true` = dort gibt es 48 V.
 * Neue Modelle einfach hier ergänzen (id nie ändern – sie steht in gespeicherten Daten).
 */
export const DEVICE_MODELS = Object.freeze([
  Object.freeze({
    id: 'sq5',
    name: 'Allen&Heath SQ5',
    kind: 'mischpult',
    ports: Object.freeze({
      in: Object.freeze([
        ...ports(XLR, numbered(1, 16), { phantom: true }),
        ...ports(USB, ['USB']),
        ...ports(MINI, ['ST3']),
        ...ports(JACK, ['ST1 L', 'ST1 R', 'ST2 L', 'ST2 R']),
      ]),
      out: Object.freeze([
        ...ports(XLR, numbered(1, 12)),
        ...ports(JACK, ['A Out', 'B Out']),
        ...ports(AES, ['AES Out']),
      ]),
    }),
  }),
]);

export const deviceModel = (id) => DEVICE_MODELS.find((m) => m.id === id) ?? null;

/** Kurzbeschreibung eines Modells: „16× XLR, USB, ST3 (3,5 mm), …“ */
export function modelSummary(model, dir) {
  const groups = [];
  for (const p of model.ports[dir]) {
    const last = groups.at(-1);
    if (last && last.conn === p.conn) last.names.push(p.name); else groups.push({ conn: p.conn, names: [p.name] });
  }
  return groups.map((g) => (g.names.length > 2 && g.names.every((n) => /^\d+$/.test(n))
    ? `${g.names.length}× ${g.conn}` : g.names.join(', ') === g.conn ? g.conn : `${g.names.join(', ')} (${g.conn})`)).join(' · ');
}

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

/**
 * Name, Typ, Modell und Anzahl der Anschlüsse eines Geräts.
 * Mit `model` kommen die Anschlüsse aus der Vorlage (Anzahl lässt sich nicht ändern).
 */
export function deviceFields(input = {}) {
  const model = input.model ? deviceModel(String(input.model)) : null;
  if (input.model && !model) throw new PatchValidationError('Unbekannte Gerätevorlage.');
  const kind = input.kind ? String(input.kind) : (model?.kind ?? '');
  if (kind && !DEVICE_KINDS[kind]) throw new PatchValidationError('Unbekannter Gerätetyp.');
  const fields = {
    name: str(input.name || model?.name, 'Name', { required: true, max: 60 }),
    ...(kind ? { kind } : {}),
    ...(model ? { model: model.id } : {}),
    inputs: model ? model.ports.in.length : channelCount(input.inputs, 'Eingänge'),
    outputs: model ? model.ports.out.length : channelCount(input.outputs, 'Ausgänge'),
  };
  if (!fields.inputs && !fields.outputs) throw new PatchValidationError('Ein Gerät braucht mindestens einen Ein- oder Ausgang.');
  return fields;
}

/**
 * Alles, was man beim Anlegen einer Kanalbelegung auswählen kann:
 * die Standard-Geräte aus den Vorlagen und die festen Modelle (z. B. SQ5).
 * key ist stabil für die Auswahl im Browser.
 */
export function deviceTemplates(defaults) {
  return [
    ...defaults.map((d, i) => ({ key: `default:${i}`, ...d, kind: deviceKind(d) })),
    ...DEVICE_MODELS.filter((m) => !defaults.some((d) => d.model === m.id))
      .map((m) => ({ key: `model:${m.id}`, ...deviceFields({ model: m.id }) })),
  ];
}

/**
 * Anschluss Nr. n eines Geräts: { name: 'ST1 L', conn: 'Klinke 6,3 mm', phantom }.
 * Ohne Modell ist der Name einfach die Nummer, 48 V gibt es an jedem Eingang.
 */
export function portInfo(device, dir, n) {
  const model = device?.model ? deviceModel(device.model) : null;
  const port = model?.ports[dir]?.[n - 1];
  if (port) return { name: port.name, conn: port.conn, phantom: Boolean(port.phantom) };
  return { name: String(n), conn: '', phantom: dir === 'in' };
}

/** Kurzer Name für Auswahllisten: „Ein 3“, „Aus 2“, „Ein ST1 L“. */
export const portLabel = (device, dir, n) => `${dir === 'in' ? 'Ein' : 'Aus'} ${portInfo(device, dir, n).name}`;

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
  const port = (n) => portInfo(device, dir, n);
  for (let n = 1; n <= count; n += 1) rows.push({ ...emptyChannel(dir, n), ...byN.get(n), outside: false, port: port(n) });
  for (const [n, c] of [...byN].sort((a, b) => a[0] - b[0])) if (n > count) rows.push({ ...emptyChannel(dir, n), ...c, outside: true, port: port(n) });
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
