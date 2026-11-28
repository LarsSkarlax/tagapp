import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InventoryService, ConflictError, ValidationError, NotFoundError, migrate, summarizeReturnCheck } from '../public/shared/inventory.js';
import { MemoryStore } from './memory-store.js';

const setup = () => new InventoryService(new MemoryStore());

test('Gerät anlegen, bearbeiten, löschen', async () => {
  const s = setup();
  const item = await s.createItem({ name: '  SM58  ', category: 'Mikrofone', quantity: 4 });
  assert.equal(item.name, 'SM58');
  assert.equal(item.version, 1);
  assert.equal(item.condition, 'ok');

  const updated = await s.updateItem(item.id, { location: 'Schrank 1' }, 1);
  assert.equal(updated.version, 2);
  assert.equal(updated.location, 'Schrank 1');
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
  assert.equal(data.schemaVersion, 2);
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
