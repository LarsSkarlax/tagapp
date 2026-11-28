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
//   - Inventar (items):          die Geräte der AG
//   - Lager (locations):         Lagerorte als Baum, z. B. Kabelwagen 1 › Box 3
//   - Veranstaltungen (events):  Details, mitgenommene Geräte, Rückkontrolle.
//                                Weitere Bausteine (Packliste, Team …) kommen
//                                später als zusätzliche Felder dazu.
//   - Benutzer (users, sessions) und Verlauf (history)
//
// Regeln:
//   - Lesen darf jeder, Ändern nur, wer angemeldet ist.
//   - Benutzerverwaltung und Sicherungen nur Admins.
//   - Jede Änderung landet im Verlauf (wer, wann, was).
//   - Jeder Datensatz hat `id` (UUID) und `version`. Wer einen veralteten
//     Stand speichern will, bekommt einen ConflictError statt still die
//     Änderung eines anderen zu überschreiben.

import { hashPassword, verifyPassword, randomHex, sha256 } from './auth.js';

export const SCHEMA_VERSION = 3;

export const CONDITIONS = ['ok', 'defekt', 'reparatur', 'ausgemustert'];
export const CONDITION_LABEL = { ok: 'In Ordnung', defekt: 'Defekt', reparatur: 'In Reparatur', ausgemustert: 'Ausgemustert' };

export const RETURN_STATUSES = ['offen', 'vorhanden', 'fehlt', 'beschaedigt'];
export const RETURN_STATUS_LABEL = { offen: 'Offen', vorhanden: 'Vorhanden', fehlt: 'Fehlt', beschaedigt: 'Beschädigt' };

export const ROLES = ['mitglied', 'admin'];
export const ROLE_LABEL = { mitglied: 'Mitglied', admin: 'Admin' };

export const ITEM_FIELD_LABEL = {
  name: 'Name', category: 'Kategorie', quantity: 'Anzahl', locationId: 'Lagerort', locationDetail: 'Platz',
  inventoryNumber: 'Inventarnummer', manufacturer: 'Hersteller', model: 'Modell', serialNumber: 'Seriennummer',
  condition: 'Zustand', notes: 'Notizen',
};

export const MAX_IMAGES_PER_ITEM = 12;

const SESSION_DAYS = 30;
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
    items: [], locations: [], events: [], users: [], sessions: [], history: [],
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
  for (const key of ['items', 'locations', 'events', 'users', 'sessions', 'history']) data[key] ??= [];
  for (const item of data.items) item.images ??= [];
  data.schemaVersion = v;
  return data;
}

// ---------- kleine Helfer ----------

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
  const { id, username, displayName, role, active, createdAt, updatedAt, version } = u;
  return { id, username, displayName, role, active, createdAt, updatedAt, version };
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

// ---------- Felder prüfen ----------

/** Prüft und normalisiert die Felder eines Inventar-Eintrags. */
export function sanitizeItem(input) {
  const condition = input.condition ?? 'ok';
  if (!CONDITIONS.includes(condition)) throw new ValidationError(`Unbekannter Zustand: ${condition}`);
  return {
    name: text(input.name, 'Name', { required: true, max: 120 }),
    category: text(input.category, 'Kategorie', { max: 60 }),
    quantity: count(input.quantity, 'Anzahl'),
    locationId: input.locationId ? String(input.locationId) : null,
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
    location: text(input.location, 'Ort', { max: 120 }),
    notes: text(input.notes, 'Notizen', { max: 4000 }),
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
  if (typeof pw !== 'string' || pw.length < 6) throw new ValidationError('Das Passwort muss mindestens 6 Zeichen lang sein.');
  if (pw.length > 200) throw new ValidationError('Das Passwort ist zu lang.');
  return pw;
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
    if (field === 'condition') return CONDITION_LABEL[value] ?? value;
    return value === '' || value === null || value === undefined ? '–' : String(value);
  };
  const changes = [];
  for (const field of Object.keys(ITEM_FIELD_LABEL)) {
    if (before[field] === after[field]) continue;
    if (field === 'notes') changes.push('Notizen geändert');
    else changes.push(`${ITEM_FIELD_LABEL[field]}: ${show(field, before[field])} → ${show(field, after[field])}`);
  }
  return changes.join(', ');
}

// ======================================================================

export class InventoryService {
  constructor(store, { actor } = {}) {
    this.store = store;
    this.actor = actor ?? (() => null);
  }

  async revision() {
    return (await this.store.read()).revision;
  }

  // ---------- Rechte ----------

  async #requireUser() {
    const user = await this.actor();
    if (!user) throw new AuthError();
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

  // ======================= Anmeldung & Benutzer =======================

