import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { JsonFileStore } from '../src/storage/JsonFileStore.js';

let server, base, dir, file;

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'inventar-'));
  file = path.join(dir, 'inventar.json');
  server = createApp(new JsonFileStore(file)).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await rm(dir, { recursive: true, force: true }); });

const api = async (method, url, body) => {
  const res = await fetch(base + url, {
    method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
  });
  return { status: res.status, revision: res.headers.get('X-Revision'), body: await res.json() };
};

test('API: Geräte und Konflikte, Daten landen in der Datei', async () => {
  const created = await api('POST', '/api/items', { name: 'Funkstrecke', quantity: 2 });
  assert.equal(created.status, 201);
  const { id } = created.body;

  const ok = await api('PUT', `/api/items/${id}`, { notes: 'neu', version: 1 });
  assert.equal(ok.status, 200);
  const conflict = await api('PUT', `/api/items/${id}`, { notes: 'alt', version: 1 });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.current.notes, 'neu');

  const bad = await api('POST', '/api/items', { name: '' });
  assert.equal(bad.status, 400);

  const onDisk = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(onDisk.items[0].name, 'Funkstrecke');
  assert.equal(String(onDisk.revision), (await api('GET', '/api/revision')).revision);
});

test('API: Veranstaltung mit Rückkontrolle', async () => {
  const items = await api('GET', '/api/items');
  const created = await api('POST', '/api/events', { title: 'Sommerfest', date: '2027-07-01' });
  assert.equal(created.status, 201);
  const id = created.body.id;
  const itemId = items.body[0].id;

  const withItems = await api('PUT', `/api/events/${id}/items`, { itemIds: [itemId], version: 1 });
  assert.equal(withItems.body.items.length, 1);
  const stale = await api('PUT', `/api/events/${id}/items`, { itemIds: [], version: 1 });
  assert.equal(stale.status, 409);

  const upd = await api('PATCH', `/api/events/${id}/items/${itemId}`, { status: 'vorhanden' });
  assert.equal(upd.body.items[0].returned, 2);
  const done = await api('POST', `/api/events/${id}/return-check/complete`, {});
  assert.ok(done.body.returnCheck.completedAt);
  const reopened = await api('POST', `/api/events/${id}/return-check/reopen`, {});
  assert.equal(reopened.body.returnCheck.completedAt, null);
});

test('API: Excel-Export', async () => {
  const res = await fetch(`${base}/api/export/inventar.xlsx`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /spreadsheetml/);
  const bytes = new Uint8Array(await res.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04], 'ZIP-Signatur');
});

test('Datei-Speicher übersteht Neustart', async () => {
  const again = new JsonFileStore(file);
  const data = await again.read();
  assert.equal(data.items.length, 1);
  assert.equal(data.events.length, 1);
});

test('Liefert die Web-App aus', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Technik-Inventar/);
  const shared = await fetch(`${base}/shared/inventory.js`);
  assert.equal(shared.status, 200);
});
