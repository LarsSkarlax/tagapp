import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir, writeFile, mkdir, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  nextBackupAt, backupDue, sanitizeBackupSettings, backupSettings, backupSettingsText, DEFAULT_BACKUP_SETTINGS,
} from '../public/shared/backup.js';
import { BackupService } from '../src/backup/BackupService.js';
import { JsonFileStore } from '../src/storage/JsonFileStore.js';
import { createApp } from '../src/app.js';

const local = (y, m, d, h = 0, min = 0) => new Date(y, m - 1, d, h, min);

test('Zeitplan: täglich, wöchentlich, alle x Stunden', () => {
  const daily = { ...DEFAULT_BACKUP_SETTINGS, frequency: 'daily', time: '18:00' };
  assert.equal(nextBackupAt(daily, null).getTime(), 0, 'Noch nie gesichert: sofort');
  assert.deepEqual(nextBackupAt(daily, local(2026, 12, 20, 9)), local(2026, 12, 20, 18));
  assert.deepEqual(nextBackupAt(daily, local(2026, 12, 20, 18)), local(2026, 12, 21, 18));
  assert.deepEqual(nextBackupAt(daily, local(2026, 12, 20, 19)), local(2026, 12, 21, 18));

  // Rechner war über Nacht aus: beim Start am nächsten Morgen nachholen
  assert.equal(backupDue(daily, local(2026, 12, 20, 18, 5), local(2026, 12, 21, 8)), false);
  assert.equal(backupDue(daily, local(2026, 12, 20, 18, 5), local(2026, 12, 22, 8)), true);

  // 20.12.2026 ist ein Sonntag; wöchentlich freitags (5)
  const weekly = { ...daily, frequency: 'weekly', weekday: 5 };
  assert.deepEqual(nextBackupAt(weekly, local(2026, 12, 20, 9)), local(2026, 12, 25, 18));
  assert.deepEqual(nextBackupAt(weekly, local(2026, 12, 25, 18, 30)), local(2027, 1, 1, 18));
  assert.deepEqual(nextBackupAt(weekly, local(2026, 12, 25, 10)), local(2026, 12, 25, 18));

  assert.deepEqual(nextBackupAt({ ...daily, frequency: '6h' }, local(2026, 12, 20, 9)), local(2026, 12, 20, 15));
  assert.equal(backupDue({ ...daily, enabled: false }, null), false, 'Aus = nie fällig');
});

test('Einstellungen prüfen', () => {
  assert.deepEqual(backupSettings(undefined), DEFAULT_BACKUP_SETTINGS);
  assert.equal(sanitizeBackupSettings({ frequency: 'weekly', time: '07:30', weekday: 1, keep: 10, enabled: true }).keep, 10);
  assert.throws(() => sanitizeBackupSettings({ frequency: 'stündlich' }), /Häufigkeit/);
  assert.throws(() => sanitizeBackupSettings({ time: '25:00' }), /HH:MM/);
  assert.throws(() => sanitizeBackupSettings({ keep: 0 }), /1 bis 365/);
  assert.throws(() => sanitizeBackupSettings({ weekday: 7 }), /Wochentag/);
  assert.equal(backupSettingsText({ ...DEFAULT_BACKUP_SETTINGS, frequency: 'weekly', weekday: 1 }), 'jeden Montag um 18:00 Uhr, die letzten 30 aufheben');
  assert.equal(backupSettingsText({ enabled: false }), 'aus');
});

