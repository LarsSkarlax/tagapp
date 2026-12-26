import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { JsonFileStore } from '../src/storage/JsonFileStore.js';

let server, app, base, dir, file;

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'inventar-'));
  file = path.join(dir, 'inventar.json');
  app = createApp(new JsonFileStore(file), { imageDir: path.join(dir, 'bilder'), attachmentDir: path.join(dir, 'anhaenge'), pushFile: path.join(dir, 'push.json') });
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { app.locals.liveHub.close(); server.close(); await rm(dir, { recursive: true, force: true }); });

let token = null;
const api = async (method, url, body, auth = token) => {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, revision: res.headers.get('X-Revision'), body: await res.json() };
};

// Fotos (<img>), Anhänge und der Echtzeit-Kanal laufen über das Cookie, nicht den Header.
const withCookie = (url, opts = {}) => fetch(url, { ...opts, headers: { ...opts.headers, Cookie: `tag_sitzung=${token}` } });

test('API: Anmeldung', async () => {
  assert.equal((await api('GET', '/api/auth/status')).body.hasUsers, false);
  assert.equal((await api('POST', '/api/items', { name: 'X' })).status, 401, 'Ohne Anmeldung kein Schreiben');
  const setup = await api('POST', '/api/auth/setup', { displayName: 'Lars', username: 'lars', password: 'geheim123' });
  assert.equal(setup.status, 200);
  assert.equal((await api('POST', '/api/auth/setup', { username: 'x', password: 'geheim123' })).status, 403);
  assert.equal((await api('POST', '/api/auth/login', { username: 'lars', password: 'falsch' })).status, 401);
  const login = await api('POST', '/api/auth/login', { username: 'lars', password: 'geheim123' });
  token = login.body.token;
  const status = await api('GET', '/api/auth/status');
  assert.equal(status.body.user.displayName, 'Lars');
  assert.equal(status.body.user.password, undefined);
  assert.equal((await api('GET', '/api/users')).body.length, 1);
  assert.equal((await api('GET', '/api/users', undefined, 'falscher-token')).status, 401);
});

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

test('API: Lager und Verlauf', async () => {
  const wagen = await api('POST', '/api/locations', { name: 'Kabelwagen 1' });
  assert.equal(wagen.status, 201);
  const box = await api('POST', '/api/locations', { name: 'Box 1', parentId: wagen.body.id });
  const item = await api('POST', '/api/items', { name: 'XLR 5m', quantity: 10, locationId: box.body.id });
  assert.equal(item.body.updatedBy.name, 'Lars');
  const history = await api('GET', `/api/history?entityId=${item.body.id}`);
  assert.equal(history.body[0].user.name, 'Lars');
  assert.equal((await api('GET', '/api/history', undefined, null)).status, 401);
  const del = await api('DELETE', `/api/locations/${wagen.body.id}`);
  assert.equal(del.status, 400, 'Wagen mit Boxen kann nicht gelöscht werden');
});