  async hasUsers() {
    return (await this.store.read()).users.length > 0;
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
    await this.store.transaction((data) => {
      const ts = Date.now();
      data.sessions = data.sessions.filter((s) => s.expiresAt > ts);
      data.sessions.push({ tokenHash, userId: user.id, createdAt: new Date(ts).toISOString(), expiresAt: ts + SESSION_DAYS * 86400000 });
    });
    return { token, user: publicUser(user) };
  }

  async logout(token) {
    if (!token) return { ok: true };
    const tokenHash = await sha256(token);
    await this.store.transaction((data) => { data.sessions = data.sessions.filter((s) => s.tokenHash !== tokenHash); });
    return { ok: true };
  }

  /** Wer gehört zu diesem Token? -> Benutzer oder null */
  async userForToken(token) {
    if (!token) return null;
    const tokenHash = await sha256(token);
    const data = await this.store.read();
    const session = data.sessions.find((s) => s.tokenHash === tokenHash && s.expiresAt > Date.now());
    const user = session && data.users.find((u) => u.id === session.userId && u.active);
    return publicUser(user);
  }

  async listUsers() {
    await this.#requireUser();
    const { users } = await this.store.read();
    return users.map(publicUser).sort((a, b) => a.displayName.localeCompare(b.displayName, 'de'));
  }

  async createUser({ username, displayName, password, role = 'mitglied' } = {}) {
    const admin = await this.#requireAdmin();
    if (!ROLES.includes(role)) throw new ValidationError(`Unbekannte Rolle: ${role}`);
    const fields = { username: sanitizeUsername(username), displayName: text(displayName, 'Name', { required: true, max: 60 }) };
    const pw = await hashPassword(checkPassword(password));
    return this.store.transaction((data) => {
      if (data.users.some((u) => u.username === fields.username)) throw new ValidationError('Diesen Benutzernamen gibt es schon.');
      const ts = now();
      const user = { id: newId(), ...fields, role, active: true, password: pw, version: 1, createdAt: ts, updatedAt: ts };
      data.users.push(user);
      this.#log(data, admin, { type: 'user', entityId: user.id, entityName: user.displayName, action: 'create', text: `Benutzer angelegt (${ROLE_LABEL[role]})` });
      return publicUser(user);
    });
  }

