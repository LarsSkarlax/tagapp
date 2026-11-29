import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { encryptPayload, vapidAuthorization, generateVapidKeys, b64u } from '../src/push/web-push.js';
import { PushService, isPushEndpoint } from '../src/push/PushService.js';
import { createApp } from '../src/app.js';
import { JsonFileStore } from '../src/storage/JsonFileStore.js';

test('Verschlüsselung entspricht dem Beispiel aus RFC 8291', () => {
  const out = encryptPayload('When I grow up, I want to be a watermelon', {
    keys: { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
  }, { salt: b64u.decode('DGv6ra1nlYgDCS1FRnbzlw'), serverKeys: { privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' } });
  assert.equal(b64u.encode(out), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  assert.throws(() => encryptPayload('x', { keys: { p256dh: 'kaputt', auth: '' } }), /Ungültiges Push-Abo/);
});

test('VAPID: Signatur passt zum öffentlichen Schlüssel', () => {
  const keys = generateVapidKeys();
  const header = vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', keys, 'mailto:test@example.com', { now: 1_700_000_000_000 });
  const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(header);
  assert.equal(k, keys.publicKey);
  const [h, c, sig] = jwt.split('.');
  const claims = JSON.parse(b64u.decode(c));
  assert.deepEqual(claims, { aud: 'https://fcm.googleapis.com', exp: 1_700_000_000 + 12 * 3600, sub: 'mailto:test@example.com' });
  const raw = b64u.decode(keys.publicKey);
  const pub = crypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: b64u.encode(raw.subarray(1, 33)), y: b64u.encode(raw.subarray(33)) } });
  assert.ok(crypto.verify('sha256', Buffer.from(`${h}.${c}`), { key: pub, dsaEncoding: 'ieee-p1363' }, b64u.decode(sig)));
});

test('Nur echte Push-Dienste als Ziel', () => {
  assert.ok(isPushEndpoint('https://fcm.googleapis.com/fcm/send/abc'));
  assert.ok(isPushEndpoint('https://web.push.apple.com/QGx'));
  assert.ok(isPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x'));
  assert.ok(isPushEndpoint('https://wns2-par02p.notify.windows.com/w/?token=x'));
  assert.ok(!isPushEndpoint('http://fcm.googleapis.com/x'), 'nur https');
  assert.ok(!isPushEndpoint('https://192.168.0.1/x'));
  assert.ok(!isPushEndpoint('https://evil-push.apple.com.example.org/x'));
  assert.ok(!isPushEndpoint('https://fcm.googleapis.com:8443/x'));
});

// ---------- Server ----------

let server, app, base, dir;
const sent = [];
const fakeSubscription = (name) => {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  return { endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys: { p256dh: b64u.encode(ecdh.getPublicKey()), auth: b64u.encode(crypto.randomBytes(16)) } };
};

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'push-'));
  const push = new PushService(path.join(dir, 'push.json'), {
    publicKey: '', privateKey: '', // nicht aus der Umgebung
    send: async (sub, payload) => {
      sent.push({ endpoint: sub.endpoint, payload });
      return sub.endpoint.endsWith('/weg') ? { ok: false, status: 410, gone: true } : { ok: true, status: 201, gone: false };
    },
  });
  app = createApp(new JsonFileStore(path.join(dir, 'inventar.json')), { imageDir: path.join(dir, 'bilder'), attachmentDir: path.join(dir, 'anhaenge'), push });
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { app.locals.liveHub.close(); server.close(); await rm(dir, { recursive: true, force: true }); });

const api = async (method, url, body, token) => {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};

