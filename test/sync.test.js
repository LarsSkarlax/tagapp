// Nur laden, was sich geändert hat (src/response-cache.js und js/storage/remote-service.js),
// und Anmeldungen, die bei Benutzung länger gelten.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { JsonFileStore } from '../src/storage/JsonFileStore.js';
import { SESSION_DAYS } from '../public/shared/inventory.js';
import { RemoteService } from '../public/js/storage/remote-service.js';

let app, server, store, dir, base, token;
const DAY = 86400000;
before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'sync-'));
  store = new JsonFileStore(path.join(dir, 'inventar.json'));
  app = createApp(store, { imageDir: path.join(dir, 'bilder'), attachmentDir: path.join(dir, 'anhaenge'), pushFile: path.join(dir, 'push.json') });
  server = app.listen(0);
  await new Promise((r) => { server.once('listening', r); });
  base = `http://127.0.0.1:${server.address().port}`;
  const remote = new RemoteService(base);
  ({ token } = await remote.setupFirstAdmin({ displayName: 'Mia', username: 'mia', password: 'geheim123' }));
});
after(async () => { app.locals.liveHub.close(); server.close(); await rm(dir, { recursive: true, force: true }); });

const get = async (route, headers = {}) => {
  const res = await fetch(`${base}/api${route}`, { headers: { Authorization: `Bearer ${token}`, ...headers } });
  return { headers: res.headers, body: await res.json() };
};
const device = () => { const s = new RemoteService(base); s.setToken(token); return s; };

test('Unverändertes kommt nicht noch einmal, Geändertes schon', async () => {
  const s = device();
  await s.createItem({ name: 'Mischpult' });
  const first = await get('/items');
  const tag = first.headers.get('X-Stand');
  const again = await get('/items', { 'X-Kenne-Stand': tag });
  assert.equal(again.headers.get('X-Unveraendert'), '1');
  assert.deepEqual(again.body, {});
  await s.createItem({ name: 'Stagebox' });
  const changed = await get('/items', { 'X-Kenne-Stand': tag });
  assert.equal(changed.headers.has('X-Unveraendert'), false);
  assert.equal(changed.body.length, 2);
});

test('Veranstaltungen: nur die geänderten, nach unbekanntem Stand alle', async () => {
  const s = device();
  const a = await s.createEvent({ title: 'A', date: '2027-01-01' });
  await s.createEvent({ title: 'B', date: '2027-01-02' });
  const all = await get('/events');
  assert.equal(all.body.length, 2);
  const from = all.headers.get('X-Revision');
  await s.addCue(a.id, { type: 'programm', title: 'Neu' });
  const { aenderungen } = (await get('/events', { 'X-Kenne-Revision': from })).body;
  assert.equal(aenderungen.reihenfolge.length, 2);
  assert.deepEqual(aenderungen.geaendert.map((e) => e.title), ['A']);
  assert.ok(Array.isArray((await get('/events', { 'X-Kenne-Revision': '0' })).body), 'Stand von vor dem Serverstart');
  assert.ok(Array.isArray((await get('/events', { 'X-Kenne-Revision': '99999' })).body), 'Stand aus der Zukunft');
  assert.ok(Array.isArray((await get('/events', { 'X-Kenne-Revision': 'quatsch' })).body));
});

test('Ein Gerät mit Gedächtnis sieht nach beliebigen Änderungen dasselbe wie eins ohne', async () => {
  const s = device();
  const other = device();
  let seed = 7;
  const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const compare = async (what) => {
    assert.deepEqual(await s.listEvents(), (await get('/events')).body, what);
    assert.deepEqual(await s.listItems(), (await get('/items')).body, what);
  };
  await compare('am Anfang');
  for (let i = 0; i < 40; i++) {
    const events = await other.listEvents();
    const e = events[random(events.length)];
    const who = random(2) ? s : other; // eigene und fremde Änderungen
    const what = random(6);
    if (what === 0 || events.length < 2) await who.createEvent({ title: `E${i}`, date: `2027-02-${10 + random(18)}` });
    else if (what === 1) await who.deleteEvent(e.id, e.version);
    else if (what === 2) await who.addCue(e.id, { type: 'programm', title: `Baustein ${i}` });
    else if (what === 3) await who.updateEvent(e.id, { title: `Umbenannt ${i}`, version: e.version }, e.version);
    else if (e.cues.length) await who.liveControl(e.id, { action: ['next', 'prev', 'reset', 'stop'][random(4)] });
    if (random(3)) await compare(`nach Änderung ${i}`);
  }
  await compare('am Ende');
});

