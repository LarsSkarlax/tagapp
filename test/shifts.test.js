import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InventoryService, ValidationError, ForbiddenError, AuthError, migrate } from '../public/shared/inventory.js';
import { sanitizeShifts, shiftSummary, shiftNotification, openRolesText } from '../public/shared/shifts.js';
import { MemoryStore } from './memory-store.js';

const ADMIN = { id: 'u-admin', username: 'admin', displayName: 'Ada Admin', role: 'admin', active: true };

async function world() {
  const store = new MemoryStore();
  const admin = new InventoryService(store, { actor: () => ADMIN });
  const mia = await admin.createUser({ username: 'mia', displayName: 'Mia Licht', password: 'geheim123', teams: ['Licht'] });
  const ben = await admin.createUser({ username: 'ben', displayName: 'Ben Ton', password: 'geheim123' });
  const as = (u) => new InventoryService(store, { actor: () => ({ ...u, role: u.role ?? 'mitglied', active: true }) });
  return { store, admin, mia, ben, as };
}

test('Rollen beim Anlegen: Anzahl je Rolle, leere Zeilen und Doppelte', async () => {
  const { admin } = await world();
  const event = await admin.createEvent({
    title: 'Sommerkonzert', date: '2026-12-06', time: '18:30',
    shifts: [{ role: 'Licht', needed: 1 }, { role: 'Ton', needed: 1 }, { role: ' Auf-/Abbau ', needed: 3 }, { role: '', needed: 2 }],
  });
  assert.equal(event.time, '18:30');
  assert.deepEqual(event.shifts.map((s) => [s.role, s.needed, s.people.length]), [['Licht', 1, 0], ['Ton', 1, 0], ['Auf-/Abbau', 3, 0]]);
  assert.deepEqual(shiftSummary(event), { ...shiftSummary(event), needed: 5, filled: 0, open: 5, complete: false });
  assert.equal(openRolesText(event), '1× Licht, 1× Ton, 3× Auf-/Abbau');

  await assert.rejects(admin.createEvent({ title: 'X', shifts: [{ role: 'Licht' }, { role: 'licht' }] }), /doppelt/);
  await assert.rejects(admin.createEvent({ title: 'X', shifts: [{ role: 'Licht', needed: 0 }] }), ValidationError);
  await assert.rejects(admin.createEvent({ title: 'X', time: '25:00' }), /Uhrzeit/);
});

test('Eintragen, voll, mehrere Rollen, austragen', async () => {
  const { admin, mia, ben, as } = await world();
  const event = await admin.createEvent({ title: 'Theater', shifts: [{ role: 'Licht', needed: 1 }, { role: 'Auf-/Abbau', needed: 2 }] });
  const [licht, abbau] = event.shifts;

  let e = await as(mia).joinShift(event.id, licht.id);
  assert.equal(e.version, event.version, 'Eintragen erzeugt keinen Konflikt für offene Bearbeitungs-Dialoge');
  e = await as(mia).joinShift(event.id, licht.id); // zweimal = einmal
  assert.equal(e.shifts[0].people.length, 1);
  await assert.rejects(as(ben).joinShift(event.id, licht.id), /alle 1 Plätze besetzt/);

  e = await as(mia).joinShift(event.id, abbau.id);
  e = await as(ben).joinShift(event.id, abbau.id);
  assert.deepEqual(shiftSummary(e).roles.map((r) => `${r.filled}/${r.needed}`), ['1/1', '2/2']);
  assert.equal(shiftSummary(e).complete, true);

  e = await as(mia).leaveShift(event.id, abbau.id);
  assert.deepEqual(e.shifts[1].people.map((p) => p.name), ['Ben Ton']);

  // Andere ein-/austragen dürfen nur Admins.
  await assert.rejects(as(ben).leaveShift(event.id, licht.id, { userId: mia.id }), ForbiddenError);
  e = await admin.leaveShift(event.id, licht.id, { userId: mia.id });
  assert.equal(e.shifts[0].people.length, 0);
  e = await admin.joinShift(event.id, licht.id, { userId: ben.id });
  assert.equal(e.shifts[0].people[0].name, 'Ben Ton');

  await assert.rejects(new InventoryService(admin.store).joinShift(event.id, licht.id), AuthError);

  const history = await admin.listHistory({ entityId: event.id });
  assert.ok(history.some((h) => h.text === 'Ben Ton ist dabei: Licht (eingetragen von Ada Admin)'));
  assert.ok(history.some((h) => h.text === 'Mia Licht ist nicht mehr dabei: Auf-/Abbau'));
});

test('Rollen ändern: Eingetragene bleiben, auch wenn die Rolle umbenannt wird', async () => {
  const { admin, mia, as } = await world();
  const event = await admin.createEvent({ title: 'Abi-Ball', shifts: [{ role: 'Licht', needed: 2 }, { role: 'Ton', needed: 1 }] });
  await as(mia).joinShift(event.id, event.shifts[0].id);
  const updated = await admin.updateEvent(event.id, {
    shifts: [{ id: event.shifts[0].id, role: 'Licht & Video', needed: 1 }, { role: 'Ton', needed: 2 }, { role: 'Stage', needed: 1 }],
  }, event.version);
  assert.deepEqual(updated.shifts.map((s) => [s.role, s.needed, s.people.length]), [['Licht & Video', 1, 1], ['Ton', 2, 0], ['Stage', 1, 0]]);
  assert.equal(updated.shifts[1].id, event.shifts[1].id, 'gleicher Name = gleiche Rolle');
  // Ohne `shifts` bleibt die Besetzung, wie sie ist.
  const again = await admin.updateEvent(event.id, { notes: 'Einlass 18 Uhr' }, updated.version);
  assert.equal(again.shifts.length, 3);
});

test('Ältere Daten bekommen leere Besetzung', () => {
  const data = migrate({ schemaVersion: 6, items: [], events: [{ id: 'e1', title: 'Alt', items: [], cues: [] }] });
  assert.deepEqual(data.events[0].shifts, []);
  assert.equal(data.events[0].time, '');
  assert.deepEqual(sanitizeShifts(undefined, [{ id: 'x' }]), [{ id: 'x' }]);
});

test('Text der Benachrichtigung', () => {
  const event = {
    id: 'e1', title: 'Sommerkonzert', date: '2026-12-06', time: '18:30', location: 'Aula',
    shifts: [{ id: 'a', role: 'Licht', needed: 1, people: [{ userId: 'u' }] }, { id: 'b', role: 'Auf-/Abbau', needed: 3, people: [] }],
  };
  const n = shiftNotification(event, { dateText: 'Sa., 6.12.' });
  assert.equal(n.title, 'Neue Veranstaltung: Sommerkonzert');
  assert.equal(n.body, 'Sa., 6.12. · 18:30 Uhr · Aula\nGesucht: 3× Auf-/Abbau\nTippen, um dich einzutragen.');
  assert.equal(n.url, '#/veranstaltungen/e1/team');
  assert.equal(n.tag, 'event-e1');
  assert.match(shiftNotification(event, { reminder: true }).title, /^Noch Leute gesucht/);
});
