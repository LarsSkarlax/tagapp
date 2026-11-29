import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InventoryService, AuthError, ConflictError, migrate } from '../public/shared/inventory.js';
import {
  DEFAULT_STAGE_TYPES, elementPatch, elementBounds, planBase, planSize, stageItemIds, venueUsage, channelText,
  normalizeRotation, presetElements, sanitizeStageTypes,
} from '../public/shared/stage.js';
import { MemoryStore } from './memory-store.js';

const LARS = { id: 'u1', username: 'lars', displayName: 'Lars', role: 'admin', active: true };
const MIA = { id: 'u2', username: 'mia', displayName: 'Mia', role: 'mitglied', active: true };

async function setup() {
  const store = new MemoryStore();
  const s = new InventoryService(store, { actor: () => LARS });
  const mia = new InventoryService(store, { actor: () => MIA });
  const guest = new InventoryService(store);
  const ev = await s.createEvent({ title: 'Sommerkonzert', date: '2027-06-20', location: 'Aula' });
  return { store, s, mia, guest, ev };
}

test('Orte: anlegen mit Vorlage, ändern, Versionsprüfung, nur angemeldet', async () => {
  const { s, mia, guest } = await setup();
  await assert.rejects(guest.createVenue({ name: 'Aula', width: 20, depth: 15 }), AuthError);
  await assert.rejects(s.createVenue({ name: '', width: 20, depth: 15 }), { name: 'ValidationError' });
  await assert.rejects(s.createVenue({ name: 'X', width: 0, depth: 15 }), { name: 'ValidationError' });
  const aula = await mia.createVenue({ name: 'Aula', width: 20, depth: 15, preset: 'buehne' });
  assert.equal(aula.elements.length, 3, 'Bühne, Publikum, Bühnenkante');
  assert.ok(aula.elements.every((e) => e.id && e.category === 'Ort'));
  const leer = await s.createVenue({ name: 'Schulhof', width: 30, depth: 25 });
  assert.equal(leer.elements.length, 0);
  assert.deepEqual((await s.listVenues()).map((v) => v.name), ['Aula', 'Schulhof']);

  const changed = await s.updateVenue(aula.id, { name: 'Aula (Neubau)', width: 22 }, aula.version);
  assert.equal(changed.width, 22);
  assert.equal(changed.depth, 15);
  await assert.rejects(s.updateVenue(aula.id, { name: 'Alt' }, aula.version), ConflictError);

  const copy = await s.createVenue({ name: 'Aula Kopie', width: 22, depth: 15, fromVenueId: aula.id });
  assert.equal(copy.elements.length, 3);
  assert.notEqual(copy.elements[0].id, aula.elements[0].id);
});

test('Bühnenplan: auf einem Ort oder freie Fläche, Größe kommt vom Ort', async () => {
  const { s, guest, ev } = await setup();
  const aula = await s.createVenue({ name: 'Aula', width: 20, depth: 15, preset: 'buehne' });
  await assert.rejects(guest.createStagePlan(ev.id, { venueId: aula.id }), AuthError);
  let event = await s.createStagePlan(ev.id, { venueId: aula.id });
  const [plan] = event.stage.plans;
  assert.equal(plan.name, 'Aula');
  assert.deepEqual([plan.width, plan.depth, plan.venueId], [20, 15, aula.id]);
  assert.equal(event.version, ev.version, 'Die Veranstaltung selbst behält ihre Version');

  event = await s.createStagePlan(ev.id, { name: 'Schulhof-Bühne', width: 8, depth: 6 });
  const free = event.stage.plans[1];
  assert.deepEqual([free.venueId, free.width, free.depth], [null, 8, 6]);

  // Ort ändert sich → Plan zeigt den neuen Stand.
  const venues = await s.listVenues();
  await s.updateVenue(aula.id, { width: 24 }, aula.version);
  const fresh = (await s.getEvent(ev.id)).stage.plans[0];
  assert.deepEqual(planSize(fresh, await s.listVenues()), { width: 24, depth: 15 });
  assert.equal(planBase(fresh, venues).elements.length, 3);

  // Umbenennen, Versionsprüfung, Wechsel auf freie Fläche
  event = await s.updateStagePlan(ev.id, plan.id, { name: 'Band' }, plan.version);
  await assert.rejects(s.updateStagePlan(ev.id, plan.id, { name: 'X' }, plan.version), ConflictError);
  event = await s.updateStagePlan(ev.id, plan.id, { venueId: null, width: 5, depth: 4 });
  assert.deepEqual([event.stage.plans[0].venueId, event.stage.plans[0].width], [null, 5]);

  event = await s.deleteStagePlan(ev.id, free.id);
  assert.equal(event.stage.plans.length, 1);
  const history = await s.listHistory({ entityId: ev.id });
  assert.ok(history.some((h) => h.text.includes('Bühnenplan „Schulhof-Bühne“ angelegt')));
});

