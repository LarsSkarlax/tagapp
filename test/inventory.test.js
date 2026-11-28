import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  InventoryService, ConflictError, ValidationError, NotFoundError, AuthError, ForbiddenError,
  migrate, summarizeReturnCheck, locationIndex,
} from '../public/shared/inventory.js';
import { MemoryStore } from './memory-store.js';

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
  assert.equal(data.schemaVersion, 3);
  assert.equal(data.items[0].locationId, null);
  assert.deepEqual(data.users, []);
  assert.equal(data.checks, undefined);
  assert.equal(data.revision, 5);
  const [event] = data.events;
  assert.equal(event.title, 'Abiball');
  assert.equal(event.date, '2027-06-20');
  assert.equal(event.returnCheck.completedAt, '2027-06-21T10:00:00.000Z');
  assert.deepEqual([event.items[0].quantity, event.items[0].returned, event.items[0].status], [4, 3, 'fehlt']);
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
  const res = await s.deleteItem(item.id);
  assert.equal(res.images.length, 11);
  await assert.rejects(setup(null).addItemImage('x', { id: id() }), AuthError);
});

test('Notizen: langer, beliebiger Text', async () => {
  const s = setup();
  const notes = 'Zeile 1\nZeile 2 – äöü € <b>kein HTML</b>\n'.repeat(150);
  const item = await s.createItem({ name: 'Mischpult', notes });
  assert.equal(item.notes, notes.trim());
  await assert.rejects(s.createItem({ name: 'X', notes: 'x'.repeat(10001) }), ValidationError);
});