test('API: Fotos hochladen, anzeigen, löschen – nicht in der Sicherung', async () => {
  const item = (await api('POST', '/api/items', { name: 'Fotogerät' })).body;
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
  const dataUrl = `data:image/jpeg;base64,${jpeg.toString('base64')}`;

  assert.equal((await api('POST', `/api/items/${item.id}/images`, { full: dataUrl, thumb: dataUrl }, null)).status, 401);
  const png = `data:image/png;base64,${Buffer.from('nope').toString('base64')}`;
  assert.equal((await api('POST', `/api/items/${item.id}/images`, { full: png, thumb: png })).status, 400);
  const fake = `data:image/jpeg;base64,${Buffer.from('<script>').toString('base64')}`;
  assert.equal((await api('POST', `/api/items/${item.id}/images`, { full: fake, thumb: fake })).status, 400);

  const up = await api('POST', `/api/items/${item.id}/images`, { full: dataUrl, thumb: dataUrl, width: 10, height: 5 });
  assert.equal(up.status, 201);
  const [img] = up.body.images;
  assert.equal(img.createdBy.name, 'Lars');

  const res = await withCookie(`${base}/api/images/${img.id}?v=thumb`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/jpeg');
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), jpeg);
  assert.equal((await withCookie(`${base}/api/images/..%2F..%2Finventar.json`)).status, 404, 'Kein Zugriff auf andere Dateien');

  const backup = await api('GET', '/api/export');
  assert.ok(!JSON.stringify(backup.body).includes(jpeg.toString('base64')), 'Keine Bilddaten in der Sicherung');

  const del = await api('DELETE', `/api/items/${item.id}/images/${img.id}`);
  assert.equal(del.body.images.length, 0);
  assert.equal((await withCookie(`${base}/api/images/${img.id}`)).status, 404);

  // Gerät löschen: Fotos bleiben, solange es im Papierkorb liegt …
  const again = await api('POST', `/api/items/${item.id}/images`, { full: dataUrl, thumb: dataUrl });
  const gone = await api('DELETE', `/api/items/${item.id}?version=${again.body.version}`);
  assert.equal((await readdir(path.join(dir, 'bilder'))).length, 2);
  assert.equal((await withCookie(`${base}/api/images/${again.body.images[0].id}`)).status, 200);
  // … wiederherstellen bringt das Gerät samt Foto zurück …
  const back = await api('POST', `/api/trash/${gone.body.trashId}/restore`, {});
  assert.equal(back.status, 200);
  assert.equal((await api('GET', `/api/items/${item.id}`)).body.images.length, 1);
  // … erst endgültig gelöscht verschwinden die Dateien.
  const cur = (await api('GET', `/api/items/${item.id}`)).body;
  const again2 = await api('DELETE', `/api/items/${item.id}?version=${cur.version}`);
  const purge = await api('DELETE', `/api/trash/${again2.body.trashId}`);
  assert.equal(purge.body.removed, 1);
  assert.deepEqual(await readdir(path.join(dir, 'bilder')), []);
});

test('API: Sicherung nur für Admins, ohne Sitzungen', async () => {
  const exp = await api('GET', '/api/export');
  assert.equal(exp.status, 200);
  assert.equal(exp.body.sessions, undefined);
  assert.equal(exp.body.users.length, 1);
  assert.equal((await api('GET', '/api/export', undefined, null)).status, 401);
});

test('API: Excel-Export', async () => {
  const res = await withCookie(`${base}/api/export/inventar.xlsx`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /spreadsheetml/);
  const bytes = new Uint8Array(await res.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04], 'ZIP-Signatur');
});

test('Datei-Speicher übersteht Neustart', async () => {
  const again = new JsonFileStore(file);
  const data = await again.read();
  assert.equal(data.items.length, 2);
  assert.equal(data.events.length, 1);
  assert.equal(data.locations.length, 2);
  assert.equal(data.users.length, 1);
  assert.ok(data.history.length > 5);
});

test('API: Verbrauchsmaterial, Sets und Wissen', async () => {
  const gaffa = (await api('POST', '/api/items', { name: 'Gaffa', kind: 'verbrauch', quantity: 4, unit: 'Rollen', minStock: 1 })).body;
  const booked = await api('POST', `/api/items/${gaffa.id}/stock`, { change: -1, note: 'Probe' });
  assert.equal(booked.status, 200);
  assert.equal(booked.body.quantity, 3);
  assert.equal((await api('POST', `/api/items/${gaffa.id}/stock`, { change: -9 })).status, 400);
  assert.equal((await api('POST', `/api/items/${gaffa.id}/stock`, { change: 1 }, null)).status, 401);

  const kiste = (await api('POST', '/api/items', { name: 'Funk-Case', kind: 'set' })).body;
  const sender = (await api('POST', '/api/items', { name: 'Handsender', quantity: 2 })).body;
  const moved = await api('POST', `/api/items/${kiste.id}/contents`, { itemIds: [sender.id] });
  assert.equal(moved.body.moved, 1);
  assert.equal((await api('GET', `/api/items/${sender.id}`)).body.setId, kiste.id);

  const ev = (await api('POST', '/api/events', { title: 'Musical', itemIds: [kiste.id, sender.id, gaffa.id] })).body;
  const checked = await api('POST', `/api/events/${ev.id}/sets/${kiste.id}/check`, {});
  assert.equal(checked.status, 200);
  assert.deepEqual(checked.body.items.map((e) => e.status), ['vorhanden', 'vorhanden', 'offen']);
  await api('PATCH', `/api/events/${ev.id}/items/${gaffa.id}`, { returned: 0 });
  await api('POST', `/api/events/${ev.id}/return-check/complete`, {});
  assert.equal((await api('GET', `/api/items/${gaffa.id}`)).body.quantity, 2, 'Verbrauch abgebucht');

  const art = await api('POST', '/api/articles', { title: 'Funk aufbauen', topic: 'Ton', body: '- Antennen', itemIds: [kiste.id] });
  assert.equal(art.status, 201);
  assert.equal((await api('GET', '/api/articles')).body.length, 2, 'mit der Anleitung zur App');
  assert.equal((await api('GET', '/api/articles', undefined, null)).status, 401, 'Lesen nur mit Anmeldung');
  assert.equal((await api('PUT', `/api/articles/${art.body.id}`, { title: 'Funk', version: 1 })).body.version, 2);
  assert.equal((await api('PUT', `/api/articles/${art.body.id}`, { title: 'X', version: 1 })).status, 409);
  assert.equal((await api('POST', '/api/articles', { title: 'X' }, null)).status, 401);

  const me = (await api('GET', '/api/auth/status')).body.user;
  const labelled = await api('PUT', `/api/users/${me.id}`, { teams: ['Ton', 'Licht'], version: me.version });
  assert.deepEqual(labelled.body.teams, ['Ton', 'Licht']);

  const backup = (await api('GET', '/api/export')).body;
  assert.equal(backup.articles.length, 2, 'Wissen ist in der Sicherung');
  assert.equal(backup.schemaVersion, 7);
});

