import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  InventoryService, ConflictError, ValidationError, NotFoundError, AuthError, ForbiddenError,
  migrate, emptyData, attachmentInfo, sanitizeFileName, MAX_ATTACHMENT_BYTES, summarizeReturnCheck, locationIndex, placeIndex, stockStatus, needsRestock, amountText, eventConsumption,
} from '../public/shared/inventory.js';
import { MemoryStore } from './memory-store.js';
import { GUIDE_ID, GUIDE_REVISION } from '../public/shared/guide.js';

const ADMIN = { id: 'u-admin', username: 'admin', displayName: 'Ada Admin', role: 'admin', active: true };
const setup = (actor = ADMIN, store = new MemoryStore()) => new InventoryService(store, { actor: () => actor });

test('Gerät anlegen, bearbeiten, löschen', async () => {
  const s = setup();
  const item = await s.createItem({ name: '  SM58  ', category: 'Mikrofone', quantity: 4 });
  assert.equal(item.name, 'SM58');
  assert.equal(item.version, 1);
  assert.equal(item.condition, 'ok');

  const updated = await s.updateItem(item.id, { locationDetail: 'Schrank 1' }, 1);
  assert.equal(updated.version, 2);
  assert.equal(updated.locationDetail, 'Schrank 1');
  assert.equal(updated.quantity, 4);

  await s.deleteItem(item.id, 2);
  assert.deepEqual(await s.listItems(), []);
});

test('Validierung', async () => {
  const s = setup();
  await assert.rejects(s.createItem({ name: '' }), ValidationError);
  await assert.rejects(s.createItem({ name: 'X', quantity: -1 }), ValidationError);
  await assert.rejects(s.createItem({ name: 'X', quantity: 1.5 }), ValidationError);
  await assert.rejects(s.createItem({ name: 'X', condition: 'kaputt' }), ValidationError);
  await assert.rejects(s.getItem('gibtsnicht'), NotFoundError);
});

test('Konflikt, wenn zwei Geräte denselben Eintrag ändern', async () => {
  const s = setup();
  const item = await s.createItem({ name: 'Mischpult' });
  await s.updateItem(item.id, { notes: 'Gerät A' }, 1);
  await assert.rejects(s.updateItem(item.id, { notes: 'Gerät B' }, 1), ConflictError);
  await assert.rejects(s.deleteItem(item.id, 1), ConflictError);
  assert.equal((await s.getItem(item.id)).notes, 'Gerät A');
});

test('Gleichzeitige Änderungen gehen nicht verloren', async () => {
  const s = setup();
  await Promise.all(Array.from({ length: 20 }, (_, i) => s.createItem({ name: `Kabel ${i}` })));
  assert.equal((await s.listItems()).length, 20);
});

test('Veranstaltung: Geräte einplanen und Rückkontrolle', async () => {
  const s = setup();
  const mic = await s.createItem({ name: 'SM58', category: 'Mikrofone', quantity: 4 });
  const desk = await s.createItem({ name: 'Mischpult', category: 'Pulte' });
  await s.createItem({ name: 'Alter Beamer', condition: 'ausgemustert' });

  const event = await s.createEvent({ title: 'Abiball', date: '2027-06-20', location: 'Aula' });
  assert.equal(event.items.length, 0, 'Neue Veranstaltung hat noch keine Geräte');
  await assert.rejects(s.completeReturnCheck(event.id), ValidationError);

  let e = await s.setEventItems(event.id, [mic.id, desk.id], 1);
  assert.equal(e.items.length, 2);
  await assert.rejects(s.setEventItems(event.id, [mic.id], 1), ConflictError, 'Veraltete Version');

  e = await s.updateEventItem(event.id, mic.id, { quantity: 2 });
  assert.equal(e.items.find((x) => x.itemId === mic.id).quantity, 2, 'Nur 2 von 4 Mikros mitgenommen');

  e = await s.updateEventItem(event.id, mic.id, { returned: 1 });
  assert.equal(e.items.find((x) => x.itemId === mic.id).status, 'fehlt', 'Weniger zurück als mitgenommen = fehlt');
  e = await s.updateEventItem(event.id, mic.id, { returned: 2 });
  assert.equal(e.items.find((x) => x.itemId === mic.id).status, 'vorhanden');

  await assert.rejects(s.completeReturnCheck(event.id), ValidationError, 'Offene Geräte verhindern Abschluss');

  await s.updateEventItem(event.id, desk.id, { status: 'beschaedigt', note: 'Fader 3 kratzt' });
  e = await s.completeReturnCheck(event.id, { markDamagedAsDefect: true });
  assert.ok(e.returnCheck.completedAt);
  assert.deepEqual(summarizeReturnCheck(e), { total: 2, offen: 0, vorhanden: 1, fehlt: 0, beschaedigt: 1 });

  const deskAfter = await s.getItem(desk.id);
  assert.equal(deskAfter.condition, 'defekt');
  assert.match(deskAfter.notes, /Abiball.*Fader 3 kratzt/);

  await assert.rejects(s.updateEventItem(event.id, mic.id, { status: 'fehlt' }), ValidationError, 'Gesperrt nach Abschluss');
  await assert.rejects(s.setEventItems(event.id, []), ValidationError);

  e = await s.reopenReturnCheck(event.id);
  assert.equal(e.returnCheck.completedAt, null);
  await s.updateEventItem(event.id, desk.id, { status: 'vorhanden' });
});