test('BackupService: Daten und Dateien sichern, aufräumen, nur bei Änderungen', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'sicherung-'));
  try {
    const store = new JsonFileStore(path.join(dir, 'inventar.json'));
    await store.transaction((d) => {
      d.items.push({ id: 'i1', name: 'Mischpult' });
      d.sessions.push({ tokenHash: 'geheim', userId: 'x', expiresAt: Date.now() + 1000 });
      d.backupSettings = { ...DEFAULT_BACKUP_SETTINGS, keep: 2 };
    });
    await mkdir(path.join(dir, 'bilder'));
    await writeFile(path.join(dir, 'bilder', 'foto.jpg'), 'JPEG');
    const svc = new BackupService({ store, imageDir: path.join(dir, 'bilder'), attachmentDir: path.join(dir, 'anhaenge'), dir: path.join(dir, 'sicherungen'), log: {} });

    const first = await svc.create('manual', { by: { id: 'u', name: 'Lars' } });
    assert.equal(first.items, 1);
    assert.equal(first.files, 1);
    assert.equal(first.by.name, 'Lars');
    const folder = path.join(dir, 'sicherungen', first.name);
    const saved = JSON.parse(await readFile(path.join(folder, 'inventar.json'), 'utf8'));
    assert.equal(saved.items[0].name, 'Mischpult');
    assert.equal(saved.sessions, undefined, 'Anmelde-Sitzungen gehören nicht in die Sicherung');
    assert.equal(await readFile(path.join(folder, 'bilder', 'foto.jpg'), 'utf8'), 'JPEG');

    // Automatik: erste Prüfung legt nichts an, weil sich nichts geändert hat
    assert.equal(await svc.tick(), null);
    assert.ok(svc.lastCheckAt);
    svc.lastCheckAt = null;
    await store.transaction((d) => { d.items.push({ id: 'i2', name: 'Beamer' }); });
    const auto = await svc.tick();
    assert.equal(auto.reason, 'auto');
    assert.equal(auto.items, 2);
    assert.equal(await svc.tick(), null, 'Gerade erst gesichert: nicht fällig');

    // Nur die letzten 2 bleiben
    await store.transaction((d) => { d.items.push({ id: 'i3', name: 'Hazer' }); });
    await svc.create('manual');
    const list = await svc.list();
    assert.equal(list.length, 2);
    assert.equal(list[0].items, 3, 'neueste zuerst');
    assert.ok(!list.some((b) => b.name === first.name), 'älteste ist weg');

    // Fehlende Fotos zurückholen
    await rm(path.join(dir, 'bilder', 'foto.jpg'));
    assert.equal(await svc.restoreFiles(list[0].name), 1);
    assert.equal(await readFile(path.join(dir, 'bilder', 'foto.jpg'), 'utf8'), 'JPEG');

    await assert.rejects(svc.readData('../inventar'), { status: 404 });
    await assert.rejects(svc.remove('sicherung-1999-01-01_00-00-00'), { status: 404 });
    await svc.remove(list[1].name);
    assert.equal((await svc.list()).length, 1);
    const status = await svc.status();
    assert.equal(status.settings.keep, 2);
    assert.ok(status.nextAt);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// ---------- über die API ----------

let server, app, base, dir, token, memberToken;
before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'inventar-backup-'));
  app = createApp(new JsonFileStore(path.join(dir, 'inventar.json')), {
    imageDir: path.join(dir, 'bilder'), attachmentDir: path.join(dir, 'anhaenge'), pushFile: path.join(dir, 'push.json'),
  });
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { app.locals.liveHub.close(); server.close(); await rm(dir, { recursive: true, force: true }); });

const api = async (method, url, body, auth = token) => {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
    body: body && JSON.stringify(body),
  });
  const type = res.headers.get('content-type') ?? '';
  return { status: res.status, headers: res.headers, body: type.includes('json') ? await res.json() : await res.text() };
};

