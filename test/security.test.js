import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { JsonFileStore } from '../src/storage/JsonFileStore.js';
import { InventoryService, ValidationError } from '../public/shared/inventory.js';
import { hashPassword, needsRehash } from '../public/shared/auth.js';
import { MemoryStore } from './memory-store.js';

let server, app, base, dir;
before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'inventar-sicher-'));
  app = createApp(new JsonFileStore(path.join(dir, 'inventar.json')), {
    imageDir: path.join(dir, 'bilder'), attachmentDir: path.join(dir, 'anhaenge'), pushFile: path.join(dir, 'push.json'),
  });
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { app.locals.liveHub.close(); server.close(); await rm(dir, { recursive: true, force: true }); });

const api = async (method, url, body, auth) => {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, headers: res.headers, body: await res.json().catch(() => null) };
};

test('Schutz-Header: Skripte nur aus der App, kein Einbetten von fremden Seiten', async () => {
  for (const url of ['/', '/index.html', '/api/health']) {
    const res = await fetch(base + url);
    const csp = res.headers.get('content-security-policy');
    assert.match(csp, /script-src 'self'(;|$)/, `${url}: keine Inline-Skripte`);
    assert.match(csp, /object-src 'none'/);
    assert.match(csp, /frame-ancestors 'self'/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(res.headers.get('cross-origin-opener-policy'), null, 'nur über https');
    assert.equal(res.headers.get('x-powered-by'), null);
  }
});

test('index.html kommt ohne Inline-Skripte aus (sonst blockiert die CSP)', async () => {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  for (const [, attrs, body] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
    assert.match(attrs, /\bsrc=/, 'Jedes <script> lädt eine Datei');
    assert.equal(body.trim(), '');
  }
  assert.doesNotMatch(html, /\son[a-z]+="/i, 'Keine onclick="…"-Attribute');
});

test('Eigenes Passwort ändern meldet alle anderen Geräte ab', async () => {
  const setup = await api('POST', '/api/auth/setup', { displayName: 'Lars', username: 'lars', password: 'geheim123' });
  const ipad = setup.body.token;
  const handy = (await api('POST', '/api/auth/login', { username: 'lars', password: 'geheim123' })).body.token;
  const me = (await api('GET', '/api/auth/status', undefined, ipad)).body.user;
  const res = await api('PUT', `/api/users/${me.id}`, { password: 'ganzneu1234', currentPassword: 'geheim123', version: me.version }, ipad);
  assert.equal(res.status, 200);
  assert.equal((await api('GET', '/api/auth/status', undefined, ipad)).body.user?.displayName, 'Lars', 'Dieses Gerät bleibt angemeldet');
  assert.equal((await api('GET', '/api/auth/status', undefined, handy)).body.user, null, 'Das andere Gerät ist abgemeldet');
  assert.equal((await api('POST', '/api/auth/login', { username: 'lars', password: 'geheim123' })).status, 401);
  assert.equal((await api('POST', '/api/auth/login', { username: 'lars', password: 'ganzneu1234' })).status, 200);
});

test('Neue Passwörter brauchen mindestens 8 Zeichen', async () => {
  const s = new InventoryService(new MemoryStore(), { actor: () => ({ id: 'a', displayName: 'A', role: 'admin', active: true }) });
  await assert.rejects(s.createUser({ username: 'kurz', displayName: 'Kurz', password: '1234567' }), (err) => err instanceof ValidationError && /mindestens 8/.test(err.message));
  assert.equal((await s.createUser({ username: 'lang', displayName: 'Lang', password: '12345678' })).username, 'lang');
});

test('Alte Passwort-Hashes werden beim Anmelden erneuert', async () => {
  const store = new MemoryStore();
  const old = await hashPassword('altespw1');
  // So sahen Hashes vor dieser Version aus: 150.000 Durchläufe
  const { pbkdf2Sync } = await import('node:crypto');
  old.iterations = 150_000;
  old.hash = pbkdf2Sync('altespw1', Buffer.from(old.salt, 'hex'), 150_000, 32, 'sha256').toString('hex');
  assert.equal(needsRehash(old), true);
  store.data.users.push({ id: 'u1', username: 'alt', displayName: 'Alt', role: 'admin', active: true, password: old, version: 1 });
  const s = new InventoryService(store);
  await s.login('alt', 'altespw1');
  assert.equal(store.data.users[0].password.iterations, 600_000);
  assert.equal(needsRehash(store.data.users[0].password), false);
  await s.login('alt', 'altespw1'); // klappt weiterhin
});