test('Veranstaltung: Geräteauswahl ändern behält Rückkontroll-Stand', async () => {
  const s = setup();
  const a = await s.createItem({ name: 'A' });
  const b = await s.createItem({ name: 'B' });
  const event = await s.createEvent({ title: 'Konzert', itemIds: [a.id] });
  await s.updateEventItem(event.id, a.id, { status: 'vorhanden' });
  const e = await s.setEventItems(event.id, [a.id, b.id]);
  assert.equal(e.items.find((x) => x.itemId === a.id).status, 'vorhanden');
  assert.equal(e.items.find((x) => x.itemId === b.id).status, 'offen');
  const done = await s.completeReturnCheck(event.id, { markOpenAsMissing: true });
  assert.equal(done.items.find((x) => x.itemId === b.id).status, 'fehlt');
});

test('Veranstaltung bearbeiten, Validierung und Löschen', async () => {
  const s = setup();
  const event = await s.createEvent({ title: 'Sommerfest', date: '2027-07-01' });
  const updated = await s.updateEvent(event.id, { location: 'Schulhof' }, 1);
  assert.equal(updated.location, 'Schulhof');
  assert.equal(updated.title, 'Sommerfest');
  await assert.rejects(s.updateEvent(event.id, { notes: 'x' }, 1), ConflictError);
  await assert.rejects(s.createEvent({ title: '' }), ValidationError);
  await assert.rejects(s.createEvent({ title: 'X', date: '1.7.2027' }), ValidationError);
  await s.deleteEvent(event.id);
  assert.deepEqual(await s.listEvents(), []);
});

test('Veranstaltung bleibt lesbar, wenn Gerät gelöscht wird', async () => {
  const s = setup();
  const a = await s.createItem({ name: 'Nebelmaschine' });
  const event = await s.createEvent({ title: 'Theater', itemIds: [a.id] });
  await s.deleteItem(a.id);
  assert.equal((await s.getEvent(event.id)).items[0].name, 'Nebelmaschine');
});

test('Alte Daten (Version 1 mit „Kontrollen“) werden übernommen', () => {
  const v1 = {
    schemaVersion: 1, revision: 5, items: [{ id: 'i1', name: 'SM58' }],
    checks: [{
      id: 'c1', title: 'Abiball', eventDate: '2027-06-20', status: 'abgeschlossen', completedAt: '2027-06-21T10:00:00.000Z',
      entries: [{ itemId: 'i1', name: 'SM58', category: 'Mikrofone', expected: 4, returned: 3, status: 'fehlt', note: '' }],
      version: 3, createdAt: '2027-06-20T08:00:00.000Z', updatedAt: '2027-06-21T10:00:00.000Z',
    }],
  };
  const data = migrate(v1);
  assert.equal(data.schemaVersion, 7);
  assert.equal(data.items[0].locationId, null);
  assert.equal(data.items[0].kind, 'geraet', 'Alte Einträge sind normale Geräte');
  assert.equal(data.items[0].setId, null);
  assert.deepEqual(data.articles.map((a) => a.id), [GUIDE_ID], 'Nur die mitgelieferte Anleitung');
  assert.deepEqual(data.users, []);
  assert.equal(data.checks, undefined);
  assert.equal(data.revision, 5);
  const [event] = data.events;
  assert.equal(event.title, 'Abiball');
  assert.equal(event.date, '2027-06-20');
  assert.equal(event.returnCheck.completedAt, '2027-06-21T10:00:00.000Z');
  assert.deepEqual([event.items[0].quantity, event.items[0].returned, event.items[0].status], [4, 3, 'fehlt']);
  assert.equal(event.items[0].kind, 'geraet');
});

test('Export und Import', async () => {
  const s = setup();
  await s.createItem({ name: 'A' });
  const exported = await s.exportData();
  const t = setup();
  await t.importData(exported);
  assert.equal((await t.listItems())[0].name, 'A');
  await assert.rejects(t.importData({ foo: 1 }), ValidationError);
});

test('v2 → v3: Freitext-Lagerort wird zur Platz-Angabe', () => {
  const data = migrate({ schemaVersion: 2, items: [{ id: 'a', name: 'X', location: 'Schrank 2' }], events: [] });
  assert.equal(data.items[0].locationDetail, 'Schrank 2');
  assert.equal(data.items[0].location, undefined);
  assert.equal(data.items[0].locationId, null);
});

// ---------------- Lager ----------------

