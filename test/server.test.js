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

test('API: Kontrolle durchführen', async () => {
  const check = await api('POST', '/api/checks', { title: 'Sommerfest' });
  assert.equal(check.status, 201);
  const itemId = check.body.entries[0].itemId;
  const upd = await api('PATCH', `/api/checks/${check.body.id}/entries/${itemId}`, { status: 'vorhanden' });
  assert.equal(upd.body.entries[0].returned, 2);
  const done = await api('POST', `/api/checks/${check.body.id}/complete`, {});
  assert.equal(done.body.status, 'abgeschlossen');
});

test('Datei-Speicher übersteht Neustart', async () => {
  const again = new JsonFileStore(file);
  const data = await again.read();
  assert.equal(data.items.length, 1);
  assert.equal(data.checks.length, 1);
});

test('Liefert die Web-App aus', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Technik-Inventar/);
  const shared = await fetch(`${base}/shared/inventory.js`);
  assert.equal(shared.status, 200);
});