test('API: Datei-Anhänge im Wissen hochladen, ansehen, löschen', async () => {
  const art = (await api('POST', '/api/articles', { title: 'Beamer' })).body;
  const pdf = Buffer.from('%PDF-1.4\n% Handbuch\n');
  const upload = (bytes, name, auth = token) => fetch(`${base}/api/articles/${art.id}/attachments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(name), ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
    body: bytes,
  });

  assert.equal((await upload(pdf, 'a.pdf', null)).status, 401, 'Nur angemeldet');
  assert.equal((await upload(Buffer.alloc(0), 'leer.pdf')).status, 400);
  assert.equal((await upload(Buffer.alloc(25 * 1024 * 1024 + 1), 'gross.pdf')).status, 413);

  const up = await upload(pdf, 'Beamer Handbuch (Epson).pdf');
  assert.equal(up.status, 201);
  const [att] = (await up.json()).attachments;
  assert.equal(att.name, 'Beamer Handbuch (Epson).pdf');
  assert.equal(att.size, pdf.length);

  // Ansehen geht ohne Anmeldung, wie alles andere zum Lesen.
  const res = await withCookie(`${base}/api/attachments/${att.id}/${encodeURIComponent(att.name)}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/pdf');
  assert.match(res.headers.get('content-disposition'), /^inline; filename\*=UTF-8''Beamer%20Handbuch%20\(Epson\)\.pdf$/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), pdf);
  assert.match((await withCookie(`${base}/api/attachments/${att.id}?download`)).headers.get('content-disposition'), /^attachment;/);

  // HTML wird nie als Seite ausgeliefert, sondern nur zum Herunterladen.
  const html = await (await upload(Buffer.from('<script>alert(1)</script>'), 'boese.html')).json();
  const h = await withCookie(`${base}/api/attachments/${html.attachments[1].id}`);
  assert.equal(h.headers.get('content-type'), 'application/octet-stream');
  assert.match(h.headers.get('content-disposition'), /^attachment;/);
  assert.match(h.headers.get('content-security-policy'), /sandbox/);

  assert.equal((await withCookie(`${base}/api/attachments/..%2F..%2Finventar.json`)).status, 404, 'Kein Zugriff auf andere Dateien');
  assert.equal((await withCookie(`${base}/api/attachments/${globalThis.crypto.randomUUID()}`)).status, 404);

  const backup = await api('GET', '/api/export');
  assert.ok(!JSON.stringify(backup.body).includes('Handbuch\\n'), 'Keine Dateiinhalte in der Sicherung');
  assert.ok(backup.body.articles.find((a) => a.id === art.id).attachments.length, 'aber die Liste der Dateien');

  const del = await api('DELETE', `/api/articles/${art.id}/attachments/${att.id}`);
  assert.equal(del.body.attachments.length, 1);
  assert.equal((await withCookie(`${base}/api/attachments/${att.id}`)).status, 404);
  const files = await readdir(path.join(dir, 'anhaenge'));
  assert.equal(files.length, 1);

  const current = (await api('GET', `/api/articles/${art.id}`)).body;
  await api('DELETE', `/api/articles/${art.id}?version=${current.version}`);
  assert.equal((await readdir(path.join(dir, 'anhaenge'))).length, 1, 'Im Papierkorb bleibt die Datei');
  await api('DELETE', '/api/trash');
  assert.deepEqual(await readdir(path.join(dir, 'anhaenge')), [], 'Papierkorb geleert: die Dateien verschwinden');
});