test('Lager: Wagen mit Boxen, Pfad, Geräte zuordnen', async () => {
  const s = setup();
  const wagen = await s.createLocation({ name: 'Kabelwagen 1' });
  const box = await s.createLocation({ name: 'Box 3', parentId: wagen.id });
  const xlr = await s.createItem({ name: 'XLR 10m', quantity: 12, locationId: box.id, locationDetail: 'rechts' });
  const loc = locationIndex(await s.listLocations());
  assert.equal(loc.path(xlr.locationId), 'Kabelwagen 1 › Box 3');
  assert.deepEqual(loc.children(wagen.id).map((l) => l.name), ['Box 3']);

  await assert.rejects(s.createItem({ name: 'Y', locationId: 'gibtsnicht' }), NotFoundError);
  await assert.rejects(s.updateLocation(wagen.id, { parentId: box.id }), ValidationError, 'Keine Kreise');
  await assert.rejects(s.deleteLocation(wagen.id), ValidationError, 'Erst Boxen löschen');

  const res = await s.deleteLocation(box.id);
  assert.equal(res.movedItems, 1);
  assert.equal((await s.getItem(xlr.id)).locationId, wagen.id, 'Gerät wandert in den Wagen');
});

test('Lager: Geräte-Änderungen erscheinen lesbar im Verlauf', async () => {
  const s = setup();
  const a = await s.createLocation({ name: 'Box 1' });
  const b = await s.createLocation({ name: 'Box 2' });
  const item = await s.createItem({ name: 'DI-Box', quantity: 2, locationId: a.id });
  await s.updateItem(item.id, { locationId: b.id, quantity: 3 }, 1);
  const [last] = await s.listHistory({ entityId: item.id });
  assert.equal(last.user.name, 'Ada Admin');
  assert.match(last.text, /Anzahl: 2 → 3/);
  assert.match(last.text, /Lagerort: Box 1 → Box 2/);
  assert.equal((await s.getItem(item.id)).updatedBy.name, 'Ada Admin');
});

// ---------------- Anmeldung & Rechte ----------------

test('Ohne Anmeldung: lesen ja, ändern nein', async () => {
  const store = new MemoryStore();
  const admin = setup(ADMIN, store);
  await admin.createItem({ name: 'Mischpult' });
  const guest = setup(null, store);
  assert.equal((await guest.listItems()).length, 1);
  await assert.rejects(guest.createItem({ name: 'X' }), AuthError);
  await assert.rejects(guest.createEvent({ title: 'X' }), AuthError);
  await assert.rejects(guest.createLocation({ name: 'X' }), AuthError);
  await assert.rejects(guest.listHistory(), AuthError);
  await assert.rejects(guest.exportData(), AuthError);
});

test('Erster Admin, Anmelden, Token, Abmelden', async () => {
  const store = new MemoryStore();
  const s = setup(null, store);
  assert.equal(await s.hasUsers(), false);
  const { token, user } = await s.setupFirstAdmin({ displayName: 'Lars', username: 'Lars', password: 'geheim123' });
  assert.equal(user.role, 'admin');
  assert.equal(user.username, 'lars');
  assert.equal(user.password, undefined, 'Kein Passwort-Hash nach außen');
  await assert.rejects(s.setupFirstAdmin({ username: 'x', password: 'geheim123' }), ForbiddenError, 'Nur einmal');

  assert.equal((await s.userForToken(token)).id, user.id);
  await assert.rejects(s.login('lars', 'falsch'), AuthError);
  await assert.rejects(s.login('niemand', 'geheim123'), AuthError);
  const again = await s.login('LARS ', 'geheim123');
  assert.notEqual(again.token, token);

  await s.logout(token);
  assert.equal(await s.userForToken(token), null);
  assert.ok(await s.userForToken(again.token));
  const raw = await store.read();
  assert.ok(!JSON.stringify(raw.sessions).includes(again.token), 'Tokens nur als Hash gespeichert');
  assert.ok(!JSON.stringify(raw.users).includes('geheim123'), 'Passwort nicht im Klartext');
});

test('Benutzerverwaltung: Rollen und Rechte', async () => {
  const store = new MemoryStore();
  const boot = setup(null, store);
  const { user: admin } = await boot.setupFirstAdmin({ displayName: 'Ada', username: 'ada', password: 'geheim123' });
  const asAdmin = setup(admin, store);
  const max = await asAdmin.createUser({ displayName: 'Max', username: 'max', password: 'passwort1' });
  assert.equal(max.role, 'mitglied');
  await assert.rejects(asAdmin.createUser({ displayName: 'Max 2', username: 'max', password: 'passwort1' }), ValidationError);
  await assert.rejects(asAdmin.createUser({ displayName: 'Kurz', username: 'k', password: 'abc' }), ValidationError);

  const asMax = setup(max, store);
  await assert.rejects(asMax.createUser({ displayName: 'X', username: 'xx', password: 'passwort1' }), ForbiddenError);
  await assert.rejects(asMax.updateUser(admin.id, { displayName: 'Hack' }), ForbiddenError);
  await assert.rejects(asMax.updateUser(max.id, { role: 'admin' }), ForbiddenError);
  await assert.rejects(asMax.exportData(), ForbiddenError);
  await asMax.createItem({ name: 'Mitglieder dürfen Geräte anlegen' });

  // Eigenes Passwort nur mit dem aktuellen
  await assert.rejects(asMax.updateUser(max.id, { password: 'neuespasswort', currentPassword: 'falsch' }), ValidationError);
  await asMax.updateUser(max.id, { password: 'neuespasswort', currentPassword: 'passwort1' });
  await boot.login('max', 'neuespasswort');

  // Der letzte Admin kann sich nicht selbst entmachten
  await assert.rejects(asAdmin.updateUser(admin.id, { role: 'mitglied' }), ValidationError);

  // Deaktivieren beendet Sitzungen
  const { token } = await boot.login('max', 'neuespasswort');
  await asAdmin.updateUser(max.id, { active: false });
  assert.equal(await boot.userForToken(token), null);
  await assert.rejects(boot.login('max', 'neuespasswort'), AuthError);
});

