import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InventoryService, ConflictError, ValidationError, NotFoundError, summarizeCheck } from '../public/shared/inventory.js';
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

test('Kontrolle nach Veranstaltung', async () => {
  const s = setup();
  const mic = await s.createItem({ name: 'SM58', category: 'Mikrofone', quantity: 4 });
  const desk = await s.createItem({ name: 'Mischpult', category: 'Pulte' });
  const old = await s.createItem({ name: 'Alter Beamer', condition: 'ausgemustert' });

  const check = await s.createCheck({ title: 'Abiball', eventDate: '2027-06-20' });
  assert.equal(check.entries.length, 2, 'Ausgemusterte Geräte werden nicht kontrolliert');
  assert.ok(!check.entries.some((e) => e.itemId === old.id));

  let c = await s.updateCheckEntry(check.id, mic.id, { returned: 3 });
  assert.equal(c.entries.find((e) => e.itemId === mic.id).status, 'fehlt', 'Weniger zurück als erwartet = fehlt');

  c = await s.updateCheckEntry(check.id, mic.id, { returned: 4 });
  assert.equal(c.entries.find((e) => e.itemId === mic.id).status, 'vorhanden');

  await assert.rejects(s.completeCheck(check.id), ValidationError, 'Offene Geräte verhindern Abschluss');

  await s.updateCheckEntry(check.id, desk.id, { status: 'beschaedigt', note: 'Fader 3 kratzt' });
  c = await s.completeCheck(check.id, { markDamagedAsDefect: true });
  assert.equal(c.status, 'abgeschlossen');
  assert.deepEqual(summarizeCheck(c), { total: 2, offen: 0, vorhanden: 1, fehlt: 0, beschaedigt: 1 });

  const deskAfter = await s.getItem(desk.id);
  assert.equal(deskAfter.condition, 'defekt');
  assert.match(deskAfter.notes, /Abiball.*Fader 3 kratzt/);

  await assert.rejects(s.updateCheckEntry(check.id, mic.id, { status: 'fehlt' }), ValidationError);
});

test('Kontrolle: Auswahl und offene als fehlend abschließen', async () => {
  const s = setup();
  const a = await s.createItem({ name: 'A' });
  await s.createItem({ name: 'B' });
  const check = await s.createCheck({ title: 'Konzert', itemIds: [a.id] });
  assert.equal(check.entries.length, 1);
  const done = await s.completeCheck(check.id, { markOpenAsMissing: true });
  assert.equal(done.entries[0].status, 'fehlt');
  assert.equal(done.entries[0].returned, 0);
});

test('Kontrolle bleibt lesbar, wenn Gerät gelöscht wird', async () => {
  const s = setup();
  const a = await s.createItem({ name: 'Nebelmaschine' });
  const check = await s.createCheck({ title: 'Theater' });
  await s.deleteItem(a.id);
  assert.equal((await s.getCheck(check.id)).entries[0].name, 'Nebelmaschine');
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