test('API: Live-Script und Echtzeit-Kanal', async () => {
  // Ein „Gerät“ hört mit
  const ctrl = new AbortController();
  const res = await withCookie(`${base}/api/stream`, { signal: ctrl.signal });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/event-stream/);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const nextMessage = async () => {
    for (;;) {
      const m = /data: (.*)\n\n/.exec(buf);
      if (m) { buf = buf.slice(m.index + m[0].length); return JSON.parse(m[1]); }
      const { value, done } = await reader.read();
      if (done) throw new Error('Stream zu');
      buf += dec.decode(value);
    }
  };
  const hello = await nextMessage();
  assert.equal(hello.type, 'hello');
  assert.ok(hello.now && typeof hello.revision === 'number');

  const ev = (await api('POST', '/api/events', { title: 'Konzert' })).body;
  assert.equal((await nextMessage()).type, 'change');
  const cue = await api('POST', `/api/events/${ev.id}/cues`, { title: 'Intro', type: 'musik', blocks: [{ team: 'Licht', text: 'Blackout' }] });
  assert.equal(cue.status, 201);
  assert.equal((await nextMessage()).type, 'change');
  const [c1] = cue.body.cues;
  await api('POST', `/api/events/${ev.id}/cues`, { title: 'Song 1' });
  await nextMessage();

  assert.equal((await api('POST', `/api/events/${ev.id}/live`, { action: 'next' }, null)).status, 401, 'Regie nur angemeldet');
  const go = await api('POST', `/api/events/${ev.id}/live`, { action: 'next', from: '' });
  assert.equal(go.status, 200);
  assert.equal(go.body.live.cueId, c1.id);
  const msg = await nextMessage();
  assert.equal(msg.type, 'live');
  assert.equal(msg.eventId, ev.id);
  assert.equal(msg.live.cueId, c1.id);
  assert.equal(String(msg.revision), go.revision);

  const stale = await api('POST', `/api/events/${ev.id}/live`, { action: 'next', from: '' });
  assert.equal(stale.status, 409, 'Doppelklick schaltet nicht doppelt');
  assert.equal(stale.body.current.live.cueId, c1.id);

  const put = await api('PUT', `/api/events/${ev.id}/cues/${c1.id}`, { title: 'Intro neu', version: 1 });
  assert.equal(put.body.cues[0].title, 'Intro neu');
  await nextMessage();
  assert.equal((await api('POST', `/api/events/${ev.id}/cues/${c1.id}/move`, { toIndex: 1 })).body.cues[1].id, c1.id);
  await nextMessage();
  assert.equal((await api('DELETE', `/api/events/${ev.id}/cues/${c1.id}`)).body.cues.length, 1);

  ctrl.abort();
  await reader.cancel().catch(() => {});
});

test('API: Ablauf exportieren und importieren', async () => {
  const ev = (await api('POST', '/api/events', { title: 'Theater' })).body;
  const text = '# 1. Akt\n## Szene 1\nArt: Szene\n@Licht (LX 1): an\nTextbuch:\nROMEO: Hallo\n';
  const imp = await api('POST', `/api/events/${ev.id}/script/import`, { ablauf: text, mode: 'append', fileName: 'stueck.txt' });
  assert.equal(imp.status, 200);
  assert.equal(imp.body.imported, 2);
  const exp = await api('GET', `/api/events/${ev.id}/script/export`);
  assert.equal(exp.body.format, 'technik-ag-ablauf');
  assert.deepEqual(exp.body.cues.map((c) => c.type), ['abschnitt', 'szene']);
  assert.equal(exp.body.cues[1].lines[0].speaker, 'ROMEO');
  const bad = await api('POST', `/api/events/${ev.id}/script/import`, { ablauf: { cues: [{ title: 'x', time: 5, blocks: [{ text: 'y' }] }] } });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /Baustein 1/);
  assert.equal((await api('GET', `/api/events/${ev.id}/script/export`, undefined, null)).status, 401, 'Ohne Anmeldung nichts lesen');
  const schema = await fetch(`${base}/ablauf-schema.json`);
  assert.equal((await schema.json()).title, 'Technik AG Ablauf');
});