test('Gäste dürfen nur lesen, Regie-Recht vergeben nur Admins', async () => {
  const store = new MemoryStore();
  const boot = setup(null, store);
  const { user: admin } = await boot.setupFirstAdmin({ displayName: 'Ada', username: 'ada', password: 'geheim123' });
  const asAdmin = setup(admin, store);
  const item = await asAdmin.createItem({ name: 'Mischpult' });
  const event = await asAdmin.createEvent({ title: 'Abiball', date: '2027-06-20', shifts: [{ role: 'Licht', needed: 1 }] });

  const gast = await asAdmin.createUser({ displayName: 'Frau K.', username: 'frau.k', password: 'passwort1', role: 'gast' });
  assert.equal(gast.role, 'gast');
  assert.equal(gast.regie, false);
  const asGast = setup((await boot.login('frau.k', 'passwort1')).user, store);
  // Lesen geht …
  assert.equal((await asGast.listItems()).length, 1);
  assert.ok((await asGast.listHistory()).length > 0);
  assert.equal((await asGast.listUsers()).length, 2);
  // … ändern nicht.
  await assert.rejects(asGast.createItem({ name: 'X' }), ForbiddenError);
  await assert.rejects(asGast.updateItem(item.id, { notes: 'x' }, item.version), ForbiddenError);
  await assert.rejects(asGast.joinShift(event.id, event.shifts[0].id), ForbiddenError);
  await assert.rejects(asGast.createVenue({ name: 'Aula' }), ForbiddenError);
  // Das eigene Konto (Name, Passwort) schon.
  await asGast.updateUser(gast.id, { displayName: 'Frau Kaiser' });
  await assert.rejects(asGast.updateUser(gast.id, { regie: true }), ForbiddenError);

  // Regie-Recht: nur Admins vergeben es, Mitglieder dürfen es sich nicht selbst geben.
  const max = await asAdmin.createUser({ displayName: 'Max', username: 'max', password: 'passwort1' });
  const asMax = setup(max, store);
  await assert.rejects(asMax.updateUser(max.id, { regie: true }), ForbiddenError);
  await assert.rejects(asMax.liveControl(event.id, { action: 'next', from: '' }), ForbiddenError);
  const withRegie = await asAdmin.updateUser(max.id, { regie: true });
  assert.equal(withRegie.regie, true);
  const asMaxNow = setup(withRegie, store);
  await asAdmin.addCue(event.id, { title: 'Einlass' });
  assert.equal((await asMaxNow.liveControl(event.id, { action: 'next', from: '' })).live.status, 'running');
  assert.ok((await asAdmin.listHistory()).some((h) => h.text === 'Regie-Recht erteilt'));

  // Setzt ein Admin ein Passwort neu, sind alle Geräte dieser Person abgemeldet.
  const { token } = await boot.login('max', 'passwort1');
  await asAdmin.updateUser(max.id, { password: 'ganzneu123' });
  assert.equal(await boot.userForToken(token), null);
});

test('Verlauf: wer hat was abgehakt', async () => {
  const store = new MemoryStore();
  const admin = setup(ADMIN, store);
  const mic = await admin.createItem({ name: 'SM58', quantity: 2 });
  const event = await admin.createEvent({ title: 'Abiball', itemIds: [mic.id] });
  const max = setup({ id: 'u-max', displayName: 'Max', role: 'mitglied' }, store);
  const e = await max.updateEventItem(event.id, mic.id, { status: 'fehlt' });
  assert.deepEqual(e.items[0].checkedBy, { id: 'u-max', name: 'Max' });
  const [entry] = await admin.listHistory({ entityId: mic.id });
  assert.equal(entry.user.name, 'Max');
  assert.match(entry.text, /SM58: als „Fehlt“ markiert/);
  const completed = await admin.completeReturnCheck(event.id);
  assert.equal(completed.returnCheck.completedBy.name, 'Ada Admin');
});

