// Anmeldung und Rechte auf dem Server (Betrieb im Internet).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { JsonFileStore } from '../src/storage/JsonFileStore.js';
import { LoginGuard } from '../src/login-guard.js';

let dir;
const servers = [];
before(async () => { dir = await mkdtemp(path.join(tmpdir(), 'login-')); });
after(async () => {
  for (const { app, server } of servers) { app.locals.liveHub.close(); server.close(); }
  await rm(dir, { recursive: true, force: true });
});

async function start(name, options = {}) {
  const d = path.join(dir, name);
  const app = createApp(new JsonFileStore(path.join(d, 'inventar.json')), {
    imageDir: path.join(d, 'bilder'), attachmentDir: path.join(d, 'anhaenge'), pushFile: path.join(d, 'push.json'), ...options,
  });
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  servers.push({ app, server });
  const base = `http://127.0.0.1:${server.address().port}`;
  return async (method, url, body, { token, cookie } = {}) => {
    const res = await fetch(base + url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: body && JSON.stringify(body),
    });
    return { status: res.status, headers: res.headers, body: await res.json().catch(() => null) };
  };
}

test('Ohne Anmeldung sieht man nichts außer der Anmeldung', async () => {
  const api = await start('zu', { setupCode: 'ABC123' });
  const status = await api('GET', '/api/auth/status');
  assert.deepEqual(status.body, { hasUsers: false, user: null, loginRequired: true, setupCode: true });
  for (const url of ['/api/items', '/api/events', '/api/articles', '/api/revision', '/api/stream', '/api/export/inventar.xlsx', '/api/push/key']) {
    assert.equal((await api('GET', url)).status, 401, url);
  }
  assert.equal((await api('GET', '/api/health')).status, 200);
  assert.equal(status.headers.get('x-frame-options'), 'SAMEORIGIN');

  // Erster Admin nur mit dem Einrichtungs-Code aus dem Server-Protokoll
  const admin = { displayName: 'Lars', username: 'lars', password: 'geheim123' };
  assert.equal((await api('POST', '/api/auth/setup', admin)).status, 403);
  assert.equal((await api('POST', '/api/auth/setup', { ...admin, setupCode: 'falsch' })).status, 403);
  const setup = await api('POST', '/api/auth/setup', { ...admin, setupCode: ' abc123 ' });
  assert.equal(setup.status, 200);
  assert.equal((await api('GET', '/api/auth/status')).body.setupCode, false);

  // Das Cookie gilt für GET (Fotos, Anhänge, Echtzeit) …
  const cookie = setup.headers.get('set-cookie');
  assert.match(cookie, /tag_sitzung=[0-9a-f]{64}; .*HttpOnly/i);
  assert.match(cookie, /SameSite=Lax/i);
  const jar = cookie.split(';')[0];
  assert.equal((await api('GET', '/api/items', undefined, { cookie: jar })).status, 200);
  // … aber nie zum Ändern (Schutz vor fremden Seiten).
  assert.equal((await api('POST', '/api/items', { name: 'X' }, { cookie: jar })).status, 401);
  assert.equal((await api('POST', '/api/items', { name: 'X' }, { token: setup.body.token })).status, 201);

  // Abmelden löscht Sitzung und Cookie
  const out = await api('POST', '/api/auth/logout', {}, { token: setup.body.token });
  assert.match(out.headers.get('set-cookie'), /tag_sitzung=;/);
  assert.equal((await api('GET', '/api/items', undefined, { cookie: jar })).status, 401);
});

test('Ältere Anmeldungen (nur Token) bekommen das Cookie nachgereicht', async () => {
  const api = await start('alt', { setupCode: null });
  const { token } = (await api('POST', '/api/auth/setup', { displayName: 'Lars', username: 'lars', password: 'geheim123' })).body;
  const res = await api('GET', '/api/auth/status', undefined, { token });
  assert.match(res.headers.get('set-cookie') ?? '', /tag_sitzung=/);
  const again = await api('GET', '/api/auth/status', undefined, { token, cookie: `tag_sitzung=${token}` });
  assert.equal(again.headers.get('set-cookie'), null, 'nur, wenn es fehlt');
});