test('Elemente: Baustein übernehmen, Felder einzeln ändern, mehrere verschieben, löschen, Reihenfolge', async () => {
  const { s, mia, guest, ev } = await setup();
  const mic = await s.createItem({ name: 'Shure SM58', inventoryNumber: 'T-012' });
  let event = await s.createStagePlan(ev.id, { name: 'Band', width: 10, depth: 8 });
  const where = { eventId: ev.id, planId: event.stage.plans[0].id };
  await assert.rejects(guest.addStageElement(where, { typeId: 'mic' }), AuthError);

  event = await mia.addStageElement(where, { typeId: 'mic', x: 3, y: 2, label: 'Gesang Lead', itemId: mic.id });
  let [el] = event.stage.plans[0].elements;
  assert.deepEqual([el.kind, el.shape, el.category, el.w, el.label, el.itemId], ['Mikrofon (Stativ)', 'round', 'Ton', 0.35, 'Gesang Lead', mic.id]);
  assert.equal(el.updatedBy.name, 'Mia');

  await assert.rejects(s.addStageElement(where, { typeId: 'mic', itemId: 'gibtsnicht' }), { name: 'NotFoundError' });
  await assert.rejects(s.updateStageElement(where, el.id, { color: 'rot' }), { name: 'ValidationError' });
  await assert.rejects(s.updateStageElement(where, el.id, { shape: 'stern' }), { name: 'ValidationError' });

  // Zwei Leute gleichzeitig: einer verschiebt, eine beschriftet – beides bleibt.
  await Promise.all([
    s.updateStageElement(where, el.id, { x: 4.234, y: 2.5, rot: -90 }),
    mia.updateStageElement(where, el.id, { note: 'mit Klammer' }),
  ]);
  event = await s.getEvent(ev.id);
  [el] = event.stage.plans[0].elements;
  assert.deepEqual([el.x, el.y, el.rot, el.note, el.label], [4.23, 2.5, 270, 'mit Klammer', 'Gesang Lead']);

  // Mehrere auf einmal anlegen und verschieben
  event = await s.addStageElements(where, [
    { kind: 'Tänzer:in', shape: 'person', color: '#db2777', x: 1, y: 1, label: 'Anna' },
    { kind: 'Tänzer:in', shape: 'person', color: '#db2777', x: 2, y: 1, label: 'Ben' },
  ]);
  const [, a, b] = event.stage.plans[0].elements;
  event = await s.updateStageElements(where, [{ id: a.id, x: 1.5 }, { id: b.id, x: 2.5 }, { id: 'weg', x: 1 }]);
  assert.deepEqual(event.stage.plans[0].elements.map((e) => e.x), [4.23, 1.5, 2.5]);

  event = await s.arrangeStageElement(where, b.id, 'back');
  assert.deepEqual(event.stage.plans[0].elements.map((e) => e.label), ['Ben', 'Gesang Lead', 'Anna']);
  event = await s.deleteStageElements(where, [a.id, b.id]);
  assert.deepEqual(event.stage.plans[0].elements.map((e) => e.label), ['Gesang Lead']);
  assert.deepEqual(stageItemIds(event), [mic.id]);
});

test('Elemente am Ort selbst (feste Dinge wie Steckdosen)', async () => {
  const { s, ev } = await setup();
  const aula = await s.createVenue({ name: 'Aula', width: 20, depth: 15 });
  let venue = await s.addStageElement({ venueId: aula.id }, { typeId: 'outlet', x: 1, y: 1, label: 'Steckdose links (16 A)' });
  assert.equal(venue.elements.length, 1);
  assert.equal(venue.version, aula.version, 'Elemente ändern nicht die Version des Ortes');
  venue = await s.updateStageElement({ venueId: aula.id }, venue.elements[0].id, { x: 0.3 });
  assert.equal(venue.elements[0].x, 0.3);
  await s.createStagePlan(ev.id, { venueId: aula.id });
  assert.equal(venueUsage(aula.id, await s.listEvents()).length, 1);
});

