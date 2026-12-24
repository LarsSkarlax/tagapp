// Startpunkt der fertigen Windows-EXE „TechnikAG-Server.exe“.
//
// Doppelklick genügt: Die EXE bringt Node.js und alle App-Dateien mit, legt die
// Daten im Ordner „Technik-AG-Daten“ neben sich ab und zeigt im Fenster, unter
// welcher Adresse die App im Netzwerk erreichbar ist (mit QR-Code fürs Handy).
//
// Gebaut wird sie mit `npm run build:exe` (siehe scripts/build-exe.mjs) bzw.
// automatisch von GitHub Actions (.github/workflows/windows-exe.yml).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import sea from 'node:sea';
import QRCode from 'qrcode';
import { readConfig, startServer } from '../run.js';
import { APP_VERSION } from '../../public/shared/releases.js';
import { UpdateService, cleanUp, FEED } from '../update/UpdateService.js';
import { createHandover, UPDATE_ENV } from './handover.js';
import { createAutostart } from './autostart.js';
import { SETTINGS_TEMPLATE, parseSettings, lanAddresses, urlFor, shouldOpenBrowser, shouldCheckUpdates } from './helpers.js';

const isExe = sea.isSea();
// Neben der EXE (bzw. beim Ausprobieren im aktuellen Ordner).
const baseDir = isExe ? path.dirname(process.execPath) : process.cwd();
const dataDir = path.join(baseDir, 'Technik-AG-Daten');
const settingsFile = path.join(baseDir, 'einstellungen.txt');

// Von der alten Version beim Update gestartet? Dann steht hier, wohin die Prozessnummer soll.
const updatePidFile = process.env[UPDATE_ENV];
delete process.env[UPDATE_ENV];

const c = {
  bold: (s) => `\x1b[1m${s}\x1b[22m`,
  green: (s) => `\x1b[32m${s}\x1b[39m`,
  cyan: (s) => `\x1b[36m${s}\x1b[39m`,
  yellow: (s) => `\x1b[33m${s}\x1b[39m`,
  red: (s) => `\x1b[31m${s}\x1b[39m`,
  dim: (s) => `\x1b[2m${s}\x1b[22m`,
};
const line = c.dim('─'.repeat(64));

process.title = 'Technik AG – Server';

/** Fenster nicht sofort schließen, damit man die Meldung lesen kann. */
function waitAndExit(code) {
  console.log('');
  console.log('Zum Schließen Enter drücken oder das Fenster schließen.');
  process.stdin.resume();
  process.stdin.once('data', () => process.exit(code));
}

/** Packt die mitgelieferten App-Dateien (public/) in einen Ordner auf der Festplatte. */
function unpackPublicFiles() {
  if (!isExe) return null; // beim Ausprobieren ohne EXE liegen sie ja schon da
  const files = JSON.parse(sea.getAsset('dateien.json', 'utf8'));
  const hash = createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 10);
  const dir = path.join(os.tmpdir(), `technik-ag-app-${APP_VERSION}-${hash}`);
  for (const rel of files) {
    const target = path.join(dir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, Buffer.from(sea.getAsset(`public/${rel}`)));
  }
  return dir;
}

function loadSettings() {
  try {
    if (!fs.existsSync(settingsFile)) fs.writeFileSync(settingsFile, SETTINGS_TEMPLATE.replace(/\n/g, '\r\n'));
    return parseSettings(fs.readFileSync(settingsFile, 'utf8'));
  } catch {
    return {};
  }
}