test('Fotos: Angaben am Gerät, Höchstzahl, Löschen liefert Liste zum Aufräumen', async () => {
  const s = setup();
  const item = await s.createItem({ name: 'Scheinwerfer' });
  assert.deepEqual(item.images, []);
  const id = () => globalThis.crypto.randomUUID();
  const first = id();
  let updated = await s.addItemImage(item.id, { id: first, width: 1600, height: 1200, size: 1234 });
  assert.equal(updated.images[0].createdBy.name, 'Ada Admin');
  await assert.rejects(s.addItemImage(item.id, { id: '../hack' }), ValidationError);
  for (let n = 1; n < 12; n++) await s.addItemImage(item.id, { id: id() });
  await assert.rejects(s.addItemImage(item.id, { id: id() }), ValidationError, 'Höchstens 12');
  updated = await s.removeItemImage(item.id, first);
  assert.equal(updated.images.length, 11);
  await assert.rejects(s.removeItemImage(item.id, first), NotFoundError);
  const [h] = await s.listHistory({ entityId: item.id });
  assert.equal(h.text, 'Foto gelöscht');
  // Gelöscht liegt das Gerät im Papierkorb, die Fotos bleiben so lange.
  const res = await s.deleteItem(item.id);
  assert.equal(res.images.length, 0);
  const gone = await s.deleteFromTrash(res.trashId);
  assert.equal(gone.images.length, 11, 'Erst endgültig gelöscht: Liste zum Aufräumen');
  await assert.rejects(setup(null).addItemImage('x', { id: id() }), AuthError);
});

test('Notizen: langer, beliebiger Text', async () => {
  const s = setup();
  const notes = 'Zeile 1\nZeile 2 – äöü € <b>kein HTML</b>\n'.repeat(150);
  const item = await s.createItem({ name: 'Mischpult', notes });
  assert.equal(item.notes, notes.trim());
  await assert.rejects(s.createItem({ name: 'X', notes: 'x'.repeat(10001) }), ValidationError);
});

// ---------- Verbrauchsmaterial ----------

test('Verbrauchsmaterial: Bestand, Einheit, Mindestbestand und Warnung', async () => {
  const s = setup();
  const gaffa = await s.createItem({ name: 'Gaffa schwarz', kind: 'verbrauch', quantity: 5, unit: 'Rollen', minStock: 2 });
  assert.equal(gaffa.kind, 'verbrauch');
  assert.equal(amountText(gaffa.quantity, gaffa), '5 Rollen');
  assert.equal(stockStatus(gaffa), 'ok');

  let item = await s.adjustStock(gaffa.id, { change: -3, note: 'Theater' });
  assert.equal(item.quantity, 2);
  assert.equal(stockStatus(item), 'niedrig', 'Beim Mindestbestand: nachkaufen');
  assert.ok(needsRestock(item));
  await assert.rejects(s.adjustStock(gaffa.id, { change: -3 }), /nur noch 2 Rollen/);
  await assert.rejects(s.adjustStock(gaffa.id, { change: 0 }), ValidationError);
  item = await s.adjustStock(gaffa.id, { change: -2 });
  assert.equal(stockStatus(item), 'leer');
  item = await s.adjustStock(gaffa.id, { change: 10 });
  assert.equal(item.quantity, 10);
  item = await s.adjustStock(gaffa.id, { counted: 7 });
  assert.equal(item.quantity, 7);
  assert.ok(!needsRestock(item));

  const texts = (await s.listHistory({ entityId: gaffa.id })).map((h) => h.text);
  assert.equal(texts[0], 'Gezählt −3: Bestand 10 → 7 Rollen');
  assert.equal(texts[1], 'Aufgefüllt +10: Bestand 0 → 10 Rollen');
  assert.ok(texts.includes('Entnommen −3: Bestand 5 → 2 Rollen · Theater'));

  // Ohne Mindestbestand gibt es erst bei 0 eine Warnung.
  const kabelbinder = await s.createItem({ name: 'Kabelbinder', kind: 'verbrauch', quantity: 1, minStock: '' });
  assert.equal(kabelbinder.minStock, null);
  assert.equal(stockStatus(kabelbinder), 'ok');
  assert.equal(amountText(1, kabelbinder), '1 Stück');

  // Normale Geräte haben keinen Bestand zum Buchen.
  const mic = await s.createItem({ name: 'SM58', quantity: 4, unit: 'egal', minStock: 3 });
  assert.equal(mic.unit, '');
  assert.equal(mic.minStock, null);
  assert.equal(stockStatus(mic), null);
  await assert.rejects(s.adjustStock(mic.id, { change: -1 }), ValidationError);
  await assert.rejects(s.createItem({ name: 'X', kind: 'irgendwas' }), ValidationError);
  await assert.rejects(setup(null).adjustStock(gaffa.id, { change: 1 }), AuthError);
});

