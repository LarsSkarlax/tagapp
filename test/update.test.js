import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { UpdateService, readRelease, siblingPath, cleanUp } from '../src/update/UpdateService.js';
import { createHandover } from '../src/windows/handover.js';
import { createAutostart } from '../src/windows/autostart.js';
import { createApp } from '../src/app.js';
import { JsonFileStore } from '../src/storage/JsonFileStore.js';

const sha = (b) => createHash('sha256').update(b).digest('hex');
const NEW = Buffer.from('neue Version'.repeat(1000));

/** Ein Ordner mit „laufender“ EXE und ein kleiner Server, der so antwortet wie GitHub. */
async function setup(t, { version = 31, release = {}, asset = {}, ...options } = {}) {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'update-'));
  const exePath = path.join(dir, 'Server.exe');
  await fs.writeFile(exePath, 'alte Version');
  const server = http.createServer((req, res) => {
    if (req.url === '/datei') { res.end(NEW); return; }
    res.end(JSON.stringify({ tag_name: 'server-v32', assets: [{ name: 'Server.exe', size: NEW.length, digest: `sha256:${sha(NEW)}`, browser_download_url: `http://127.0.0.1:${server.address().port}/datei`, ...asset }], ...release }));
  }).listen(0, '127.0.0.1');
  await new Promise((r) => { server.once('listening', r); });
  t.after(async () => { server.close(); await fs.rm(dir, { recursive: true, force: true }); });
  const calls = [];
  const update = new UpdateService({
    exePath, version, feed: `http://127.0.0.1:${server.address().port}/`,
    backup: async () => { calls.push('sicherung'); },
    showRunning: async () => false,
    handover: async () => { calls.push(`start: ${(await fs.readFile(exePath, 'utf8')).slice(0, 12)}`); return true; },
    ...options,
  });
  return { dir, exePath, update, calls, files: async () => (await fs.readdir(dir)).sort() };
}

test('Update: laden, prüfen, sichern, austauschen', async (t) => {
  const { update, exePath, calls, files } = await setup(t);
  const s = await update.check();
  assert.deepEqual([s.newer, s.latest, s.current], [true, 32, 31]);
  await update.install();
  await update.running;
  assert.equal(update.error, null);
  assert.deepEqual(calls, ['sicherung', 'start: neue Version'], 'erst sichern, dann neu starten');
  assert.deepEqual(await fs.readFile(exePath), NEW);
  assert.deepEqual(await files(), ['Server.alt.exe', 'Server.exe']);
  assert.equal(await cleanUp(exePath), true);
  assert.deepEqual(await files(), ['Server.exe']);
});

test('Update: neue Version startet nicht, die alte liegt wieder an ihrem Platz', async (t) => {
  const { update, exePath, files } = await setup(t, { handover: async () => false });
  await update.install();
  await update.running;
  assert.match(update.error, /nicht gestartet/);
  assert.equal(await fs.readFile(exePath, 'utf8'), 'alte Version');
  assert.deepEqual(await files(), ['Server.exe']);
  assert.equal((await update.status()).step, null, 'noch einmal versuchen geht');
});

test('Update: beschädigte oder zu große Datei wird nie gestartet', async (t) => {
  for (const asset of [{ digest: `sha256:${sha('etwas anderes')}` }, { size: 10 }, { size: NEW.length + 5 }]) {
    const { update, exePath, calls, files } = await setup(t, { asset });
    await update.install();
    await update.running;
    assert.match(update.error, /beschädigt|größer/);
    assert.deepEqual(calls, []);
    assert.equal(await fs.readFile(exePath, 'utf8'), 'alte Version');
    assert.deepEqual(await files(), ['Server.exe']);
  }
});

test('Update: nicht während einer Show, nicht ohne Prüfsumme, nicht zurück', async (t) => {
  await assert.rejects(async () => (await setup(t, { showRunning: async () => true })).update.install(), /Show/);
  await assert.rejects(async () => (await setup(t, { asset: { digest: null } })).update.install(), /Prüfsumme/);
  await assert.rejects(async () => (await setup(t, { version: 32 })).update.install(), /neueste Version/);
  await assert.rejects(async () => (await setup(t, { release: { tag_name: 'irgendwas' } })).update.install(), /nicht zu verstehen/);
  const offline = await setup(t);
  offline.update.feed = 'http://127.0.0.1:9/';
  assert.match((await offline.update.check()).checkError, /Internet/);
});