test('API: Kanalbelegung', async () => {
  const ev = (await api('POST', '/api/events', { title: 'Konzert' })).body;
  assert.equal((await api('GET', '/api/patch-defaults')).body[0].inputs, 20);
  assert.equal((await api('POST', `/api/events/${ev.id}/patch`, {}, null)).status, 401);
  const created = await api('POST', `/api/events/${ev.id}/patch`, {});
  assert.equal(created.status, 201);
  const [mixer, box] = created.body.patch.devices;
  const ch = await api('PATCH', `/api/events/${ev.id}/patch/devices/${mixer.id}/in/5`, { label: 'Snare', phantom: true });
  assert.equal(ch.body.patch.devices[0].channels[0].label, 'Snare');
  assert.equal((await api('PATCH', `/api/events/${ev.id}/patch/devices/${mixer.id}/seitlich/5`, { label: 'x' })).status, 400);
  const upd = await api('PUT', `/api/events/${ev.id}/patch/devices/${box.id}`, { inputs: 16, outputs: 8, version: box.version });
  assert.equal(upd.body.patch.devices[1].inputs, 16);
  assert.equal((await api('PUT', `/api/events/${ev.id}/patch/devices/${box.id}`, { name: 'Alt', version: box.version })).status, 409);
  const added = await api('POST', `/api/events/${ev.id}/patch/devices`, { name: 'Funk-Rack', inputs: 4, outputs: 0 });
  assert.equal(added.status, 201);
  const removed = await api('DELETE', `/api/events/${ev.id}/patch/devices/${added.body.patch.devices[2].id}`);
  assert.equal(removed.body.patch.devices.length, 2);
  const defaults = await api('PUT', '/api/patch-defaults', { devices: [{ name: 'Mischpult', inputs: 20, outputs: 20 }, { name: 'Stagebox', inputs: 16, outputs: 8 }] });
  assert.equal(defaults.body[1].outputs, 8);
});

test('API: Mikrofon-Belegung', async () => {
  const ev = (await api('POST', '/api/events', { title: 'Theater', micsEnabled: true })).body;
  assert.equal(ev.mics.enabled, true);
  assert.equal((await api('POST', `/api/events/${ev.id}/mics/rows`, { rows: [{ mic: 'Headset 1' }] }, null)).status, 401);
  const added = await api('POST', `/api/events/${ev.id}/mics/rows`, { rows: [{ mic: 'Headset 1' }, { mic: 'Headset 2' }] });
  assert.equal(added.status, 201);
  const [a, b] = added.body.mics.rows;
  const upd = await api('PATCH', `/api/events/${ev.id}/mics/rows/${a.id}`, { person: 'Anna', role: 'Julia' });
  assert.equal(upd.body.mics.rows[0].person, 'Anna');
  const moved = await api('PUT', `/api/events/${ev.id}/mics/rows/${b.id}/position`, { index: 0 });
  assert.equal(moved.body.mics.rows[0].id, b.id);
  const removed = await api('DELETE', `/api/events/${ev.id}/mics/rows/${b.id}`);
  assert.equal(removed.body.mics.rows.length, 1);
  const other = (await api('POST', '/api/events', { title: 'Wiederholung' })).body;
  const copied = await api('POST', `/api/events/${other.id}/mics/copy`, { fromEventId: ev.id, withPeople: true });
  assert.equal(copied.status, 201);
  assert.equal(copied.body.mics.rows[0].role, 'Julia');
  const off = await api('PUT', `/api/events/${other.id}`, { micsEnabled: false, version: copied.body.version });
  assert.equal(off.body.mics.enabled, false);
  assert.equal(off.body.mics.rows.length, 1);
});

test('Liefert die Web-App aus', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /<title>Technik AG<\/title>/);
  const shared = await fetch(`${base}/shared/inventory.js`);
  assert.equal(shared.status, 200);
});