test('Eigener Klick der Regie: Live-Stand sitzt sofort im Gedächtnis', async () => {
  const s = device();
  const e = await s.createEvent({ title: 'Live' });
  await s.addCue(e.id, { type: 'programm', title: 'Eins' });
  await s.addCue(e.id, { type: 'programm', title: 'Zwei' });
  await s.liveControl(e.id, { action: 'next' });
  await s.getEvent(e.id);
  await s.liveControl(e.id, { action: 'next' });
  const entry = s.cache.get(`/events/${e.id}`);
  assert.equal(entry.revision, s.revision, 'auf dem neuesten Stand, ohne noch einmal zu laden');
  assert.deepEqual(entry.data.live, (await get(`/events/${e.id}`)).body.live);
});

test('Was die Oberfläche verändert, ändert nicht das Gedächtnis', async () => {
  const s = device();
  const list = await s.listItems();
  list[0].name = 'kaputt';
  list.length = 1;
  assert.deepEqual(await s.listItems(), (await get('/items')).body);
});

test('Server weg: alter Stand, wenn es einen gibt, sonst eine verständliche Meldung', async () => {
  const s = device();
  const items = await s.listItems();
  s.baseUrl = 'http://127.0.0.1:9';
  assert.deepEqual(await s.listItems(), items);
  await assert.rejects(() => s.listLocations(), (err) => err.offline && /Keine Verbindung zum Server/.test(err.message));
  await assert.rejects(() => s.createItem({ name: 'X' }), /Keine Verbindung zum Server/);
  s.setToken('jemand anderes');
  await assert.rejects(() => s.listItems(), /Keine Verbindung/, 'nach dem Abmelden ist nichts mehr da');
});

test('Gibt es hier einen Server? ja, nein oder gerade weg', async () => {
  assert.equal(await RemoteService.probe(base), 'ja');
  assert.equal(await RemoteService.probe('http://127.0.0.1:9'), 'weg');
  assert.equal(await RemoteService.probe(`${base}/gibt-es-nicht`), 'nein');
});

const session = async () => (await store.read()).sessions.at(-1);
const setExpiry = (ms) => store.transaction((d) => { d.sessions.at(-1).expiresAt = ms; });

test('Anmeldung verlängert sich bei Benutzung, höchstens einmal am Tag', async () => {
  const revision = async () => (await store.read()).revision;
  await setExpiry(Date.now() + 5 * DAY);
  const before = await revision();
  const answers = await Promise.all(Array.from({ length: 6 }, () => get('/items')));
  const { expiresAt } = await session();
  assert.ok(expiresAt > Date.now() + (SESSION_DAYS - 0.1) * DAY);
  assert.ok(answers.some((a) => /tag_sitzung=.*Max-Age=2592000/i.test(a.headers.get('set-cookie') ?? '')), 'das Cookie gilt auch wieder 30 Tage');
  assert.equal(await revision(), before, 'die anderen Geräte müssen deshalb nichts neu laden');
  assert.equal((await get('/items')).headers.get('set-cookie')?.includes('tag_sitzung') ?? false, true, 'ohne Cookie bekommt man es wieder');
  assert.equal((await session()).expiresAt, expiresAt, 'am selben Tag kein zweites Mal');
  // Nur über das Cookie (Fotos, Echtzeit-Kanal) zählt auch als Benutzung.
  await setExpiry(Date.now() + 5 * DAY);
  const res = await fetch(`${base}/api/items`, { headers: { Cookie: `tag_sitzung=${token}` } });
  assert.match(res.headers.get('set-cookie') ?? '', /tag_sitzung=/);
  await res.json();
});

test('Abgelaufen bleibt abgelaufen', async () => {
  await setExpiry(Date.now() - 1000);
  const res = await fetch(`${base}/api/items`, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(res.status, 401);
  assert.ok((await session()).expiresAt < Date.now());
});