function openBrowser(url) {
  try {
    const cmd = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
    spawn(cmd, [url], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  } catch { /* egal, die Adresse steht ja im Fenster */ }
}

/** Das Update-Paket für die App: nur in der fertigen EXE. */
function updaterFor(config, getServer) {
  if (!isExe) return undefined;
  const exePath = process.execPath;
  return (deps) => new UpdateService({
    ...deps,
    exePath,
    version: APP_VERSION,
    feed: process.env.UPDATE_FEED || FEED, // für Tests
    // Auch wer die Datei umbenannt hat, bekommt das Update.
    assetName: process.platform === 'win32' ? 'TechnikAG-Server.exe' : 'TechnikAG-Server',
    autoCheck: shouldCheckUpdates(config.updateCheck),
    autostart: process.platform === 'win32' ? createAutostart(exePath) : null,
    handover: (info) => {
      const { port, pause, resume } = getServer();
      const host = ['0.0.0.0', '::'].includes(config.host) ? '127.0.0.1' : config.host;
      console.log(`  Update auf Version ${info.version} wird gestartet, dieses Fenster schließt sich gleich …`);
      return createHandover({
        exePath, pidFile: path.join(dataDir, 'update.pid'), url: `http://${host}:${port}`, pause, resume,
        finish: () => setTimeout(() => process.exit(0), 200),
      })(info);
    },
  });
}

/** Startet den Server. Direkt nach einem Update kann der Anschluss noch einen Moment belegt sein. */
async function startPatiently(config, options) {
  for (let i = 0; ; i++) {
    try { return await startServer(config, options); } catch (err) {
      if (err.code !== 'EADDRINUSE' || !updatePidFile || i >= 20) throw err;
      await new Promise((resolve) => { setTimeout(resolve, 1000); });
    }
  }
}

async function main() {
  if (updatePidFile) { try { fs.writeFileSync(updatePidFile, String(process.pid)); } catch { /* egal */ } }
  console.log('');
  console.log(c.bold(`  Technik AG – Server  `) + c.dim(`(Version ${APP_VERSION})`));
  console.log(line);
  console.log('  Wird gestartet …');

  const settings = loadSettings();
  // Reihenfolge: Umgebungsvariablen > einstellungen.txt > Standard der EXE.
  const config = readConfig({ ...settings, ...process.env }, {
    HOST: '0.0.0.0',
    DATA_FILE: path.join(dataDir, 'inventar.json'),
  });
  fs.mkdirSync(dataDir, { recursive: true });
  const publicDir = unpackPublicFiles();

  let started;
  try {
    config.updateCheck = settings.UPDATE_PRUEFEN ?? process.env.UPDATE_PRUEFEN;
    started = await startPatiently(config, { publicDir: publicDir ?? undefined, updater: updaterFor(config, () => started) });
  } catch (err) {
    console.log('');
    if (err.code === 'EADDRINUSE') {
      console.log(c.red(`  Der Anschluss (Port) ${config.port} ist schon belegt.`));
      console.log('  Läuft der Server vielleicht schon in einem anderen Fenster?');
      console.log(`  Sonst in ${c.bold('einstellungen.txt')} eine andere Zahl eintragen, z. B. PORT=3001.`);
    } else if (err.code === 'EACCES') {
      console.log(c.red(`  Windows erlaubt den Anschluss (Port) ${config.port} nicht.`));
      console.log(`  In ${c.bold('einstellungen.txt')} z. B. PORT=3000 eintragen.`);
    } else {
      console.log(c.red(`  Der Server konnte nicht starten: ${err.message}`));
    }
    return waitAndExit(1);
  }

  const { hasUsers, port, stop } = started;
  const everywhere = config.host === '0.0.0.0' || config.host === '::';
  const local = urlFor('localhost', port);
  const lan = everywhere ? lanAddresses(os.networkInterfaces()) : [];

  process.stdout.write('\x1b[1A\x1b[2K'); // „Wird gestartet …“ ersetzen
  console.log(c.green(c.bold('  ✓ Der Server läuft.')) + ' Dieses Fenster offen lassen.');
  console.log('    Fenster schließen (oder Strg+C) beendet den Server.');
  if (process.platform === 'win32') {
    console.log(c.dim('    Nicht ins Fenster klicken: Windows hält den Server sonst an („Auswählen“ im'));
    console.log(c.dim('    Fenstertitel). Dann einfach Esc drücken.'));
  }
  console.log('');
  console.log(c.bold('  Auf diesem PC öffnen:'));
  console.log(`    ${c.cyan(local)}`);
  console.log('');

  if (everywhere) {
    console.log(c.bold('  Auf Handy, iPad und anderen PCs im selben WLAN/Netzwerk öffnen:'));
    if (lan.length) {
      for (const [i, a] of lan.entries()) {
        const url = urlFor(a.address, port);
        console.log(`    ${i === 0 ? c.cyan(c.bold(url)) : c.cyan(url)}  ${c.dim(a.name)}`);
      }
      if (lan.length > 1) console.log(c.dim('    (Meist ist die erste Adresse die richtige.)'));
      console.log('');
      try {
        const qr = await QRCode.toString(urlFor(lan[0].address, port), { type: 'terminal', small: true });
        console.log(c.dim('  Mit der Handy-Kamera scannen:'));
        console.log(qr.replace(/^/gm, '    '));
      } catch { /* ohne QR-Code geht es auch */ }
    } else {
      console.log(c.yellow('    Keine Netzwerk-Verbindung gefunden. Ist der PC mit dem WLAN/LAN verbunden?'));
      console.log('');
    }
    console.log(c.dim('  Fragt Windows nach der Firewall: „Zugriff zulassen“ anklicken, sonst'));
    console.log(c.dim('  kommen andere Geräte nicht an den Server.'));
  } else {
    console.log(c.dim(`  Nur auf diesem PC erreichbar (HOST=${config.host} in einstellungen.txt).`));
  }
  console.log(line);

  if (!hasUsers) {
    console.log('');
    console.log(c.yellow(c.bold('  Erster Start: Noch keine Benutzer.')));
    console.log(`  Einrichtungs-Code für den ersten Admin:  ${c.bold(c.yellow(config.setupCode))}`);
    console.log('  Die App öffnen, Namen und Passwort wählen und diesen Code eingeben.');
    console.log('');
    console.log(line);
  }

  console.log(`  Daten:          ${dataDir}`);
  console.log(`  Einstellungen:  ${settingsFile}`);
  console.log(c.dim('  Zum Sichern den Ordner „Technik-AG-Daten“ kopieren. Updates: in der App unter'));
  console.log(c.dim('  Einstellungen › Systemstatus, oder die neue EXE an dieselbe Stelle legen.'));
  console.log(line);
  console.log('');

  if (!updatePidFile && shouldOpenBrowser(settings.BROWSER_OEFFNEN ?? process.env.BROWSER_OEFFNEN, hasUsers)) openBrowser(local);

  // Nach einem Update erst, wenn der alte Server sicher fertig ist: Er bräuchte seine EXE, falls er zurück muss.
  if (isExe) setTimeout(() => cleanUp(process.execPath), updatePidFile ? 15000 : 0);
  started.app.locals.update?.start({
    onNewer: (v) => console.log(c.yellow(`  Neue Version ${v} verfügbar. In der App: Einstellungen › Systemstatus › Jetzt aktualisieren.`)),
  });

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
    try { process.once(signal, stop); } catch { /* Signal gibt es nicht auf jedem System */ }
  }
}

process.on('uncaughtException', (err) => {
  console.error(c.red(`\n  Unerwarteter Fehler: ${err?.stack ?? err}`));
  waitAndExit(1);
});

main();