test('API: automatische Sicherung einstellen, anlegen, wiederherstellen – nur Admins', async () => {
  token = (await api('POST', '/api/auth/setup', { displayName: 'Lars', username: 'lars', password: 'geheim123' })).body.token;
  await api('POST', '/api/users', { username: 'mia', displayName: 'Mia', password: 'geheim123' });
  memberToken = (await api('POST', '/api/auth/login', { username: 'mia', password: 'geheim123' })).body.token;

  assert.equal((await api('GET', '/api/backups', undefined, memberToken)).status, 403);
  assert.equal((await api('POST', '/api/backups', {}, memberToken)).status, 403);
  assert.equal((await api('PUT', '/api/backups/settings', { enabled: false }, memberToken)).status, 403);
  assert.equal((await api('GET', '/api/backups', undefined, null)).status, 401);

  const st = await api('GET', '/api/backups');
  assert.equal(st.status, 200);
  assert.equal(st.body.settings.enabled, true, 'Standard: an');
  assert.equal(st.body.dir, path.join(dir, 'sicherungen'));

  const set = await api('PUT', '/api/backups/settings', { enabled: true, frequency: 'weekly', weekday: 1, time: '07:00', keep: 14 });
  assert.equal(set.status, 200);
  assert.equal(set.body.settings.frequency, 'weekly');
  assert.equal((await api('PUT', '/api/backups/settings', { frequency: 'nie' })).status, 400);

  const item = await api('POST', '/api/items', { name: 'Mischpult SQ5' });
  const created = await api('POST', '/api/backups', {});
  assert.equal(created.status, 201);
  assert.equal(created.body.reason, 'manual');
  assert.equal(created.body.by.name, 'Lars');

  const dl = await api('GET', `/api/backups/${created.body.name}/download`);
  assert.equal(dl.status, 200);
  assert.match(dl.headers.get('content-disposition'), /attachment/);
  assert.equal(dl.body.items[0].name, 'Mischpult SQ5');
  assert.equal((await api('GET', `/api/backups/${created.body.name}/download`, undefined, memberToken)).status, 403);
  assert.equal((await api('GET', '/api/backups/..%2Finventar/download')).status, 404);

  // Etwas löschen und den alten Stand wiederherstellen
  await api('DELETE', `/api/items/${item.body.id}?version=1`);
  assert.equal((await api('GET', '/api/items')).body.length, 0);
  const restored = await api('POST', `/api/backups/${created.body.name}/restore`, {});
  assert.equal(restored.status, 200);
  assert.equal(restored.body.items, 1);
  assert.equal((await api('GET', '/api/items')).body[0].name, 'Mischpult SQ5');
  const after1 = (await api('GET', '/api/backups')).body.backups;
  assert.equal(after1[0].reason, 'vor-wiederherstellen', 'Vorher wird der jetzige Stand gesichert');
  assert.equal((await api('GET', '/api/auth/status')).body.user.displayName, 'Lars', 'Weiter angemeldet');

  // Sicherung einlesen: vorher automatisch sichern
  const exported = (await api('GET', '/api/export')).body;
  assert.equal((await api('POST', '/api/import', exported)).status, 200);
  assert.equal((await api('GET', '/api/backups')).body.backups[0].reason, 'vor-einlesen');

  const del = await api('DELETE', `/api/backups/${created.body.name}`);
  assert.equal(del.status, 200);
  assert.ok(!(await readdir(path.join(dir, 'sicherungen'))).includes(created.body.name));
});

test('API: Papierkorb – Mitglieder holen zurück, Admins löschen endgültig', async () => {
  const item = (await api('POST', '/api/items', { name: 'Nebelmaschine' }, memberToken)).body;
  const gone = await api('DELETE', `/api/items/${item.id}?version=1`, undefined, memberToken);
  assert.ok(gone.body.trashId);
  const list = await api('GET', '/api/trash', undefined, memberToken);
  assert.equal(list.body[0].name, 'Nebelmaschine');
  assert.equal((await api('DELETE', `/api/trash/${gone.body.trashId}`, undefined, memberToken)).status, 403);
  assert.equal((await api('POST', `/api/trash/${item.id}/restore`, {}, memberToken)).status, 200);
  assert.equal((await api('GET', `/api/items/${item.id}`)).body.name, 'Nebelmaschine');
});

test('Papierkorb: Abgelaufenes räumt der Server samt Dateien weg', async () => {
  const item = (await api('POST', '/api/items', { name: 'Alt' })).body;
  const dataUrl = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64')}`;
  const withImg = (await api('POST', `/api/items/${item.id}/images`, { full: dataUrl, thumb: dataUrl })).body;
  await api('DELETE', `/api/items/${item.id}?version=${withImg.version}`);
  const file = path.join(dir, 'inventar.json');
  // Datei direkt altern lassen (wie nach 31 Tagen)
  const store = new JsonFileStore(file);
  const data = await store.read();
  assert.ok((await stat(path.join(dir, 'bilder', `${withImg.images[0].id}.jpg`))).isFile());
  data.trash.find((e) => e.name === 'Alt').deletedAt = new Date(Date.now() - 31 * 86400000).toISOString();
  await writeFile(file, JSON.stringify(data));
  // Der laufende Server liest die Datei nicht neu ein – darum ein frischer.
  const fresh = createApp(new JsonFileStore(file), { imageDir: path.join(dir, 'bilder'), attachmentDir: path.join(dir, 'anhaenge'), pushFile: path.join(dir, 'push.json') });
  const res = await fresh.locals.purgeTrash();
  fresh.locals.liveHub.close();
  assert.equal(res.removed, 1);
  await assert.rejects(stat(path.join(dir, 'bilder', `${withImg.images[0].id}.jpg`)));
});
