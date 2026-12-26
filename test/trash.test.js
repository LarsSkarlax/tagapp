import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InventoryService, ValidationError, NotFoundError, ForbiddenError, migrate, emptyData } from '../public/shared/inventory.js';
import { TRASH_DAYS, trashDaysLeft, isTrashExpired, trashFiles } from '../public/shared/trash.js';
import { MemoryStore } from './memory-store.js';

const ADMIN = { id: 'u-admin', username: 'admin', displayName: 'Ada Admin', role: 'admin', active: true };
const MEMBER = { id: 'u-m', username: 'mia', displayName: 'Mia', role: 'mitglied', active: true };
const GUEST = { id: 'u-g', username: 'gast', displayName: 'Gast', role: 'gast', active: true };
const as = (actor, store) => new InventoryService(store, { actor: () => actor });
const uuid = () => globalThis.crypto.randomUUID();

test('Gerät: löschen legt es in den Papierkorb, wiederherstellen holt alles zurück', async () => {
  const store = new MemoryStore();
  const s = as(MEMBER, store);
  const wagen = await s.createLocation({ name: 'Kabelwagen 1' });
  const set = await s.createItem({ name: 'Funk-Case', kind: 'set', locationId: wagen.id });
  const mic = await s.createItem({ name: 'Handsender', setId: set.id });
  const img = await s.addItemImage(set.id, { id: uuid(), width: 10, height: 10, size: 100 });
  const article = await s.createArticle({ title: 'Funk einschalten', body: 'x', itemIds: [set.id] });

  const res = await s.deleteItem(set.id, img.version);
  assert.equal(res.images.length, 0, 'Fotos bleiben, solange es im Papierkorb liegt');
  assert.ok(res.trashId);
  assert.equal((await s.getItem(mic.id)).setId, null, 'Teile liegen jetzt am Ort des Sets');
  assert.equal((await s.getItem(mic.id)).locationId, wagen.id);
  assert.deepEqual((await s.getArticle(article.id)).itemIds, []);

  const trash = await s.listTrash();
  assert.equal(trash.length, 1);
  assert.equal(trash[0].name, 'Funk-Case');
  assert.equal(trash[0].type, 'item');
  assert.equal(trash[0].deletedBy.name, 'Mia');
  assert.equal(trash[0].files, 1);
  assert.equal(trash[0].data, undefined, 'Die Liste enthält nicht den ganzen Datensatz');

  const back = await s.restoreTrash(res.trashId);
  assert.deepEqual(back, { type: 'item', id: set.id, name: 'Funk-Case' });
  const restored = await s.getItem(set.id);
  assert.equal(restored.images.length, 1);
  assert.equal(restored.locationId, wagen.id);
  assert.equal(restored.version, img.version + 1, 'Version zählt weiter, damit offene Dialoge es merken');
  assert.equal((await s.getItem(mic.id)).setId, set.id, 'Teile kommen wieder ins Set');
  assert.equal((await s.getItem(mic.id)).locationId, null);
  assert.deepEqual((await s.getArticle(article.id)).itemIds, [set.id]);
  assert.deepEqual(await s.listTrash(), []);

  const history = await s.listHistory({ entityId: set.id });
  assert.equal(history[0].action, 'restore');
  assert.match(history[0].text, /wiederhergestellt/);
});

test('Wiederherstellen über die id des Datensatzes (für „Rückgängig“)', async () => {
  const s = as(MEMBER, new MemoryStore());
  const event = await s.createEvent({ title: 'Weihnachtsfeier', date: '2026-12-17' });
  await s.addCue(event.id, { title: 'Begrüßung' });
  await s.deleteEvent(event.id);
  await assert.rejects(s.getEvent(event.id), NotFoundError);
  await s.restoreTrash(event.id);
  assert.equal((await s.getEvent(event.id)).cues.length, 1);
  await assert.rejects(s.restoreTrash(event.id), NotFoundError, 'Nur einmal');
});