test('Plan kopieren (auch aus anderer Veranstaltung) und Ort löschen hinterlässt eine Kopie', async () => {
  const { s, ev } = await setup();
  const aula = await s.createVenue({ name: 'Aula', width: 20, depth: 15, preset: 'buehne' });
  let event = await s.createStagePlan(ev.id, { venueId: aula.id, name: 'Band' });
  const plan = event.stage.plans[0];
  await s.addStageElement({ eventId: ev.id, planId: plan.id }, { typeId: 'drums', x: 10, y: 3 });

  const other = await s.createEvent({ title: 'Theater' });
  event = await s.createStagePlan(other.id, { fromEventId: ev.id, fromPlanId: plan.id });
  const copy = event.stage.plans[0];
  assert.deepEqual([copy.name, copy.venueId, copy.elements.length, copy.elements[0].kind], ['Band (Kopie)', aula.id, 1, 'Schlagzeug']);

  // Tanz: Formation 2 als Kopie von Formation 1 in derselben Veranstaltung
  event = await s.createStagePlan(ev.id, { fromPlanId: plan.id, name: 'Formation 2' });
  assert.equal(event.stage.plans[1].name, 'Formation 2');

  await s.deleteVenue(aula.id);
  const after = (await s.getEvent(ev.id)).stage.plans[0];
  assert.equal(after.venueId, null);
  assert.deepEqual([after.width, after.depth, after.base.length], [20, 15, 3]);
  assert.equal(planBase(after, []).elements.length, 3);
});

test('Bausteine: Standard, eigene Liste (jeder angemeldete), zurücksetzen', async () => {
  const { s, mia, guest } = await setup();
  assert.equal((await s.getStageTypes()).length, DEFAULT_STAGE_TYPES.length);
  await assert.rejects(guest.setStageTypes([]), AuthError);
  await assert.rejects(mia.setStageTypes([{ name: 'X', shape: 'rect', w: 1, h: 1, color: 'blau' }]), { name: 'ValidationError' });
  const list = await mia.setStageTypes([
    ...DEFAULT_STAGE_TYPES.slice(0, 2),
    { name: 'Nebelmaschine', category: 'Effekte', shape: 'rect', w: 0.6, h: 0.4, color: '#94A3B8', symbol: 'Fog' },
  ]);
  assert.equal(list.length, 3);
  assert.equal(list[2].color, '#94a3b8');
  assert.ok(list[2].id);
  assert.deepEqual(list.slice(0, 2).map((t) => t.id), ['area', 'audience']);
  assert.equal((await s.setStageTypes(null)).length, DEFAULT_STAGE_TYPES.length);
});

test('Hilfsfunktionen: Drehung, Umrandung, Kanaltext, Vorlagen, doppelte ids', () => {
  assert.equal(normalizeRotation(-45), 315);
  assert.equal(normalizeRotation(725), 5);
  const b = elementBounds({ x: 5, y: 5, w: 4, h: 2, rot: 90, shape: 'rect' });
  assert.deepEqual([b.x1, b.x2, b.y1, b.y2].map((n) => Math.round(n * 100) / 100), [4, 6, 3, 7]);
  assert.deepEqual(elementPatch({ label: ' Gesang ', bogus: 1 }), { label: 'Gesang' });
  assert.equal(channelText({ deviceId: 'd1', dir: 'in', n: 3 }, [{ id: 'd1', name: 'Stagebox' }]), 'Stagebox 3');
  assert.equal(channelText({ deviceId: 'd1', dir: 'out', n: 2 }, [{ id: 'd1', name: 'Mischpult' }]), 'Mischpult Aus 2');
  assert.equal(channelText({ deviceId: 'weg', dir: 'in', n: 1 }, []), '');
  for (const p of ['leer', 'buehne', 'arena', 'podium']) {
    for (const el of presetElements(p, 12, 9)) assert.ok(el.w > 0 && el.h > 0 && el.x > 0 && el.y > 0, `${p}: ${el.label}`);
  }
  let n = 0;
  const ids = sanitizeStageTypes([{ id: 'a', name: 'A', shape: 'rect', w: 1, h: 1, color: '#000000' }, { id: 'a', name: 'B', shape: 'rect', w: 1, h: 1, color: '#000000' }], () => `neu${++n}`).map((t) => t.id);
  assert.deepEqual(ids, ['a', 'neu1']);
});

test('Sicherung: Orte und Bausteine kommen mit, ältere Daten bekommen eine leere Liste', async () => {
  const { s } = await setup();
  await s.createVenue({ name: 'Aula', width: 20, depth: 15 });
  await s.setStageTypes(DEFAULT_STAGE_TYPES.slice(0, 3));
  const backup = await s.exportData();
  assert.equal(backup.venues.length, 1);
  const { venues, stageTypes, ...old } = backup;
  assert.deepEqual(migrate(old).venues, []);
  await s.importData(old);
  assert.equal((await s.listVenues()).length, 0);
  assert.equal((await s.getStageTypes()).length, DEFAULT_STAGE_TYPES.length);
  await s.importData(backup);
  assert.equal((await s.listVenues()).length, 1);
  assert.equal((await s.getStageTypes()).length, 3);
});
