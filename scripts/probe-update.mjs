// Prüft das Server-Update von Anfang bis Ende mit echten EXE-Dateien:
//
//   node scripts/probe-update.mjs
//
// Baut die EXE einmal als „neue“ Version 9999 und einmal normal, startet die
// normale, richtet einen Admin ein, stellt die neue auf einem eigenen kleinen
// Update-Server bereit und klickt über die API auf „Aktualisieren“. Danach muss
// die neue Version antworten, mit denselben Daten und derselben Anmeldung.
// Zum Schluss dasselbe mit einer kaputten Datei: Dann muss die alte weiterlaufen.
// Läuft in .github/workflows/windows-exe.yml auf Windows, geht auch unter Linux.

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const win = process.platform === 'win32';
const name = win ? 'TechnikAG-Server.exe' : 'TechnikAG-Server';
const NEW_VERSION = 9999;
const PORT = 3998;
const base = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const step = (text) => console.log(`\n== ${text}`);

async function until(what, fn, seconds = 60) {
  for (let i = 0; i < seconds * 2; i++) {
    const value = await fn().catch(() => null);
    if (value) return value;
    await sleep(500);
  }
  throw new Error(`Zeit abgelaufen: ${what}`);
}

const build = () => execFileSync(process.execPath, [path.join(root, 'scripts/build-exe.mjs')], { cwd: root, stdio: 'inherit' });

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'technik ag & update ')); // mit Leerzeichen und &, wie im echten Leben
const exe = path.join(dir, name);
const releases = path.join(root, 'public/shared/releases.js');
const original = fs.readFileSync(releases, 'utf8');
const { APP_VERSION } = await import('../public/shared/releases.js');

step(`Neue Version ${NEW_VERSION} bauen`);
let fresh;
try {
  fs.writeFileSync(releases, original.replace(/APP_VERSION = \d+/, `APP_VERSION = ${NEW_VERSION}`));
  build();
  fresh = fs.readFileSync(path.join(root, 'dist', name));
} finally { fs.writeFileSync(releases, original); }

step(`Aktuelle Version ${APP_VERSION} bauen`);
build();
fs.copyFileSync(path.join(root, 'dist', name), exe);
fs.chmodSync(exe, 0o755);

let served = fresh;
const feed = http.createServer((req, res) => {
  if (req.url === '/datei') { res.end(served); return; }
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({
    tag_name: `server-v${NEW_VERSION}`,
    assets: [{ name, size: served.length, digest: `sha256:${createHash('sha256').update(served).digest('hex')}`, browser_download_url: `http://127.0.0.1:${feed.address().port}/datei` }],
  }));
}).listen(0, '127.0.0.1');
await new Promise((resolve) => { feed.once('listening', resolve); });

let token = '';
const api = async (method, url, body) => {
  const res = await fetch(`${base}/api${url}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(`${method} ${url}: ${data.error}`);
  return data;
};
const version = async () => (await api('GET', '/health')).version;

let failed = false;
try {
  step('Alte Version starten');
  const log = fs.openSync(path.join(dir, 'log.txt'), 'w');
  spawn(exe, [], { cwd: dir, stdio: ['ignore', log, log], env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', SETUP_CODE: 'PROBE', BROWSER_OEFFNEN: 'nie', UPDATE_FEED: `http://127.0.0.1:${feed.address().port}/` } }).unref();
  await until('alte Version antwortet', async () => (await version()) === APP_VERSION);
  ({ token } = await api('POST', '/auth/setup', { displayName: 'Probe', username: 'probe', password: 'probe-passwort', setupCode: 'PROBE' }));
  const event = await api('POST', '/events', { title: 'Überlebt das Update', date: '2030-01-01' });

  step('Kaputte Datei: Die alte Version muss weiterlaufen');
  served = Buffer.from('das ist kein Programm');
  await api('POST', '/update/install', {});
  await until('Update scheitert', async () => (await api('GET', '/update')).error, 150);
  if (await version() !== APP_VERSION) throw new Error('Nach dem Fehlschlag läuft nicht die alte Version.');
  if (fs.statSync(exe).size < 1e6) throw new Error('Die alte EXE liegt nicht wieder an ihrem Platz.');

  step('Richtiges Update');
  served = fresh;
  await api('POST', '/update/install', {});
  await until('neue Version antwortet', async () => (await version()) === NEW_VERSION, 150);
  const events = await api('GET', '/events');
  if (!events.some((e) => e.id === event.id)) throw new Error('Die Veranstaltung ist weg.');
  const { backups } = await api('GET', '/backups');
  if (!backups.some((b) => b.reason === 'vor-update')) throw new Error('Es gibt keine Sicherung vor dem Update.');
  await until('alte EXE ist gelöscht', async () => !fs.readdirSync(dir).some((f) => /\.(alt|neu)(\.exe)?$/.test(f)), 60);
  if (win) {
    step('Mit Windows starten: an und wieder aus');
    if (!(await api('PUT', '/update/autostart', { on: true })).autostart) throw new Error('Autostart ließ sich nicht einschalten.');
    if ((await api('PUT', '/update/autostart', { on: false })).autostart) throw new Error('Autostart ließ sich nicht ausschalten.');
  }
  console.log('\nUpdate klappt.');
} catch (err) {
  failed = true;
  console.error(`\nFEHLER: ${err.message}`);
  console.error(fs.readFileSync(path.join(dir, 'log.txt'), 'utf8'));
  console.error(fs.readdirSync(dir));
} finally {
  feed.close();
  // Der neue Server hat ein eigenes Fenster und muss eigens beendet werden.
  try {
    if (win) execFileSync('taskkill', ['/IM', name, '/F'], { stdio: 'ignore' });
    else execFileSync('pkill', ['-f', exe], { stdio: 'ignore' });
  } catch { /* läuft nicht mehr */ }
}
process.exit(failed ? 1 : 0);