test('Baustein, Bühnenplan und Kanal-Gerät kommen an ihre alte Stelle', async () => {
  const s = as(MEMBER, new MemoryStore());
  const event = await s.createEvent({ title: 'Musical', date: '2027-03-01' });
  for (const title of ['A', 'B', 'C']) await s.addCue(event.id, { title });
  const b = (await s.getEvent(event.id)).cues[1];
  await s.deleteCue(event.id, b.id);
  assert.deepEqual((await s.getEvent(event.id)).cues.map((c) => c.title), ['A', 'C']);
  const trash = await s.listTrash();
  assert.equal(trash[0].type, 'cue');
  assert.equal(trash[0].ctx.eventTitle, 'Musical');
  const res = await s.restoreTrash(b.id);
  assert.equal(res.eventId, event.id);
  assert.deepEqual((await s.getEvent(event.id)).cues.map((c) => c.title), ['A', 'B', 'C']);

  const withPlan = await s.createStagePlan(event.id, { name: 'Aufbau', width: 10, depth: 6 });
  const plan = withPlan.stage.plans[0];
  await s.deleteStagePlan(event.id, plan.id);
  assert.equal((await s.getEvent(event.id)).stage.plans.length, 0);
  await s.restoreTrash(plan.id);
  assert.equal((await s.getEvent(event.id)).stage.plans[0].name, 'Aufbau');

  const patched = await s.createPatch(event.id);
  const device = patched.patch.devices[0];
  await s.deletePatchDevice(event.id, device.id);
  await s.restoreTrash(device.id);
  assert.equal((await s.getEvent(event.id)).patch.devices[0].id, device.id, 'wieder an erster Stelle');
});

test('Baustein einer gelöschten Veranstaltung: erst die Veranstaltung zurückholen', async () => {
  const s = as(MEMBER, new MemoryStore());
  const event = await s.createEvent({ title: 'Konzert', date: '2027-01-10' });
  const cue = (await s.addCue(event.id, { title: 'Song 1' })).cues[0];
  await s.deleteCue(event.id, cue.id);
  await s.deleteEvent(event.id);
  await assert.rejects(s.restoreTrash(cue.id), (err) => err instanceof ValidationError && /zuerst sie wiederherstellen/.test(err.message));
  await s.restoreTrash(event.id);
  await s.restoreTrash(cue.id);
  assert.equal((await s.getEvent(event.id)).cues[0].title, 'Song 1');
});

test('Lagerort: Geräte wandern beim Wiederherstellen zurück', async () => {
  const s = as(MEMBER, new MemoryStore());
  const wagen = await s.createLocation({ name: 'Wagen' });
  const box = await s.createLocation({ name: 'Box 3', parentId: wagen.id });
  const kabel = await s.createItem({ name: 'XLR 10 m', locationId: box.id });
  await s.deleteLocation(box.id);
  assert.equal((await s.getItem(kabel.id)).locationId, wagen.id);
  const [entry] = await s.listTrash();
  assert.equal(entry.ctx.path, 'Wagen › Box 3');
  await s.restoreTrash(entry.id);
  assert.equal((await s.getItem(kabel.id)).locationId, box.id);
  assert.equal((await s.listLocations()).find((l) => l.id === box.id).parentId, wagen.id);
});

test('Veranstaltung mit Dateien: Papierkorb hebt sie auf, endgültig löschen nennt sie', async () => {
  const store = new MemoryStore();
  const s = as(MEMBER, store);
  const event = await s.createEvent({ title: 'Theater' });
  const withFile = await s.addEventAttachment(event.id, { id: uuid(), name: 'Playback.wav', size: 60 * 1024 * 1024 });
  const [att] = withFile.attachments;
  assert.equal(att.type, 'audio');
  assert.equal(withFile.version, event.version, 'kein Konflikt für jemanden, der gerade die Angaben bearbeitet');
  await assert.rejects(s.addEventAttachment(event.id, { id: uuid(), name: 'film.mp4', size: 101 * 1024 * 1024 }), /höchstens 100 MB/);
  await s.updateEvent(event.id, { title: 'Theater 2', attachments: [] }, withFile.version);
  assert.equal((await s.getEvent(event.id)).attachments.length, 1, 'Bearbeiten lässt die Dateien in Ruhe');

  await s.deleteEvent(event.id);
  assert.equal(await s.findAttachment(att.id), null);
  assert.equal((await s.listTrash())[0].files, 1);
  await s.restoreTrash(event.id);
  assert.equal((await s.findAttachment(att.id)).name, 'Playback.wav');
  await s.deleteEvent(event.id);
  assert.deepEqual((await as(ADMIN, store).deleteFromTrash()).attachments, [{ id: att.id }]);
});

test('Wissen und Orte: wiederherstellen, Anhänge bleiben erhalten', async () => {
  const s = as(MEMBER, new MemoryStore());
  const article = await s.createArticle({ title: 'Beamer', body: 'Text' });
  const withFile = await s.addArticleAttachment(article.id, { id: uuid(), name: 'anleitung.pdf', size: 1000 });
  await s.deleteArticle(article.id, withFile.version);
  assert.equal(await s.findAttachment(withFile.attachments[0].id), null, 'Anhang im Papierkorb ist nicht abrufbar');
  await s.restoreTrash(article.id);
  assert.equal((await s.findAttachment(withFile.attachments[0].id)).name, 'anleitung.pdf');

  const venue = await s.createVenue({ name: 'Aula', width: 12, depth: 8 });
  await s.deleteVenue(venue.id);
  await s.restoreTrash(venue.id);
  assert.equal((await s.getVenue(venue.id)).name, 'Aula');
});

