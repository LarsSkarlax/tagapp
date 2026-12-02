import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InventoryService, ConflictError, AuthError, ForbiddenError, migrate } from '../public/shared/inventory.js';
import {
  DEFAULT_PATCH_DEVICES, channelRows, deviceSummary, patchUsedCount, patchItemIds, channelPatch,
  deviceTemplates, deviceKind, portLabel,
} from '../public/shared/patch.js';
import { channelText } from '../public/shared/stage.js';
import { MemoryStore } from './memory-store.js';

const LARS = { id: 'u1', username: 'lars', displayName: 'Lars', role: 'admin', active: true };
const MIA = { id: 'u2', username: 'mia', displayName: 'Mia', role: 'mitglied', active: true };

async function setup() {
  const store = new MemoryStore();
  const s = new InventoryService(store, { actor: () => LARS });
  const mia = new InventoryService(store, { actor: () => MIA });
  const guest = new InventoryService(store);
  const ev = await s.createEvent({ title: 'Schulkonzert', date: '2027-03-12' });
  return { store, s, mia, guest, ev };
}

test('Kanalbelegung: Standard ist Mischpult und Stagebox mit je 20 Ein- und Ausgängen', async () => {
  const { s, ev } = await setup();
  assert.deepEqual(await s.getPatchDefaults(), DEFAULT_PATCH_DEVICES.map((d) => ({ ...d })));
  assert.equal(ev.patch, undefined, 'Neue Veranstaltungen bleiben unverändert');
  const event = await s.createPatch(ev.id);
  assert.deepEqual(event.patch.devices.map((d) => [d.name, d.inputs, d.outputs]), [['Mischpult', 20, 20], ['Stagebox', 20, 20]]);
  assert.equal(event.version, 1, 'Die Veranstaltung selbst behält ihre Version');
  await assert.rejects(s.createPatch(ev.id), { name: 'ValidationError' }, 'nicht doppelt anlegen');
  const rows = channelRows(event.patch.devices[0], 'in');
  assert.equal(rows.length, 20);
  assert.deepEqual(rows.map((r) => r.n).slice(0, 3), [1, 2, 3]);
});

test('Kanalbelegung: Standard-Geräte einstellbar, nur für Admins', async () => {
  const { s, mia, ev } = await setup();
  await assert.rejects(mia.setPatchDefaults([{ name: 'X', inputs: 1, outputs: 1 }]), ForbiddenError);
  await assert.rejects(s.setPatchDefaults([{ name: 'X', inputs: 0, outputs: 0 }]), { name: 'ValidationError' });
  await assert.rejects(s.setPatchDefaults([{ name: 'X', inputs: 500, outputs: 1 }]), { name: 'ValidationError' });
  await s.setPatchDefaults([{ name: 'Mischpult', inputs: 20, outputs: 20 }, { name: 'Stagebox', inputs: 16, outputs: 8 }]);
  const event = await mia.createPatch(ev.id);
  assert.deepEqual(event.patch.devices.map((d) => [d.inputs, d.outputs]), [[20, 20], [16, 8]]);
});

test('Kanalbelegung: Kanäle eintragen, Felder einzeln, leere Kanäle verschwinden', async () => {
  const { s, mia, guest, ev, store } = await setup();
  const [mixer] = (await s.createPatch(ev.id)).patch.devices;
  const [mic] = [await s.createItem({ name: 'Shure SM58', category: 'Mikrofone', inventoryNumber: 'T-012' })];
  await assert.rejects(guest.setPatchChannel(ev.id, mixer.id, 'in', 1, { label: 'X' }), AuthError);
  await assert.rejects(s.setPatchChannel(ev.id, mixer.id, 'quer', 1, { label: 'X' }), { name: 'ValidationError' });
  await assert.rejects(s.setPatchChannel(ev.id, mixer.id, 'in', 0, { label: 'X' }), { name: 'ValidationError' });

  // Zwei Leute füllen gleichzeitig verschiedene Spalten derselben Zeile.
  await Promise.all([
    s.setPatchChannel(ev.id, mixer.id, 'in', 3, { label: 'Gesang Lead' }),
    mia.setPatchChannel(ev.id, mixer.id, 'in', 3, { device: 'Shure SM58 (T-012)', itemId: mic.id }),
  ]);
  let event = await s.setPatchChannel(ev.id, mixer.id, 'in', 4, { label: 'Akustikgitarre', phantom: true, note: 'DI-Box' });
  event = await s.setPatchChannel(ev.id, mixer.id, 'out', 1, { label: 'Monitor links' });
  const d = event.patch.devices[0];
  const ch3 = channelRows(d, 'in')[2];
  assert.equal(ch3.label, 'Gesang Lead');
  assert.equal(ch3.itemId, mic.id);
  assert.equal(channelRows(d, 'in')[3].phantom, true);
  assert.equal(channelRows(d, 'out')[0].label, 'Monitor links');
  assert.deepEqual(deviceSummary(d), { usedIn: 2, usedOut: 1, outside: 0 });
  assert.equal(patchUsedCount(event), 3);
  assert.deepEqual(patchItemIds(event), [mic.id]);

  // Text im Gerätefeld geändert → Verknüpfung gelöst
  event = await s.setPatchChannel(ev.id, mixer.id, 'in', 3, { device: 'Beta 58' });
  assert.equal(channelRows(event.patch.devices[0], 'in')[2].itemId, null);
  await assert.rejects(s.setPatchChannel(ev.id, mixer.id, 'in', 3, { itemId: 'gibt-es-nicht' }), /nicht gefunden/);

  // Alles leeren → Kanal wird nicht mehr gespeichert
  event = await s.setPatchChannel(ev.id, mixer.id, 'out', 1, { label: '' });
  assert.equal(event.patch.devices[0].channels.filter((c) => c.dir === 'out').length, 0);
  assert.equal((await store.read()).history.filter((h) => h.action === 'patch').length, 1, 'Einzelne Kanäle füllen den Verlauf nicht');
});

