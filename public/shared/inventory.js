// Fachlogik der Inventar-App.
//
// Diese Datei läuft unverändert im Browser UND auf dem Server (Node.js).
// Sie kennt keinen Speicherort, sondern bekommt einen "Store" übergeben:
//
//   store.read()            -> Promise<Daten>   (nur lesen, Kopie)
//   store.transaction(fn)   -> Promise<Ergebnis> (fn darf Daten verändern)
//
// Daten = { schemaVersion, revision, items: [], events: [] }
//
// Zwei getrennte Bereiche:
//   - Inventar (items):        die Geräte der AG
//   - Veranstaltungen (events): je Veranstaltung Details, die mitgenommenen
//     Geräte und die Rückkontrolle. Weitere Bausteine (Packliste, Team,
//     Ablaufplan …) kommen später als zusätzliche Felder einer Veranstaltung dazu.
//
// Jeder Datensatz hat eine `id` (UUID) und eine `version`. Wer etwas ändert,
// schickt die Version mit, die er zuletzt gesehen hat. Passt sie nicht mehr,
// hat jemand anderes inzwischen geändert -> ConflictError. Das ist die
// Vorbereitung dafür, dass später mehrere Geräte gleichzeitig arbeiten.

export const SCHEMA_VERSION = 2;

export const CONDITIONS = ['ok', 'defekt', 'reparatur', 'ausgemustert'];
export const CONDITION_LABEL = { ok: 'In Ordnung', defekt: 'Defekt', reparatur: 'In Reparatur', ausgemustert: 'Ausgemustert' };

export const RETURN_STATUSES = ['offen', 'vorhanden', 'fehlt', 'beschaedigt'];
export const RETURN_STATUS_LABEL = { offen: 'Offen', vorhanden: 'Vorhanden', fehlt: 'Fehlt', beschaedigt: 'Beschädigt' };

export class ValidationError extends Error {
  constructor(message) { super(message); this.name = 'ValidationError'; this.status = 400; }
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
  return { schemaVersion: SCHEMA_VERSION, revision: 0, items: [], events: [] };
}

/**
 * Bringt ältere Datenstände auf das aktuelle Format. Wird beim Laden und
 * beim Einlesen einer Sicherung aufgerufen. Neue Formatänderungen hier als
 * weiteren Schritt ergänzen.
 */
export function migrate(input) {
  const data = { ...emptyData(), ...input };
  if ((data.schemaVersion ?? 1) < 2) {
    // v1 hatte "Kontrollen" (checks) ohne eigene Veranstaltung.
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
    data.schemaVersion = 2;
  }
  return data;
}

const now = () => new Date().toISOString();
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

function isoDate(value, field) {
  const v = text(value, field, { max: 10 });
  if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new ValidationError(`„${field}“ muss ein Datum (JJJJ-MM-TT) sein.`);
  return v;
}

/** Prüft und normalisiert die Felder eines Inventar-Eintrags. */
export function sanitizeItem(input) {
  const condition = input.condition ?? 'ok';
  if (!CONDITIONS.includes(condition)) throw new ValidationError(`Unbekannter Zustand: ${condition}`);
  return {
    name: text(input.name, 'Name', { required: true, max: 120 }),
    category: text(input.category, 'Kategorie', { max: 60 }),
    quantity: count(input.quantity, 'Anzahl'),
    location: text(input.location, 'Lagerort', { max: 120 }),
    inventoryNumber: text(input.inventoryNumber, 'Inventarnummer', { max: 60 }),
    condition,
    notes: text(input.notes, 'Notizen', { max: 2000 }),
  };
}