test('Rechte: Gäste sehen nichts, endgültig löschen nur Admins', async () => {
  const store = new MemoryStore();
  const admin = as(ADMIN, store);
  const member = as(MEMBER, store);
  const item = await member.createItem({ name: 'Nebelmaschine' });
  const { trashId } = await member.deleteItem(item.id);
  await assert.rejects(as(GUEST, store).listTrash(), ForbiddenError);
  await assert.rejects(as(GUEST, store).restoreTrash(trashId), ForbiddenError);
  await assert.rejects(member.deleteFromTrash(trashId), ForbiddenError);
  await assert.rejects(member.deleteFromTrash(), ForbiddenError);
  const res = await admin.deleteFromTrash(trashId);
  assert.equal(res.removed, 1);
  assert.deepEqual(await admin.listTrash(), []);
  await assert.rejects(admin.deleteFromTrash(trashId), NotFoundError);
  const [h] = await admin.listHistory();
  assert.match(h.text, /endgültig gelöscht/);
});

test('Papierkorb leeren liefert Dateien, die nirgends mehr gebraucht werden', async () => {
  const store = new MemoryStore();
  const s = as(ADMIN, store);
  const a = await s.createItem({ name: 'A' });
  const imgId = uuid();
  const withImg = await s.addItemImage(a.id, { id: imgId, width: 1, height: 1, size: 1 });
  await s.deleteItem(a.id, withImg.version);
  const b = await s.createItem({ name: 'B' });
  await s.deleteItem(b.id);
  const res = await s.deleteFromTrash();
  assert.equal(res.removed, 2);
  assert.deepEqual(res.images, [{ id: imgId }]);
  assert.deepEqual(res.attachments, []);
});

test('Nach 30 Tagen wird automatisch endgültig gelöscht', async () => {
  const store = new MemoryStore();
  const s = as(MEMBER, store);
  const item = await s.createItem({ name: 'Alt' });
  const imgId = uuid();
  const withImg = await s.addItemImage(item.id, { id: imgId, width: 1, height: 1, size: 1 });
  await s.deleteItem(item.id, withImg.version);
  const keep = await s.createItem({ name: 'Neu' });
  await s.deleteItem(keep.id);
  // Den ersten Eintrag künstlich altern lassen
  const old = store.data.trash.find((e) => e.name === 'Alt');
  old.deletedAt = new Date(Date.now() - (TRASH_DAYS * 86400000 + 1000)).toISOString();
  assert.ok(isTrashExpired(old));
  assert.deepEqual((await s.listTrash()).map((e) => e.name), ['Neu'], 'Abgelaufenes taucht nicht mehr auf');
  await assert.rejects(s.restoreTrash(old.id), NotFoundError);

  const res = await new InventoryService(store).purgeExpiredTrash(); // ohne Anmeldung (Zeitplan)
  assert.equal(res.removed, 1);
  assert.deepEqual(res.images, [{ id: imgId }]);
  assert.equal(store.data.trash.length, 1);
  assert.equal((await new InventoryService(store).purgeExpiredTrash()).removed, 0, 'Nichts mehr zu tun');
});

test('Hilfen in shared/trash.js', () => {
  const now = Date.parse('2026-12-20T12:00:00Z');
  const entry = { deletedAt: '2026-12-19T12:00:00Z', type: 'item', data: { images: [{ id: 'x' }] } };
  assert.equal(trashDaysLeft(entry, now), TRASH_DAYS - 1);
  assert.equal(isTrashExpired(entry, now), false);
  assert.deepEqual(trashFiles([entry]), { images: [{ id: 'x' }], attachments: [] });
});

test('Ältere Datenstände bekommen einen leeren Papierkorb, Sicherung enthält ihn', async () => {
  const { trash, ...old } = emptyData();
  assert.deepEqual(migrate(old).trash, []);
  const store = new MemoryStore();
  const s = as(ADMIN, store);
  const item = await s.createItem({ name: 'Weg' });
  await s.deleteItem(item.id);
  const exported = await s.exportData();
  assert.equal(exported.trash.length, 1);
  const other = as(ADMIN, new MemoryStore());
  await other.importData(exported);
  assert.equal((await other.listTrash()).length, 1);
  await other.restoreTrash(item.id);
  assert.equal((await other.getItem(item.id)).name, 'Weg');
});