test('Verbrauchsmaterial bei Veranstaltungen: Verbrauch wird beim Abschließen abgebucht', async () => {
  const s = setup();
  const batt = await s.createItem({ name: 'Batterien AA', kind: 'verbrauch', quantity: 20, unit: 'Stück', minStock: 8 });
  const mic = await s.createItem({ name: 'SM58', quantity: 2 });
  const event = await s.createEvent({ title: 'Konzert', itemIds: [batt.id, mic.id] });
  assert.equal(event.items[0].quantity, 1, 'Verbrauchsmaterial: nicht gleich den ganzen Bestand einplanen');
  await s.updateEventItem(event.id, batt.id, { quantity: 8 });

  let e = await s.updateEventItem(event.id, batt.id, { returned: 3 });
  const entry = e.items.find((x) => x.itemId === batt.id);
  assert.equal(entry.status, 'vorhanden', 'Verbraucht ist nicht „fehlt“');
  assert.deepEqual(eventConsumption(e).map((c) => [c.name, c.used]), [['Batterien AA', 5]]);
  await assert.rejects(s.updateEventItem(event.id, batt.id, { returned: 9 }), ValidationError);
  await s.updateEventItem(event.id, mic.id, { status: 'vorhanden' });

  await s.completeReturnCheck(event.id);
  assert.equal((await s.getItem(batt.id)).quantity, 15);
  assert.equal((await s.getItem(mic.id)).quantity, 2, 'Geräte werden nicht abgebucht');
  const [h] = await s.listHistory({ entityId: batt.id });
  assert.equal(h.text, 'Verbraucht bei „Konzert“: −5 · Bestand 20 → 15 Stück');

  // Wieder öffnen, doch eine Batterie mehr zurück -> nur die Differenz wird korrigiert.
  await s.reopenReturnCheck(event.id);
  await s.updateEventItem(event.id, batt.id, { returned: 4 });
  await s.completeReturnCheck(event.id);
  assert.equal((await s.getItem(batt.id)).quantity, 16);
  await s.reopenReturnCheck(event.id);
  await s.completeReturnCheck(event.id);
  assert.equal((await s.getItem(batt.id)).quantity, 16, 'Nochmal abschließen bucht nichts doppelt');

  // Ohne Abbuchen
  const e2 = await s.createEvent({ title: 'Probe', itemIds: [batt.id] });
  await s.updateEventItem(e2.id, batt.id, { returned: 0 });
  await s.completeReturnCheck(e2.id, { bookConsumption: false });
  assert.equal((await s.getItem(batt.id)).quantity, 16);
});

// ---------- Sets ----------

test('Sets: Inhalt, Lagerort des Sets, keine Sets im Set', async () => {
  const s = setup();
  const raum = await s.createLocation({ name: 'Technikraum' });
  const regal = await s.createLocation({ name: 'Regal 2', parentId: raum.id });
  const kiste = await s.createItem({ name: 'Funk-Case 1', kind: 'set', quantity: 5, locationId: regal.id, inventoryNumber: 'C-01' });
  assert.equal(kiste.quantity, 1, 'Ein Set ist ein Stück');
  const sender = await s.createItem({ name: 'Handsender', quantity: 4, setId: kiste.id, locationId: raum.id });
  assert.equal(sender.locationId, null, 'Teile eines Sets haben keinen eigenen Lagerort');
  const empf = await s.createItem({ name: 'Empfänger', quantity: 4, locationId: raum.id });
  const batt = await s.createItem({ name: 'Batterien AA', kind: 'verbrauch', quantity: 8, setId: kiste.id });

  const res = await s.addToSet(kiste.id, [empf.id]);
  assert.equal(res.moved, 1);
  const [items, locations] = [await s.listItems(), await s.listLocations()];
  const place = placeIndex(items, locations);
  const moved = place.get(empf.id);
  assert.equal(moved.setId, kiste.id);
  assert.equal(place.path(moved), 'Technikraum › Regal 2 › Funk-Case 1');
  assert.equal(place.locationIdOf(moved), regal.id);
  assert.deepEqual(place.contents(kiste.id).map((i) => i.name), ['Batterien AA', 'Empfänger', 'Handsender']);
  assert.ok((await s.listHistory({ entityId: empf.id })).some((h) => h.text === 'In Set „Funk-Case 1“ gelegt (vorher: Technikraum)'));

  const zweites = await s.createItem({ name: 'Licht-Case', kind: 'set' });
  await assert.rejects(s.addToSet(kiste.id, [zweites.id]), /selbst ein Set/);
  await assert.rejects(s.createItem({ name: 'X', setId: sender.id }), /kein Set/);
  await assert.rejects(s.updateItem(kiste.id, { kind: 'geraet' }), /enthält noch Teile/);
  const set2 = await s.updateItem(zweites.id, { setId: kiste.id });
  assert.equal(set2.setId, null, 'Sets liegen nie in Sets');

  // Teil herausnehmen
  const out = await s.updateItem(batt.id, { setId: null, locationId: raum.id });
  assert.equal(out.setId, null);
  assert.match((await s.listHistory({ entityId: batt.id }))[0].text, /Set: Funk-Case 1 → –, Lagerort: – → Technikraum/);

  // Set löschen: Teile bleiben am Lagerort des Sets
  const del = await s.deleteItem(kiste.id);
  assert.equal(del.movedItems, 2);
  const after = await s.getItem(sender.id);
  assert.deepEqual([after.setId, after.locationId], [null, regal.id]);
});