/** Prüft und normalisiert die Grunddaten einer Veranstaltung. */
export function sanitizeEvent(input) {
  return {
    title: text(input.title, 'Veranstaltung', { required: true, max: 120 }),
    date: isoDate(input.date, 'Datum'),
    location: text(input.location, 'Ort', { max: 120 }),
    notes: text(input.notes, 'Notizen', { max: 4000 }),
  };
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

function touch(record, ts = now()) {
  record.version += 1;
  record.updatedAt = ts;
}

/** Gerät als Eintrag in einer Veranstaltung (Momentaufnahme von Name usw.). */
function eventItemFrom(item, ts) {
  return {
    itemId: item.id,
    name: item.name,
    category: item.category,
    inventoryNumber: item.inventoryNumber,
    quantity: item.quantity,
    returned: null,
    status: 'offen',
    note: '',
    updatedAt: ts,
  };
}

function assertReturnCheckOpen(event) {
  if (event.returnCheck.completedAt) {
    throw new ValidationError('Die Rückkontrolle dieser Veranstaltung ist bereits abgeschlossen.');
  }
}

export class InventoryService {
  constructor(store) {
    this.store = store;
  }

  async revision() {
    return (await this.store.read()).revision;
  }

  // ======================= Inventar =======================

  async listItems() {
    const { items } = await this.store.read();
    return items.sort((a, b) => a.category.localeCompare(b.category, 'de') || a.name.localeCompare(b.name, 'de'));
  }

  async getItem(id) {
    return find((await this.store.read()).items, id, 'Eintrag');
  }

  async createItem(input) {
    const fields = sanitizeItem(input);
    return this.store.transaction((data) => {
      const ts = now();
      const item = { id: newId(), ...fields, version: 1, createdAt: ts, updatedAt: ts };
      data.items.push(item);
      return item;
    });
  }

  async updateItem(id, input, expectedVersion) {
    return this.store.transaction((data) => {
      const item = find(data.items, id, 'Eintrag');
      checkVersion(item, expectedVersion, 'Dieser Eintrag');
      Object.assign(item, sanitizeItem({ ...item, ...input }));
      touch(item);
      return item;
    });
  }

  async deleteItem(id, expectedVersion) {
    return this.store.transaction((data) => {
      const item = find(data.items, id, 'Eintrag');
      checkVersion(item, expectedVersion, 'Dieser Eintrag');
      data.items = data.items.filter((i) => i.id !== id);
      return { id };
    });
  }

  // ======================= Veranstaltungen =======================

  /** Neueste/kommende zuerst. */
  async listEvents() {
    const { events } = await this.store.read();
    return events.sort((a, b) => (b.date || b.createdAt).localeCompare(a.date || a.createdAt));
  }

  async getEvent(id) {
    return find((await this.store.read()).events, id, 'Veranstaltung');
  }

  /** `itemIds` (optional): Geräte, die gleich mit eingeplant werden. */
  async createEvent(input = {}) {
    const fields = sanitizeEvent(input);
    return this.store.transaction((data) => {
      const ts = now();
      const items = (input.itemIds ?? []).map((id) => eventItemFrom(find(data.items, id, 'Eintrag'), ts));
      const event = {
        id: newId(), ...fields, items,
        returnCheck: { completedAt: null },
        version: 1, createdAt: ts, updatedAt: ts,
      };
      data.events.push(event);
      return event;
    });
  }

  async updateEvent(id, input, expectedVersion) {
    return this.store.transaction((data) => {
      const event = find(data.events, id, 'Veranstaltung');
      checkVersion(event, expectedVersion, 'Diese Veranstaltung');
      Object.assign(event, sanitizeEvent({ ...event, ...input }));
      touch(event);
      return event;
    });
  }

  async deleteEvent(id) {
    return this.store.transaction((data) => {
      find(data.events, id, 'Veranstaltung');
      data.events = data.events.filter((e) => e.id !== id);
      return { id };
    });
  }

  /**
   * Legt fest, welche Geräte bei der Veranstaltung dabei sind. Bereits
   * eingeplante Geräte behalten ihre Angaben (Anzahl, Rückkontrolle).
   */
  async setEventItems(id, itemIds, expectedVersion) {
    if (!Array.isArray(itemIds)) throw new ValidationError('Bitte eine Liste von Geräten angeben.');
    return this.store.transaction((data) => {
      const event = find(data.events, id, 'Veranstaltung');
      checkVersion(event, expectedVersion, 'Diese Veranstaltung');
      assertReturnCheckOpen(event);
      const ts = now();
      const existing = new Map(event.items.map((e) => [e.itemId, e]));
      event.items = [...new Set(itemIds)].map((itemId) => existing.get(itemId) ?? eventItemFrom(find(data.items, itemId, 'Eintrag'), ts));
      touch(event, ts);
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
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      assertReturnCheckOpen(event);
      const entry = event.items.find((e) => e.itemId === itemId);
      if (!entry) throw new NotFoundError('Gerät gehört nicht zu dieser Veranstaltung.');
      if (quantity !== undefined) entry.quantity = count(quantity, 'Anzahl');
      if (status !== undefined) {
        if (!RETURN_STATUSES.includes(status)) throw new ValidationError(`Unbekannter Status: ${status}`);
        entry.status = status;
        if (status === 'vorhanden' && returned === undefined) entry.returned = entry.quantity;
        if (status === 'offen' && returned === undefined) entry.returned = null;
      }
      if (returned !== undefined) {
        entry.returned = returned === null || returned === '' ? null : count(returned, 'Zurück');
        if (entry.returned !== null && status === undefined) {
          entry.status = entry.returned >= entry.quantity ? 'vorhanden' : 'fehlt';
        }
      }
      if (note !== undefined) entry.note = text(note, 'Notiz', { max: 500 });
      entry.updatedAt = now();
      touch(event, entry.updatedAt);
      return event;
    });
  }

  /**
   * Schließt die Rückkontrolle ab. Noch offene Geräte werden – wenn gewünscht –
   * als „fehlt“ markiert. Beschädigte Geräte können direkt im Inventar auf
   * „defekt“ gesetzt werden.
   */
  async completeReturnCheck(eventId, { markOpenAsMissing = false, markDamagedAsDefect = false } = {}) {
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      if (event.returnCheck.completedAt) return event;
      if (!event.items.length) throw new ValidationError('Bei dieser Veranstaltung sind noch keine Geräte eingeplant.');
      const open = event.items.filter((e) => e.status === 'offen');
      if (open.length && !markOpenAsMissing) {
        throw new ValidationError(`Es sind noch ${open.length} Geräte nicht abgehakt.`);
      }
      const ts = now();
      for (const e of open) { e.status = 'fehlt'; e.returned = e.returned ?? 0; e.updatedAt = ts; }
      if (markDamagedAsDefect) {
        for (const e of event.items.filter((x) => x.status === 'beschaedigt')) {
          const item = data.items.find((i) => i.id === e.itemId);
          if (item && item.condition === 'ok') {
            item.condition = 'defekt';
            item.notes = [item.notes, `Beschädigt bei „${event.title}“${event.date ? ` (${event.date})` : ''}${e.note ? `: ${e.note}` : ''}`]
              .filter(Boolean).join('\n');
            touch(item, ts);
          }
        }
      }
      event.returnCheck.completedAt = ts;
      touch(event, ts);
      return event;
    });
  }

  /** Rückkontrolle wieder öffnen, z. B. wenn ein fehlendes Kabel doch auftaucht. */
  async reopenReturnCheck(eventId) {
    return this.store.transaction((data) => {
      const event = find(data.events, eventId, 'Veranstaltung');
      event.returnCheck.completedAt = null;
      touch(event);
      return event;
    });
  }

  // ======================= Import / Export =======================

  async exportData() {
    return this.store.read();
  }

  /** Ersetzt den kompletten Bestand durch eine importierte Datei. */
  async importData(imported) {
    if (!imported || !Array.isArray(imported.items) || !(Array.isArray(imported.events) || Array.isArray(imported.checks))) {
      throw new ValidationError('Die Datei ist keine gültige Inventar-Datei.');
    }
    const clean = migrate(imported);
    return this.store.transaction((data) => {
      data.schemaVersion = clean.schemaVersion;
      data.items = clean.items;
      data.events = clean.events;
      return { items: data.items.length, events: data.events.length };
    });
  }
}

/** Zählt die Geräte einer Veranstaltung nach Rückkontroll-Status. */
export function summarizeReturnCheck(event) {
  const s = { total: event.items.length, offen: 0, vorhanden: 0, fehlt: 0, beschaedigt: 0 };
  for (const e of event.items) s[e.status] += 1;
  return s;
}
