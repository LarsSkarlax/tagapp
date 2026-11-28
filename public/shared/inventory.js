// Fachlogik der Inventar-App.
//
// Diese Datei läuft unverändert im Browser UND auf dem Server (Node.js).
// Sie kennt keinen Speicherort, sondern bekommt einen "Store" übergeben:
//
//   store.read()            -> Promise<Daten>   (nur lesen, Kopie)
//   store.transaction(fn)   -> Promise<Ergebnis> (fn darf Daten verändern)
//
// Daten = { schemaVersion, revision, items: [], checks: [] }
//
// Jeder Datensatz hat eine `id` (UUID) und eine `version`. Wer etwas ändert,
// schickt die Version mit, die er zuletzt gesehen hat. Passt sie nicht mehr,
// hat jemand anderes inzwischen geändert -> ConflictError. Das ist die
// Vorbereitung dafür, dass später mehrere Geräte gleichzeitig arbeiten.

export const CONDITIONS = ['ok', 'defekt', 'reparatur', 'ausgemustert'];
export const CHECK_STATUSES = ['offen', 'vorhanden', 'fehlt', 'beschaedigt'];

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
  return { schemaVersion: 1, revision: 0, items: [], checks: [] };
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

function checkVersion(record, expectedVersion, what) {
  if (expectedVersion !== undefined && expectedVersion !== null && Number(expectedVersion) !== record.version) {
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

export class InventoryService {
  constructor(store) {
    this.store = store;
  }

  async revision() {
    return (await this.store.read()).revision;
  }

  // ---------- Inventar ----------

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
      const fields = sanitizeItem({ ...item, ...input });
      Object.assign(item, fields, { version: item.version + 1, updatedAt: now() });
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

  // ---------- Kontrollen nach Veranstaltungen ----------

  async listChecks() {
    const { checks } = await this.store.read();
    return checks.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getCheck(id) {
    return find((await this.store.read()).checks, id, 'Kontrolle');
  }

  /**
   * Legt eine neue Kontrolle an (z. B. „Abiball 2027“).
   * `itemIds`: welche Geräte mit waren. Ohne Angabe: alles, was nicht ausgemustert ist.
   * Name und Anzahl werden als Momentaufnahme gespeichert, damit alte
   * Kontrollen lesbar bleiben, auch wenn ein Eintrag später geändert wird.
   */
  async createCheck({ title, eventDate, itemIds } = {}) {
    const cleanTitle = text(title, 'Veranstaltung', { required: true, max: 120 });
    const cleanDate = text(eventDate, 'Datum', { max: 10 });
    return this.store.transaction((data) => {
      const chosen = itemIds?.length
        ? itemIds.map((id) => find(data.items, id, 'Eintrag'))
        : data.items.filter((i) => i.condition !== 'ausgemustert');
      if (!chosen.length) throw new ValidationError('Es gibt noch keine Geräte, die kontrolliert werden können.');
      const ts = now();
      const check = {
        id: newId(),
        title: cleanTitle,
        eventDate: cleanDate,
        status: 'laufend',
        entries: chosen.map((i) => ({
          itemId: i.id,
          name: i.name,
          category: i.category,
          inventoryNumber: i.inventoryNumber,
          expected: i.quantity,
          returned: null,
          status: 'offen',
          note: '',
          updatedAt: ts,
        })),
        version: 1,
        createdAt: ts,
        updatedAt: ts,
        completedAt: null,
      };
      data.checks.push(check);
      return check;
    });
  }

  /**
   * Hakt EIN Gerät in einer Kontrolle ab. Absichtlich ohne Versionsprüfung
   * der ganzen Kontrolle: So können mehrere Leute parallel verschiedene
   * Geräte abhaken, ohne sich gegenseitig zu blockieren.
   */
  async updateCheckEntry(checkId, itemId, { status, returned, note }) {
    return this.store.transaction((data) => {
      const check = find(data.checks, checkId, 'Kontrolle');
      if (check.status === 'abgeschlossen') throw new ValidationError('Diese Kontrolle ist bereits abgeschlossen.');
      const entry = check.entries.find((e) => e.itemId === itemId);
      if (!entry) throw new NotFoundError('Gerät gehört nicht zu dieser Kontrolle.');
      if (status !== undefined) {
        if (!CHECK_STATUSES.includes(status)) throw new ValidationError(`Unbekannter Status: ${status}`);
        entry.status = status;
        if (status === 'vorhanden' && returned === undefined) entry.returned = entry.expected;
        if (status === 'offen' && returned === undefined) entry.returned = null;
      }
      if (returned !== undefined) {
        entry.returned = returned === null || returned === '' ? null : count(returned, 'Zurück');
        if (entry.returned !== null && status === undefined) {
          entry.status = entry.returned >= entry.expected ? 'vorhanden' : 'fehlt';
        }
      }
      if (note !== undefined) entry.note = text(note, 'Notiz', { max: 500 });
      entry.updatedAt = now();
      check.version += 1;
      check.updatedAt = entry.updatedAt;
      return check;
    });
  }

  /**
   * Schließt eine Kontrolle ab. Noch offene Geräte werden – wenn gewünscht –
   * als „fehlt“ markiert. Beschädigte Geräte können direkt im Inventar auf
   * „defekt“ gesetzt werden.
   */
  async completeCheck(checkId, { markOpenAsMissing = false, markDamagedAsDefect = false } = {}) {
    return this.store.transaction((data) => {
      const check = find(data.checks, checkId, 'Kontrolle');
      if (check.status === 'abgeschlossen') return check;
      const open = check.entries.filter((e) => e.status === 'offen');
      if (open.length && !markOpenAsMissing) {
        throw new ValidationError(`Es sind noch ${open.length} Geräte nicht abgehakt.`);
      }
      const ts = now();
      for (const e of open) { e.status = 'fehlt'; e.returned = e.returned ?? 0; e.updatedAt = ts; }
      if (markDamagedAsDefect) {
        for (const e of check.entries.filter((x) => x.status === 'beschaedigt')) {
          const item = data.items.find((i) => i.id === e.itemId);
          if (item && item.condition === 'ok') {
            item.condition = 'defekt';
            item.notes = [item.notes, `Beschädigt bei „${check.title}“${check.eventDate ? ` (${check.eventDate})` : ''}${e.note ? `: ${e.note}` : ''}`]
              .filter(Boolean).join('\n');
            item.version += 1;
            item.updatedAt = ts;
          }
        }
      }
      check.status = 'abgeschlossen';
      check.completedAt = ts;
      check.updatedAt = ts;
      check.version += 1;
      return check;
    });
  }

  async deleteCheck(checkId) {
    return this.store.transaction((data) => {
      find(data.checks, checkId, 'Kontrolle');
      data.checks = data.checks.filter((c) => c.id !== checkId);
      return { id: checkId };
    });
  }

  // ---------- Import / Export ----------

  async exportData() {
    return this.store.read();
  }

  /** Ersetzt den kompletten Bestand durch eine importierte Datei. */
  async importData(imported) {
    if (!imported || !Array.isArray(imported.items) || !Array.isArray(imported.checks)) {
      throw new ValidationError('Die Datei ist keine gültige Inventar-Datei.');
    }
    return this.store.transaction((data) => {
      data.schemaVersion = imported.schemaVersion ?? 1;
      data.items = imported.items;
      data.checks = imported.checks;
      return { items: data.items.length, checks: data.checks.length };
    });
  }
}

/** Kleine Zusammenfassung einer Kontrolle für die Anzeige. */
export function summarizeCheck(check) {
  const s = { total: check.entries.length, offen: 0, vorhanden: 0, fehlt: 0, beschaedigt: 0 };
  for (const e of check.entries) s[e.status] += 1;
  return s;
}