test('Sets bei Veranstaltungen: ganzes Set auf einmal abhaken', async () => {
  const s = setup();
  const kiste = await s.createItem({ name: 'Funk-Case 1', kind: 'set' });
  const sender = await s.createItem({ name: 'Handsender', quantity: 4, setId: kiste.id });
  const empf = await s.createItem({ name: 'Empfänger', quantity: 4, setId: kiste.id });
  const batt = await s.createItem({ name: 'Batterien AA', kind: 'verbrauch', quantity: 8, setId: kiste.id });
  const pult = await s.createItem({ name: 'Mischpult' });
  const event = await s.createEvent({ title: 'Musical', itemIds: [kiste.id, sender.id, empf.id, batt.id, pult.id] });
  assert.equal(event.items.find((e) => e.itemId === batt.id).quantity, 8, 'Material im Set: alles, was hineingehört');
  assert.equal(event.items.find((e) => e.itemId === sender.id).setId, kiste.id);

  await s.updateEventItem(event.id, sender.id, { returned: 3 });
  const e = await s.checkEventSet(event.id, kiste.id);
  const status = Object.fromEntries(e.items.map((x) => [x.name, x.status]));
  assert.deepEqual(status, { 'Funk-Case 1': 'vorhanden', Handsender: 'fehlt', Empfänger: 'vorhanden', 'Batterien AA': 'vorhanden', Mischpult: 'offen' });
  assert.equal(e.items.find((x) => x.itemId === batt.id).returned, 8);
  const [h] = await s.listHistory({ entityId: event.id });
  assert.equal(h.text, 'Funk-Case 1: 3 Teile auf einmal als „Vorhanden“ markiert');
  await assert.rejects(s.checkEventSet(event.id, pult.id + 'x'), NotFoundError);
});

// ---------- Wissen & Team-Labels ----------

test('Wissen: Anleitungen mit Geräten verknüpfen', async () => {
  const s = setup();
  const pult = await s.createItem({ name: 'Mischpult X32' });
  const article = await s.createArticle({ title: 'X32 einschalten', topic: 'Ton', body: '1. Strom an\n2. Warten', itemIds: [pult.id, 'gibtsnicht'] });
  assert.deepEqual(article.itemIds, [pult.id], 'Unbekannte Geräte werden ignoriert');
  await s.createArticle({ title: 'Allgemeines', body: '' });
  assert.deepEqual((await s.listArticles()).map((a) => a.title), ['So funktioniert die App', 'X32 einschalten', 'Allgemeines'], 'Mit Bereich zuerst');

  const updated = await s.updateArticle(article.id, { body: 'Neu', itemIds: [] }, 1);
  assert.equal(updated.version, 2);
  await assert.rejects(s.updateArticle(article.id, { body: 'alt' }, 1), ConflictError);
  const [h] = await s.listHistory({ entityId: pult.id });
  assert.match(h.text, /Text geändert, nicht mehr verknüpft: Mischpult X32/);

  await s.updateArticle(article.id, { itemIds: [pult.id] }, 2);
  await s.deleteItem(pult.id);
  assert.deepEqual((await s.getArticle(article.id)).itemIds, [], 'Gelöschte Geräte verschwinden aus der Anleitung');

  await assert.rejects(s.createArticle({ title: '' }), ValidationError);
  await assert.rejects(setup(null).createArticle({ title: 'X' }), AuthError);
  assert.equal((await setup(null, s.store).listArticles()).length, 3, 'Lesen darf jeder');
  await s.deleteArticle(article.id);
  await assert.rejects(s.getArticle(article.id), NotFoundError);
});

test('Wissen: mitgelieferte Anleitung zur App', async () => {
  const s = setup();
  const guide = await s.getArticle(GUIDE_ID);
  assert.equal(guide.title, 'So funktioniert die App');
  assert.ok(guide.builtin);
  for (const word of ['Inventar', 'Lager', 'Veranstaltungen', 'Rückkontrolle', 'Wissen', 'Verbrauchsmaterial', 'Set', 'Excel', 'PDF', 'Benutzer', 'Team-Labels', 'Verlauf', 'Sicherung', 'Server']) {
    assert.ok(guide.body.includes(word), `Anleitung erklärt „${word}“`);
  }

  // Umstieg von v4: Anleitung kommt einmal dazu, vorhandene bleiben.
  const v4 = migrate({ schemaVersion: 4, articles: [{ id: 'a1', title: 'Pult', topic: '', body: '', itemIds: [] }] });
  assert.deepEqual(v4.articles.map((a) => a.id), [GUIDE_ID, 'a1']);
  assert.deepEqual(v4.articles[1].attachments, []);
  assert.equal(migrate(v4).articles.length, 2, 'Nicht doppelt');

  // Wer sie löscht, bekommt sie nicht ungefragt zurück – kann sie aber wiederherstellen.
  await s.deleteArticle(GUIDE_ID, 1);
  assert.ok(!migrate(await s.store.read()).articles.some((a) => a.id === GUIDE_ID));
  await assert.rejects(setup(null, s.store).restoreGuide(), AuthError);
  assert.equal((await s.restoreGuide()).id, GUIDE_ID);
  assert.equal((await s.restoreGuide()).id, GUIDE_ID, 'Zweimal schadet nicht');
  assert.equal((await s.listArticles()).filter((a) => a.id === GUIDE_ID).length, 1);

  // Neue App-Version bringt neuen Text – aber nur, wenn niemand ihn geändert hat.
  const oldGuide = (extra) => ({ ...emptyData(), articles: [{ ...emptyData().articles[0], body: 'alter Text', builtinRevision: GUIDE_REVISION - 1, ...extra }] });
  assert.notEqual(migrate(oldGuide()).articles[0].body, 'alter Text');
  assert.equal(migrate(oldGuide({ version: 2 })).articles[0].body, 'alter Text', 'Eigene Änderungen bleiben');
});

