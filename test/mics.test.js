import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InventoryService } from '../public/shared/inventory.js';
import {
  micsEnabled, micRows, micSummary, rolesWithoutMic, micsFor, micsInCue, numberedMics, nextMicName, doubleBooked, wearerLabel,
} from '../public/shared/mics.js';
import { MemoryStore } from './memory-store.js';

const LARS = { id: 'u1', username: 'lars', displayName: 'Lars', role: 'admin', active: true };
const GAST = { id: 'u3', username: 'lehrer', displayName: 'Herr K.', role: 'gast', active: true };

async function setup() {
  const store = new MemoryStore();
  const s = new InventoryService(store, { actor: () => LARS });
  const guest = new InventoryService(store, { actor: () => GAST });
  return { store, s, guest };
}

test('Mikrofon-Belegung: beim Anlegen einschaltbar, sonst aus', async () => {
  const { s } = await setup();
  const small = await s.createEvent({ title: 'Elternabend' });
  assert.equal(small.mics, undefined, 'Kleine Veranstaltungen bleiben unverändert');
  assert.equal(micsEnabled(small), false);
  const theater = await s.createEvent({ title: 'Romeo und Julia', micsEnabled: true });
  assert.deepEqual(theater.mics, { enabled: true, rows: [] });
});

test('Mikrofon-Belegung: beim Bearbeiten ein- und ausschalten, Einträge bleiben', async () => {
  const { s } = await setup();
  let ev = await s.createEvent({ title: 'Theater' });
  ev = await s.updateEvent(ev.id, { micsEnabled: true }, ev.version);
  assert.equal(micsEnabled(ev), true);
  ev = await s.addMicRows(ev.id, [{ mic: 'Headset 1', person: 'Anna', role: 'Julia' }]);
  ev = await s.updateEvent(ev.id, { micsEnabled: false }, ev.version);
  assert.equal(micsEnabled(ev), false);
  assert.equal(micRows(ev).length, 1, 'Ausschalten blendet nur aus');
  ev = await s.updateEvent(ev.id, { title: 'Theater 2' }, ev.version);
  assert.equal(micsEnabled(ev), false, 'Andere Änderungen lassen den Schalter in Ruhe');
  ev = await s.updateEvent(ev.id, { micsEnabled: true }, ev.version);
  assert.equal(micRows(ev)[0].person, 'Anna');
  const history = await s.listHistory({ entityId: ev.id });
  assert.ok(history.some((h) => h.text.includes('Mikrofon-Belegung ausgeschaltet')));
  assert.ok(history.some((h) => h.text.includes('Mikrofon-Belegung eingeschaltet')));
});

test('Mikrofon-Belegung: Zeilen anlegen, ändern, verschieben, löschen', async () => {
  const { s, guest } = await setup();
  const item = await s.createItem({ name: 'Sennheiser EW 100', category: 'Funk', quantity: 1 });
  let ev = await s.createEvent({ title: 'Theater', micsEnabled: true });
  ev = await s.addMicRows(ev.id, numberedMics([], 'Headset', 3).map((mic) => ({ mic })));
  assert.deepEqual(micRows(ev).map((r) => r.mic), ['Headset 1', 'Headset 2', 'Headset 3']);
  const [a, b, c] = micRows(ev);
  ev = await s.updateMicRow(ev.id, a.id, { person: '  Anna ', role: 'Julia', channel: '7', itemId: item.id });
  assert.equal(micRows(ev)[0].person, 'Anna');
  assert.equal(micRows(ev)[0].itemId, item.id);
  assert.equal(micRows(ev)[0].updatedBy.name, 'Lars');
  assert.equal(ev.version, 1, 'Felder ändern die Version der Veranstaltung nicht (gleichzeitig eintragen)');
  await assert.rejects(s.updateMicRow(ev.id, a.id, { itemId: 'gibt-es-nicht' }), { name: 'NotFoundError' });
  await assert.rejects(s.updateMicRow(ev.id, a.id, { note: 'x'.repeat(301) }), { name: 'ValidationError' });
  await assert.rejects(guest.updateMicRow(ev.id, a.id, { person: 'Hacker' }), { status: 403 });

  // Wechsel: gleiche Zeile direkt dahinter kopieren
  ev = await s.addMicRows(ev.id, [{ mic: 'Headset 1', person: 'Ben', role: 'Romeo' }], { afterId: a.id });
  assert.deepEqual(micRows(ev).map((r) => r.mic), ['Headset 1', 'Headset 1', 'Headset 2', 'Headset 3']);

  ev = await s.moveMicRow(ev.id, c.id, 0);
  assert.equal(micRows(ev)[0].id, c.id);
  ev = await s.deleteMicRow(ev.id, b.id);
  assert.equal(micRows(ev).length, 3);
  await assert.rejects(s.deleteMicRow(ev.id, b.id), { name: 'NotFoundError' });
});

test('Mikrofon-Belegung: Zeilen hinzufügen schaltet die Seite ein, Höchstzahl', async () => {
  const { s } = await setup();
  let ev = await s.createEvent({ title: 'Musical' });
  ev = await s.addMicRows(ev.id, [{}]);
  assert.equal(micsEnabled(ev), true);
  assert.equal(micRows(ev)[0].mic, '');
  await assert.rejects(s.addMicRows(ev.id, Array.from({ length: 120 }, () => ({}))), { name: 'ValidationError' });
  await assert.rejects(s.addMicRows(ev.id, []), { name: 'ValidationError' });
});