test('Passwort-Raten wird gebremst', async () => {
  let t = 0;
  const api = await start('bremse', { loginGuard: new LoginGuard({ perName: 3, perIp: 6, now: () => t }) });
  await api('POST', '/api/auth/setup', { displayName: 'Lars', username: 'lars', password: 'geheim123' });
  for (let i = 0; i < 3; i++) assert.equal((await api('POST', '/api/auth/login', { username: 'lars', password: 'falsch' })).status, 401);
  const blocked = await api('POST', '/api/auth/login', { username: 'lars', password: 'geheim123' });
  assert.equal(blocked.status, 429, 'auch das richtige Passwort wartet');
  assert.match(blocked.body.error, /15 Minuten/);
  t += 15 * 60000;
  assert.equal((await api('POST', '/api/auth/login', { username: 'Lars', password: 'geheim123' })).status, 200);
  // Viele verschiedene Namen vom selben Gerät
  for (const n of ['a1', 'a2', 'a3', 'a4', 'a5', 'a6']) await api('POST', '/api/auth/login', { username: n, password: 'x' });
  assert.equal((await api('POST', '/api/auth/login', { username: 'lars', password: 'geheim123' })).status, 429);
});

test('Gäste lesen nur, Benachrichtigungen nur für Mitglieder, Regie nur mit Recht', async () => {
  const api = await start('rollen');
  const admin = (await api('POST', '/api/auth/setup', { displayName: 'Lars', username: 'lars', password: 'geheim123' })).body.token;
  const as = (token) => ({ token });
  await api('POST', '/api/users', { displayName: 'Frau K.', username: 'frau.k', password: 'geheim123', role: 'gast' }, as(admin));
  const max = (await api('POST', '/api/users', { displayName: 'Max', username: 'max', password: 'geheim123' }, as(admin))).body;
  const gast = (await api('POST', '/api/auth/login', { username: 'frau.k', password: 'geheim123' })).body.token;
  const maxToken = (await api('POST', '/api/auth/login', { username: 'max', password: 'geheim123' })).body.token;

  const event = (await api('POST', '/api/events', { title: 'Abiball', date: '2027-06-20' }, as(admin))).body;
  await api('POST', `/api/events/${event.id}/cues`, { title: 'Einlass' }, as(admin));
  assert.equal((await api('GET', `/api/events/${event.id}`, undefined, as(gast))).status, 200, 'Gast liest');
  assert.equal((await api('POST', '/api/items', { name: 'X' }, as(gast))).status, 403, 'Gast ändert nichts');
  assert.equal((await api('POST', `/api/events/${event.id}/notify`, {}, as(gast))).status, 403);
  assert.equal((await api('POST', '/api/push/subscribe', { subscription: {} }, as(gast))).status, 403);

  assert.equal((await api('POST', `/api/events/${event.id}/live`, { action: 'next', from: '' }, as(maxToken))).status, 403, 'Regie braucht das Recht');
  await api('PUT', `/api/users/${max.id}`, { regie: true, version: max.version }, as(admin));
  assert.equal((await api('POST', `/api/events/${event.id}/live`, { action: 'next', from: '' }, as(maxToken))).status, 200);
});

test('PUBLIC_READ: Lesen ohne Anmeldung wie früher im Schul-WLAN', async () => {
  const api = await start('offen', { publicRead: true });
  assert.equal((await api('GET', '/api/auth/status')).body.loginRequired, false);
  assert.equal((await api('GET', '/api/articles')).status, 200);
  assert.equal((await api('POST', '/api/items', { name: 'X' })).status, 401);
});

test('Systemstatus des Servers nur für Angemeldete, auch bei PUBLIC_READ', async () => {
  const api = await start('system', { publicRead: true, setupCode: null });
  assert.equal((await api('GET', '/api/system')).status, 401);
  const { body } = await api('POST', '/api/auth/setup', { displayName: 'Lars', username: 'lars', password: 'geheim123' });
  await api('POST', '/api/locations', { name: 'Technikraum' }, { token: body.token });
  const sys = await api('GET', '/api/system', undefined, { token: body.token });
  assert.equal(sys.status, 200);
  assert.ok(sys.body.uptimeSec >= 0);
  assert.match(sys.body.node, /^v\d+/);
  assert.equal(typeof sys.body.liveClients, 'number');
  assert.ok(sys.body.dataBytes > 0);
  assert.equal(sys.body.pushDevices, 0);
});