  /**
   * Admins dürfen Name, Rolle, aktiv und Passwort aller ändern.
   * Alle anderen nur den eigenen Namen und das eigene Passwort
   * (dafür muss das aktuelle Passwort mitgeschickt werden).
   */
  async updateUser(id, input = {}, expectedVersion) {
    const actor = await this.#requireUser();
    const isAdmin = actor.role === 'admin';
    const self = actor.id === id;
    if (!isAdmin && !self) throw new ForbiddenError();
    if (!isAdmin && (input.role !== undefined || input.active !== undefined)) throw new ForbiddenError();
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

    return this.store.transaction((data) => {
      const user = find(data.users, id, 'Benutzer');
      checkVersion(user, expectedVersion, 'Dieser Benutzer');
      const changes = [];
      if (input.displayName !== undefined) {
        const v = text(input.displayName, 'Name', { required: true, max: 60 });
        if (v !== user.displayName) { changes.push(`Name: ${user.displayName} → ${v}`); user.displayName = v; }
      }
      if (input.role !== undefined && input.role !== user.role) { changes.push(`Rolle: ${ROLE_LABEL[user.role]} → ${ROLE_LABEL[input.role]}`); user.role = input.role; }
      if (input.active !== undefined && Boolean(input.active) !== user.active) {
        user.active = Boolean(input.active);
        changes.push(user.active ? 'wieder aktiviert' : 'deaktiviert');
        if (!user.active) data.sessions = data.sessions.filter((s) => s.userId !== user.id);
      }
      if (pw) { user.password = pw; changes.push('Passwort geändert'); }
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
    await this.#requireUser();
    const { history } = await this.store.read();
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
    return (await this.store.read()).locations;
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
      this.#log(data, user, {
        type: 'location', entityId: id, entityName: path, action: 'delete', relatedIds: moved.map((i) => i.id),
        text: moved.length ? `Lagerort gelöscht, ${moved.length} Geräte eine Ebene höher verschoben` : 'Lagerort gelöscht',
      });
      return { id, movedItems: moved.length };
    });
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
    const user = await this.#requireUser();
    const fields = sanitizeItem(input);
    return this.store.transaction((data) => {
      if (fields.locationId) find(data.locations, fields.locationId, 'Lagerort');
      const ts = now();
      const item = { id: newId(), ...fields, images: [], version: 1, createdAt: ts, updatedAt: ts, updatedBy: userRef(user) };
      data.items.push(item);
      const where = fields.locationId ? ` in ${locationIndex(data.locations).path(fields.locationId)}` : '';
      this.#log(data, user, { type: 'item', entityId: item.id, entityName: item.name, action: 'create', text: `Gerät angelegt (${item.quantity}×${where})` });
      return item;
    });
  }

  async updateItem(id, input, expectedVersion) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const item = find(data.items, id, 'Eintrag');
      checkVersion(item, expectedVersion, 'Dieser Eintrag');
      const fields = sanitizeItem({ ...item, ...input });
      if (fields.locationId) find(data.locations, fields.locationId, 'Lagerort');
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
      this.#log(data, user, { type: 'item', entityId: id, entityName: item.name, action: 'delete', text: 'Gerät gelöscht' });
      // Die Fotos selbst liegen woanders; der Aufrufer räumt sie anhand dieser Liste weg.
      return { id, images: item.images ?? [] };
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
    const { events } = await this.store.read();
    return events.sort((a, b) => (b.date || b.createdAt).localeCompare(a.date || a.createdAt));
  }

  async getEvent(id) {
    return find((await this.store.read()).events, id, 'Veranstaltung');
  }

  /** `itemIds` (optional): Geräte, die gleich mit eingeplant werden. */
  async createEvent(input = {}) {
    const user = await this.#requireUser();
    const fields = sanitizeEvent(input);
    return this.store.transaction((data) => {
      const ts = now();
      const items = (input.itemIds ?? []).map((id) => eventItemFrom(find(data.items, id, 'Eintrag'), ts));
      const event = {
        id: newId(), ...fields, items,
        returnCheck: { completedAt: null, completedBy: null },
        version: 1, createdAt: ts, updatedAt: ts, updatedBy: userRef(user),
      };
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
      touch(event, user);
      this.#log(data, user, { type: 'event', entityId: id, entityName: event.title, action: 'update', text: 'Details geändert' });
      return event;
    });
  }

  async deleteEvent(id) {
    const user = await this.#requireUser();
    return this.store.transaction((data) => {
      const event = find(data.events, id, 'Veranstaltung');
      data.events = data.events.filter((e) => e.id !== id);
      this.#log(data, user, { type: 'event', entityId: id, entityName: event.title, action: 'delete', text: 'Veranstaltung gelöscht' });
      return { id };
    });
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
      if (entry.status !== before.status || entry.returned !== before.returned) {
        entry.checkedBy = entry.status === 'offen' ? null : userRef(user);
      }
      touch(event, user, entry.updatedAt);

      const parts = [];
      if (entry.quantity !== before.quantity) parts.push(`Anzahl ${before.quantity} → ${entry.quantity}`);
      if (entry.status !== before.status) parts.push(`als „${RETURN_STATUS_LABEL[entry.status]}“ markiert`);
      if (entry.returned !== before.returned && entry.returned !== null) parts.push(`${entry.returned} von ${entry.quantity} zurück`);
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
   * Schließt die Rückkontrolle ab. Noch offene Geräte werden – wenn gewünscht –
   * als „fehlt“ markiert. Beschädigte Geräte können direkt im Inventar auf
   * „defekt“ gesetzt werden.
   */
  async completeReturnCheck(eventId, { markOpenAsMissing = false, markDamagedAsDefect = false } = {}) {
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
      event.returnCheck = { completedAt: ts, completedBy: userRef(user) };
      touch(event, user, ts);
      const s = summarizeReturnCheck(event);
      this.#log(data, user, {
        type: 'event', entityId: eventId, entityName: event.title, action: 'complete',
        relatedIds: event.items.filter((e) => e.status !== 'vorhanden').map((e) => e.itemId),
        text: `Rückkontrolle abgeschlossen: ${s.vorhanden} vorhanden, ${s.fehlt} fehlt, ${s.beschaedigt} beschädigt${open.length ? ` (${open.length} offene als fehlend markiert)` : ''}`,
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
      for (const key of ['items', 'locations', 'events', 'users', 'history']) data[key] = clean[key];
      const ids = new Set(data.users.map((u) => u.id));
      data.sessions = data.sessions.filter((s) => ids.has(s.userId));
      this.#log(data, actor, { type: 'backup', entityId: null, entityName: 'Sicherung', action: 'import', text: `Sicherung eingelesen (${data.items.length} Geräte, ${data.events.length} Veranstaltungen)` });
      return { items: data.items.length, events: data.events.length, users: data.users.length };
    });
  }
}

/** Zählt die Geräte einer Veranstaltung nach Rückkontroll-Status. */
export function summarizeReturnCheck(event) {
  const s = { total: event.items.length, offen: 0, vorhanden: 0, fehlt: 0, beschaedigt: 0 };
  for (const e of event.items) s[e.status] += 1;
  return s;
}