test('API: Orte und Bühnenpläne', async () => {
  const venue = (await api('POST', '/api/venues', { name: 'Aula', width: 18, depth: 14, preset: 'buehne' })).body;
  assert.equal(venue.elements.length, 3);
  assert.equal((await api('POST', `/api/venues/${venue.id}/elements`, { typeId: 'outlet', x: 1, y: 1 })).status, 201);
  const ev = (await api('POST', '/api/events', { title: 'Bühnentest' })).body;
  let event = (await api('POST', `/api/events/${ev.id}/stage`, { venueId: venue.id })).body;
  const plan = event.stage.plans[0];
  const P = `/api/events/${ev.id}/stage/${plan.id}/elements`;
  event = (await api('POST', P, { elements: [{ kind: 'Tänzer:in', shape: 'person', x: 1, y: 1 }, { kind: 'Tänzer:in', shape: 'person', x: 2, y: 1 }] })).body;
  const [a, b] = event.stage.plans[0].elements;
  event = (await api('PATCH', `${P}/${a.id}`, { label: 'Anna', rot: 90 })).body;
  assert.equal(event.stage.plans[0].elements[0].label, 'Anna');
  event = (await api('PATCH', P, { changes: [{ id: a.id, x: 3 }, { id: b.id, x: 4 }] })).body;
  assert.deepEqual(event.stage.plans[0].elements.map((e) => e.x), [3, 4]);
  event = (await api('POST', `${P}/${a.id}/arrange`, { to: 'front' })).body;
  assert.equal(event.stage.plans[0].elements[1].id, a.id);
  event = (await api('POST', `${P}/delete`, { ids: [b.id] })).body;
  assert.equal(event.stage.plans[0].elements.length, 1);
  assert.equal((await api('PATCH', `${P}/${a.id}`, { color: 'rot' })).status, 400);
  assert.equal((await api('PUT', `/api/events/${ev.id}/stage/${plan.id}`, { name: 'Tanz', version: plan.version })).body.stage.plans[0].name, 'Tanz');
  const types = (await api('PUT', '/api/stage-types', { types: [{ name: 'Nebel', shape: 'rect', w: 0.6, h: 0.4, color: '#999999' }] })).body;
  assert.equal(types.length, 1);
  assert.equal((await api('PUT', '/api/stage-types', { types: null })).body.length > 10, true);
  assert.equal((await api('DELETE', `/api/venues/${venue.id}`)).status, 200);
  assert.equal((await api('GET', `/api/events/${ev.id}`)).body.stage.plans[0].base.length, 4);
});

test('API: Dateien an einer Veranstaltung', async () => {
  const ev = (await api('POST', '/api/events', { title: 'Mit Dateien' })).body;
  const upload = (bytes, name, auth = token) => fetch(`${base}/api/events/${ev.id}/attachments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(name), ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
    body: bytes,
  });
  assert.equal((await upload(Buffer.from('x'), 'a.mp3', null)).status, 401);
  const wav = Buffer.alloc(30 * 1024 * 1024, 7); // größer als im Wissen erlaubt
  const up = await upload(wav, 'Playback Szene 3.wav');
  assert.equal(up.status, 201);
  const [att] = (await up.json()).attachments;
  // Safari spielt Ton und Video nur ab, wenn der Server auch Teile davon ausliefert.
  const part = await fetch(`${base}/api/attachments/${att.id}/x.wav`, { headers: { Authorization: `Bearer ${token}`, Range: 'bytes=0-99' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-type'), 'audio/wav');
  assert.equal((await part.arrayBuffer()).byteLength, 100);
  const stored = async () => (await readdir(path.join(dir, 'anhaenge'))).includes(`${att.id}.bin`);
  assert.ok(await stored());
  const del = await api('DELETE', `/api/events/${ev.id}/attachments/${att.id}`);
  assert.deepEqual(del.body.attachments, []);
  assert.equal(await stored(), false);

  const cue = async (title, type = 'programm') => (await api('POST', `/api/events/${ev.id}/cues`, { title, type })).body.cues.at(-1).id;
  const [a, , c] = [await cue('A'), await cue('B'), await cue('C')];
  const moved = await api('POST', `/api/events/${ev.id}/cues/${c}/move`, { beforeId: a });
  assert.deepEqual(moved.body.cues.map((x) => x.title), ['C', 'A', 'B']);
  assert.deepEqual((await api('POST', `/api/events/${ev.id}/cues/${c}/move`, { beforeId: null })).body.cues.map((x) => x.title), ['A', 'B', 'C']);
});