test('Wissen: Datei-Anhänge', async () => {
  const s = setup();
  const article = await s.createArticle({ title: 'X32 Handbuch' });
  assert.deepEqual(article.attachments, []);
  const id = globalThis.crypto.randomUUID();
  const withFile = await s.addArticleAttachment(article.id, { id, name: 'C:\\Downloads\\X32 Handbuch.pdf', size: 1234 });
  assert.equal(withFile.version, 2);
  assert.deepEqual(
    { ...withFile.attachments[0], createdAt: undefined },
    { id, name: 'X32 Handbuch.pdf', type: 'pdf', size: 1234, createdAt: undefined, createdBy: { id: ADMIN.id, name: ADMIN.displayName } },
  );
  const [h] = await s.listHistory({ entityId: article.id });
  assert.equal(h.text, 'Datei angehängt: X32 Handbuch.pdf');
  assert.equal((await s.findAttachment(id)).name, 'X32 Handbuch.pdf');
  assert.equal(await s.findAttachment(globalThis.crypto.randomUUID()), null);

  await assert.rejects(setup(null, s.store).addArticleAttachment(article.id, { id: globalThis.crypto.randomUUID(), name: 'a.pdf', size: 1 }), AuthError);
  await assert.rejects(s.addArticleAttachment(article.id, { id: '../x', name: 'a.pdf', size: 1 }), ValidationError);
  await assert.rejects(s.addArticleAttachment(article.id, { id: globalThis.crypto.randomUUID(), name: 'a.pdf', size: 0 }), ValidationError);
  await assert.rejects(s.addArticleAttachment(article.id, { id: globalThis.crypto.randomUUID(), name: 'a.pdf', size: MAX_ATTACHMENT_BYTES + 1 }), ValidationError);
  await assert.rejects(s.addArticleAttachment(article.id, { id: globalThis.crypto.randomUUID(), name: '  ', size: 1 }), ValidationError);
  for (let n = 1; n < 20; n += 1) await s.addArticleAttachment(article.id, { id: globalThis.crypto.randomUUID(), name: `f${n}.txt`, size: 1 });
  await assert.rejects(s.addArticleAttachment(article.id, { id: globalThis.crypto.randomUUID(), name: 'zu viel.txt', size: 1 }), ValidationError);

  const fewer = await s.removeArticleAttachment(article.id, id);
  assert.equal(fewer.attachments.length, 19);
  await assert.rejects(s.removeArticleAttachment(article.id, id), NotFoundError);
  const res = await s.deleteArticle(article.id);
  assert.equal(res.attachments.length, 0, 'Im Papierkorb bleiben die Dateien');
  const gone = await s.deleteFromTrash(res.trashId);
  assert.equal(gone.attachments.length, 19, 'Erst endgültig gelöscht: Liste zum Aufräumen');
});

test('Dateitypen und Dateinamen', () => {
  assert.deepEqual(attachmentInfo('Handbuch.PDF'), { ext: 'pdf', mime: 'application/pdf', kind: 'pdf', viewable: true });
  assert.equal(attachmentInfo('foto.jpeg').kind, 'image');
  assert.equal(attachmentInfo('notiz.txt').mime, 'text/plain; charset=utf-8');
  for (const name of ['seite.html', 'bild.svg', 'szene.scn', 'ohne-endung']) {
    assert.deepEqual([attachmentInfo(name).mime, attachmentInfo(name).viewable], ['application/octet-stream', false], name);
  }
  assert.equal(sanitizeFileName('../../etc/passwd'), 'passwd');
  assert.equal(sanitizeFileName('a"b<c>.pdf'), 'abc.pdf');
  const long = sanitizeFileName(`${'x'.repeat(200)}.pdf`);
  assert.equal(long.length, 120);
  assert.ok(long.endsWith('.pdf'));
  assert.throws(() => sanitizeFileName('..'), ValidationError);
});

test('Team-Labels für Benutzer', async () => {
  const store = new MemoryStore();
  const first = setup(null, store);
  const { user } = await first.setupFirstAdmin({ username: 'lars', displayName: 'Lars', password: 'geheim123' });
  const admin = setup(user, store);
  const max = await admin.createUser({ username: 'max', displayName: 'Max', password: 'geheim123', teams: ['Licht', ' licht ', 'Ton', ''] });
  assert.deepEqual(max.teams, ['Licht', 'Ton'], 'ohne Doppelte und Leere');
  assert.deepEqual(user.teams, []);

  const asMax = setup(max, store);
  const self = await asMax.updateUser(max.id, { teams: 'Stage, Licht' }, max.version);
  assert.deepEqual(self.teams, ['Stage', 'Licht'], 'Eigene Labels darf man selbst ändern');
  await assert.rejects(asMax.updateUser(user.id, { teams: ['Ton'] }), ForbiddenError);
  await assert.rejects(admin.updateUser(max.id, { teams: Array.from({ length: 11 }, (_, i) => `T${i}`) }), ValidationError);
  const [h] = await admin.listHistory({ entityId: max.id });
  assert.equal(h.text, 'Labels: Licht, Ton → Stage, Licht');
});