test('Kanalbelegung: Geräte ändern, verkleinern, ergänzen, entfernen', async () => {
  const { s, mia, ev } = await setup();
  const [, box] = (await s.createPatch(ev.id)).patch.devices;
  await s.setPatchChannel(ev.id, box.id, 'in', 18, { label: 'Funk 1' });
  let event = await s.updatePatchDevice(ev.id, box.id, { inputs: 16, outputs: 8 }, box.version);
  let d = event.patch.devices[1];
  assert.equal(d.inputs, 16);
  const rows = channelRows(d, 'in');
  assert.equal(rows.length, 17, '16 Anschlüsse plus der Eintrag dahinter');
  assert.equal(rows.at(-1).outside, true);
  assert.equal(deviceSummary(d).outside, 1);
  await assert.rejects(mia.updatePatchDevice(ev.id, box.id, { name: 'Alt' }, box.version), ConflictError);

  event = await mia.addPatchDevice(ev.id, { name: 'Stagebox 2', inputs: 8, outputs: 4 });
  assert.equal(event.patch.devices.length, 3);
  event = await s.deletePatchDevice(ev.id, event.patch.devices[2].id);
  assert.deepEqual(event.patch.devices.map((x) => x.name), ['Mischpult', 'Stagebox']);
  d = event.patch.devices[1];
  assert.equal(d.version, 2);
});

test('Kanalbelegung: von anderer Veranstaltung übernehmen', async () => {
  const { s, ev } = await setup();
  const [mixer] = (await s.createPatch(ev.id)).patch.devices;
  await s.setPatchChannel(ev.id, mixer.id, 'in', 1, { label: 'Moderation', device: 'Funk 1' });
  const other = await s.createEvent({ title: 'Abiball' });
  await assert.rejects(s.createPatch(other.id, { fromEventId: other.id }), { name: 'ValidationError' });
  const copy = await s.createPatch(other.id, { fromEventId: ev.id });
  assert.equal(copy.patch.devices.length, 2);
  assert.notEqual(copy.patch.devices[0].id, mixer.id, 'Neue ids');
  assert.equal(channelRows(copy.patch.devices[0], 'in')[0].label, 'Moderation');
  const empty = await s.createEvent({ title: 'Leer' });
  await assert.rejects(s.createPatch(empty.id, { fromEventId: (await s.createEvent({ title: 'Ohne' })).id }), /keine Kanalbelegung/);
});

test('Kanalbelegung: übersteht Sicherung und Einlesen', async () => {
  const { s, ev } = await setup();
  await s.setPatchDefaults([{ name: 'Pult', inputs: 32, outputs: 16 }]);
  const [mixer] = (await s.createPatch(ev.id)).patch.devices;
  await s.setPatchChannel(ev.id, mixer.id, 'in', 1, { label: 'Kick' });
  const backup = await s.exportData();
  const fresh = new InventoryService(new MemoryStore(), { actor: () => LARS });
  await fresh.importData(migrate(backup));
  assert.deepEqual(await fresh.getPatchDefaults(), [{ name: 'Pult', inputs: 32, outputs: 16 }]);
  assert.equal(channelRows((await fresh.getEvent(ev.id)).patch.devices[0], 'in')[0].label, 'Kick');
});