test('API: Abo, Veranstaltung mit Rollen, Benachrichtigung, Eintragen', async () => {
  const admin = (await api('POST', '/api/auth/setup', { displayName: 'Lars', username: 'lars', password: 'geheim123' })).body.token;
  await api('POST', '/api/users', { displayName: 'Mia', username: 'mia', password: 'geheim123', teams: ['Licht'] }, admin);
  await api('POST', '/api/users', { displayName: 'Ben', username: 'ben', password: 'geheim123' }, admin);
  const mia = (await api('POST', '/api/auth/login', { username: 'mia', password: 'geheim123' })).body.token;
  const ben = (await api('POST', '/api/auth/login', { username: 'ben', password: 'geheim123' })).body.token;

  const key = await api('GET', '/api/push/key', undefined, mia);
  assert.equal(b64u.decode(key.body.publicKey).length, 65);
  const file = path.join(dir, 'push.json');
  assert.equal((await stat(file)).mode & 0o777, 0o600, 'Schlüsseldatei nur für den Server lesbar');

  const subMia = fakeSubscription('mia');
  const subAdmin = fakeSubscription('admin');
  assert.equal((await api('POST', '/api/push/subscribe', { subscription: subMia })).status, 401, 'nur angemeldet');
  assert.equal((await api('POST', '/api/push/subscribe', { subscription: { ...subMia, endpoint: 'https://intranet.schule/x' } }, mia)).status, 400);
  assert.equal((await api('POST', '/api/push/subscribe', { subscription: subMia }, mia)).status, 201);
  assert.equal((await api('POST', '/api/push/subscribe', { subscription: subAdmin }, admin)).status, 201);
  assert.equal((await api('POST', '/api/push/subscribe', { subscription: fakeSubscription('weg') }, ben)).status, 201);
  assert.equal((await api('POST', '/api/push/status', { endpoint: subMia.endpoint }, mia)).body.subscribed, true);
  assert.equal((await api('POST', '/api/push/status', { endpoint: subMia.endpoint }, ben)).body.subscribed, false, 'gehört Mia, nicht Ben');

  const created = await api('POST', '/api/events', { title: 'Sommerkonzert', date: '2026-12-06', time: '18:30', location: 'Aula', shifts: [{ role: 'Licht', needed: 1 }, { role: 'Ton', needed: 1 }, { role: 'Auf-/Abbau', needed: 3 }] }, admin);
  assert.equal(created.status, 201);
  const event = created.body;

  sent.length = 0;
  const notified = await api('POST', `/api/events/${event.id}/notify`, {}, admin);
  assert.equal(notified.status, 200);
  assert.deepEqual(sent.map((x) => x.endpoint).sort(), [subMia.endpoint, 'https://fcm.googleapis.com/fcm/send/weg'].sort(), 'alle außer der Person, die schickt');
  assert.equal(sent[0].payload.title, 'Neue Veranstaltung: Sommerkonzert');
  assert.match(sent[0].payload.body, /Gesucht: 1× Licht, 1× Ton, 3× Auf-\/Abbau/);
  assert.equal(sent[0].payload.url, `#/veranstaltungen/${event.id}/team`);
  assert.deepEqual({ ...notified.body }, { devices: 2, people: 1, sent: 1, failed: 1, members: 2, withoutPush: 1 }, 'Bens abgelaufenes Abo ist weg');
  assert.equal((await api('POST', `/api/events/${event.id}/notify`, {}, admin)).status, 429, 'nicht zweimal direkt hintereinander');
  assert.equal((await api('POST', `/api/events/${event.id}/notify`, {})).status, 401);

  // Eintragen über die API
  const licht = event.shifts[0].id;
  const joined = await api('POST', `/api/events/${event.id}/shifts/${licht}/join`, {}, mia);
  assert.equal(joined.status, 200);
  assert.equal(joined.body.shifts[0].people[0].name, 'Mia');
  assert.equal((await api('POST', `/api/events/${event.id}/shifts/${licht}/join`, {}, ben)).status, 400, 'voll');
  assert.equal((await api('POST', `/api/events/${event.id}/shifts/${licht}/leave`, {}, mia)).body.shifts[0].people.length, 0);

  // Test-Nachricht nur an die eigenen Geräte; Abmelden des Geräts
  sent.length = 0;
  assert.equal((await api('POST', '/api/push/test', {}, mia)).body.sent, 1);
  assert.deepEqual(sent.map((x) => x.endpoint), [subMia.endpoint]);
  assert.equal((await api('POST', '/api/push/unsubscribe', { endpoint: subMia.endpoint })).body.removed, 1);
  const saved = JSON.parse(await readFile(file, 'utf8'));
  assert.deepEqual(saved.subscriptions.map((x) => x.endpoint), [subAdmin.endpoint]);

  // Abos und Schlüssel sind nicht in der Sicherung.
  const backup = (await api('GET', '/api/export', undefined, admin)).body;
  assert.ok(!JSON.stringify(backup).includes('fcm.googleapis.com'));
});