test('Mikrofon-Belegung: von anderer Veranstaltung übernehmen', async () => {
  const { s } = await setup();
  let old = await s.createEvent({ title: 'Theater 2025', micsEnabled: true });
  old = await s.addMicRows(old.id, [
    { mic: 'Headset 1', channel: '1', person: 'Anna', role: 'Julia', scenes: '1–3' },
    { mic: 'Headset 1', channel: '1', person: 'Ben', role: 'Amme', scenes: '4' },
    { mic: 'Handsender', channel: '9', note: 'Moderation' },
  ]);
  const ev = await s.createEvent({ title: 'Theater 2026' });
  const plain = await s.copyMics(ev.id, old.id);
  assert.equal(micsEnabled(plain), true);
  assert.deepEqual(micRows(plain).map((r) => [r.mic, r.channel, r.person, r.note]), [['Headset 1', '1', '', ''], ['Handsender', '9', '', 'Moderation']]);
  const ev2 = await s.createEvent({ title: 'Wiederholung' });
  const full = await s.copyMics(ev2.id, old.id, { withPeople: true });
  assert.deepEqual(micRows(full).map((r) => r.person), ['Anna', 'Ben', '']);
  await assert.rejects(s.copyMics(ev.id, ev.id), { name: 'ValidationError' });
  const empty = await s.createEvent({ title: 'Leer' });
  await assert.rejects(s.copyMics(ev.id, empty.id), { name: 'ValidationError' });
});

test('Mikrofon-Belegung: Zusammenfassung, geteilte Mikrofone, Rollen ohne Mikrofon', () => {
  const event = {
    mics: {
      enabled: true,
      rows: [
        { id: '1', mic: 'Headset 1', person: 'Anna', role: 'Julia' },
        { id: '2', mic: 'headset 1', person: 'Ben', role: 'Amme' },
        { id: '3', mic: 'Headset 2', person: 'Cem', role: 'Romeo', channel: '8' },
        { id: '4', mic: 'Headset 3', person: '', role: '' },
        { id: '5', mic: 'Handsender', person: 'Cem', role: '' },
      ],
    },
    cues: [{ id: 'c', lines: [{ kind: 'dialog', speaker: 'JULIA' }, { kind: 'direction', text: 'Licht aus' }, { kind: 'dialog', speaker: 'Romeo' }, { kind: 'dialog', speaker: 'Julia' }] }],
  };
  const sum = micSummary(event);
  assert.equal(sum.mics, 4);
  assert.equal(sum.assigned, 3);
  assert.equal(sum.free, 1);
  assert.deepEqual([...sum.shared.keys()], ['headset 1']);
  assert.deepEqual(rolesWithoutMic(event, ['Julia', 'Romeo', 'Mercutio']), ['Mercutio']);
  assert.deepEqual(micsFor(event, 'julia').map((r) => r.id), ['1']);
  assert.deepEqual(micsInCue(event, event.cues[0]).map((r) => r.id), ['1', '3']);
  assert.deepEqual(micsInCue({ ...event, mics: { ...event.mics, enabled: false } }, event.cues[0]), [], 'ausgeschaltet: nichts in der Live-Ansicht');
  assert.deepEqual(doubleBooked(event), ['Cem']);
  assert.equal(wearerLabel(event.mics.rows[0]), 'Anna als Julia');
});

test('Mikrofon-Belegung: Namen durchnummerieren', () => {
  assert.deepEqual(numberedMics([], 'Headset', 3), ['Headset 1', 'Headset 2', 'Headset 3']);
  assert.deepEqual(numberedMics([{ mic: 'Headset 4' }, { mic: 'Handsender 1' }], 'headset', 2), ['headset 5', 'headset 6']);
  assert.equal(nextMicName([{ mic: 'Headset 1' }, { mic: 'Handsender 2' }]), 'Handsender 3');
  assert.equal(nextMicName([]), 'Headset 1');
  assert.deepEqual(numberedMics([], '', 1), ['Mikro 1']);
});

test('Mikrofon-Belegung: Name ohne Inventarnummer für die Live-Ansicht', async () => {
  const { micName } = await import('../public/shared/mics.js');
  assert.equal(micName({ mic: 'Sennheiser EW-D (M-01)', itemId: 'x' }), 'Sennheiser EW-D');
  assert.equal(micName({ mic: 'Headset (rot)', itemId: null }), 'Headset (rot)', 'ohne Verknüpfung bleibt der Name, wie er ist');
});

test('Mikrofon-Belegung: in der Live-Ansicht nur für das Team „Mikros“', async () => {
  const { wantsMics, isMicTeam } = await import('../public/shared/mics.js');
  assert.equal(wantsMics([]), false, '„Alle Teams“ zeigt keine Mikrofone');
  assert.equal(wantsMics(['Ton', 'Licht']), false);
  assert.equal(wantsMics(['Ton', 'Mikros']), true);
  assert.equal(isMicTeam('mikrofone'), true);
  assert.equal(isMicTeam('Mikro'), true);
});