test('channelPatch: nur mitgeschickte Felder', () => {
  assert.deepEqual(channelPatch({ label: ' Bass ' }), { label: 'Bass' });
  assert.deepEqual(channelPatch({ phantom: 1 }), { phantom: true });
  assert.throws(() => channelPatch({ label: 'x'.repeat(81) }), /zu lang/);
});

test('Kanalbelegung: Geräte beim Anlegen auswählen, auch Allen&Heath SQ5', async () => {
  const { s, ev } = await setup();
  await assert.rejects(s.createPatch(ev.id, { devices: [] }), /mindestens ein Gerät/);
  await assert.rejects(s.createPatch(ev.id, { devices: [{ model: 'gibt-es-nicht' }] }), /Unbekannte Gerätevorlage/);
  const event = await s.createPatch(ev.id, { devices: [{ model: 'sq5' }, { name: 'Stagebox', kind: 'stagebox', inputs: 16, outputs: 8 }] });
  const [sq5, box] = event.patch.devices;
  assert.deepEqual([sq5.name, sq5.kind, sq5.model, sq5.inputs, sq5.outputs], ['Allen&Heath SQ5', 'mischpult', 'sq5', 22, 15]);
  assert.deepEqual([box.name, box.kind, box.inputs, box.outputs], ['Stagebox', 'stagebox', 16, 8]);

  // Benannte Anschlüsse: 16× XLR, USB, ST3 (3,5 mm), ST1/ST2 (6,3 mm, je L/R)
  const ins = channelRows(sq5, 'in').map((r) => r.port);
  assert.deepEqual(ins.map((p) => p.name), [...Array.from({ length: 16 }, (_, i) => String(i + 1)), 'USB', 'ST3', 'ST1 L', 'ST1 R', 'ST2 L', 'ST2 R']);
  assert.equal(ins.filter((p) => p.conn === 'XLR').length, 16);
  assert.equal(ins.filter((p) => p.phantom).length, 16, '48 V nur an den XLR-Eingängen');
  assert.equal(ins.find((p) => p.name === 'ST3').conn, 'Klinke 3,5 mm');
  assert.equal(ins.filter((p) => p.conn === 'Klinke 6,3 mm').length, 4);
  // 12× XLR, A/B Out (6,3 mm), AES Out
  const outs = channelRows(sq5, 'out').map((r) => r.port);
  assert.deepEqual(outs.slice(12).map((p) => p.name), ['A Out', 'B Out', 'AES Out']);
  assert.equal(outs.filter((p) => p.conn === 'XLR').length, 12);
  assert.equal(portLabel(sq5, 'in', 19), 'Ein ST1 L');
  assert.equal(channelText({ deviceId: sq5.id, dir: 'out', n: 15 }, event.patch.devices), 'Allen&Heath SQ5 Aus AES Out');

  // Anschlüsse eines Modells lassen sich nicht verändern, der Name schon.
  const updated = await s.updatePatchDevice(ev.id, sq5.id, { name: 'FOH-Pult', inputs: 4 }, sq5.version);
  assert.deepEqual([updated.patch.devices[0].name, updated.patch.devices[0].inputs], ['FOH-Pult', 22]);
  // Kopie in andere Veranstaltung behält das Modell
  const copy = await s.createPatch((await s.createEvent({ title: 'Abiball' })).id, { fromEventId: ev.id });
  assert.equal(copy.patch.devices[0].model, 'sq5');
});

test('Kanalbelegung: Auswahl-Vorlagen = Standard-Geräte + feste Modelle', async () => {
  const { s } = await setup();
  await s.setPatchDefaults([{ name: 'Funk-Rack', kind: 'funk', inputs: 0, outputs: 4 }, { name: 'Stagebox 32' , inputs: 32, outputs: 8 }]);
  const templates = deviceTemplates(await s.getPatchDefaults());
  assert.deepEqual(templates.map((t) => [t.key, t.name, t.kind]), [
    ['default:0', 'Funk-Rack', 'funk'], ['default:1', 'Stagebox 32', 'stagebox'], ['model:sq5', 'Allen&Heath SQ5', 'mischpult'],
  ]);
  await assert.rejects(s.setPatchDefaults([{ name: 'X', kind: 'toaster', inputs: 1, outputs: 1 }]), /Gerätetyp/);
  assert.equal(deviceKind({ name: 'Mischpult' }), 'mischpult', 'ältere Daten ohne Typ');
});