test('Update-Adresse muss https sein', () => {
  const release = (url) => ({ tag_name: 'server-v40', assets: [{ name: 'a.exe', size: 1, digest: `sha256:${'0'.repeat(64)}`, browser_download_url: url }] });
  assert.equal(readRelease(release('https://example.org/a.exe'), 'a.exe').version, 40);
  assert.throws(() => readRelease(release('http://example.org/a.exe'), 'a.exe'), /nicht sicher/);
  assert.throws(() => readRelease(release('https://example.org/a.exe'), 'b.exe'), /nicht zu verstehen/);
  assert.equal(siblingPath(path.join('x', 'A B.exe'), 'neu'), path.join('x', 'A B.neu.exe'));
});

test('Übergabe: wartet auf die richtige Version, sonst macht der alte Server weiter', async (t) => {
  let version = null;
  const next = http.createServer((req, res) => res.end(JSON.stringify({ version }))).listen(0, '127.0.0.1');
  await new Promise((r) => { next.once('listening', r); });
  t.after(() => next.close());
  const calls = [];
  const handover = (start) => createHandover({
    exePath: 'x', pidFile: path.join(tmpdir(), `kein-pid-${process.pid}`), url: `http://127.0.0.1:${next.address().port}`, waitMs: 1200, start,
    pause: async () => { calls.push('pause'); }, resume: async () => { calls.push('weiter'); }, finish: () => { calls.push('ende'); },
  });
  assert.equal(await handover(() => { version = 32; })({ version: 32 }), true);
  version = 31;
  assert.equal(await handover(() => {})({ version: 32 }), false);
  assert.deepEqual(calls, ['pause', 'ende', 'pause', 'weiter']);
});

test('Mit Windows starten: Eintrag für genau diese EXE', async () => {
  const exe = 'C:\\Technik AG\\TechnikAG-Server.exe';
  let entry = null;
  const run = async (cmd, args) => {
    assert.equal(cmd, 'reg.exe');
    if (args[0] === 'add') entry = args[args.indexOf('/d') + 1];
    if (args[0] === 'delete') entry = null;
    if (args[0] === 'query') { if (!entry) throw new Error('nicht gefunden'); return { stdout: `    TechnikAGServer    REG_SZ    ${entry}\r\n` }; }
    return { stdout: '' };
  };
  const auto = createAutostart(exe, { run });
  assert.equal(await auto.get(), false);
  await auto.set(true);
  assert.equal(entry, `"${exe}"`);
  assert.equal(await auto.get(), true);
  assert.equal(await createAutostart('D:\\woanders.exe', { run }).get(), false);
  await auto.set(false);
  assert.equal(await auto.get(), false);
});

test('API: Update nur für Admins, ohne EXE gibt es keins', async (t) => {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'update-api-'));
  const app = createApp(new JsonFileStore(path.join(dir, 'inventar.json')), { imageDir: path.join(dir, 'b'), attachmentDir: path.join(dir, 'a'), pushFile: path.join(dir, 'p.json') });
  const server = app.listen(0);
  await new Promise((r) => { server.once('listening', r); });
  t.after(async () => { app.locals.liveHub.close(); server.close(); await fs.rm(dir, { recursive: true, force: true }); });
  const api = async (method, url, body, token) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api${url}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const { token } = (await api('POST', '/auth/setup', { displayName: 'Mia', username: 'mia', password: 'geheim123' })).body;
  await api('POST', '/users', { displayName: 'Ben', username: 'ben', password: 'geheim123', role: 'mitglied' }, token);
  const ben = (await api('POST', '/auth/login', { username: 'ben', password: 'geheim123' })).body.token;
  assert.equal((await api('GET', '/update')).status, 401);
  assert.equal((await api('GET', '/update', undefined, ben)).status, 403);
  assert.equal((await api('POST', '/update/install', {}, ben)).status, 403);
  assert.deepEqual((await api('GET', '/update', undefined, token)).body, { supported: false });
  assert.equal((await api('POST', '/update/install', {}, token)).status, 400);
});
