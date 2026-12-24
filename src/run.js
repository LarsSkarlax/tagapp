import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { createApp } from './app.js';
import { JsonFileStore } from './storage/JsonFileStore.js';

/**
 * Liest die Einstellungen aus Umgebungsvariablen (bzw. einem gleich aufgebauten
 * Objekt). Wird von `npm start` und von der Windows-EXE benutzt.
 */
export function readConfig(env = process.env, defaults = {}) {
  const get = (key) => env[key] ?? defaults[key];
  const PORT = Number(get('PORT') ?? 3000);
  // Standard: nur auf diesem Rechner erreichbar. Mit HOST=0.0.0.0 können
  // andere Geräte im selben WLAN (iPad, Handy …) mitarbeiten.
  const HOST = get('HOST') ?? '127.0.0.1';
  const DATA_FILE = get('DATA_FILE') ?? 'data/inventar.json';
  const dataDir = path.dirname(DATA_FILE);
  // Anmeldung: Standard ist, dass man ohne Anmeldung nichts sieht (für den Betrieb
  // im Internet). PUBLIC_READ=1 erlaubt Lesen ohne Anmeldung wie früher im Schul-WLAN.
  const PUBLIC_READ = ['1', 'true', 'ja'].includes(String(get('PUBLIC_READ') ?? '').toLowerCase());
  // Hinter Coolify/Traefik, nginx … TRUST_PROXY=1 setzen (Anzahl der Proxys davor).
  const TRUST_PROXY = (() => {
    const v = get('TRUST_PROXY');
    if (!v || v === '0' || v === 'false') return false;
    if (v === 'true') return true;
    return /^\d+$/.test(v) ? Number(v) : v;
  })();
  return {
    port: PORT,
    host: HOST,
    dataFile: DATA_FILE,
    // Fotos liegen als Dateien neben der Datendatei (nicht in der JSON-Datei).
    imageDir: get('IMAGE_DIR') ?? path.join(dataDir, 'bilder'),
    // Datei-Anhänge der Anleitungen (PDFs …) ebenso.
    attachmentDir: get('ATTACHMENT_DIR') ?? path.join(dataDir, 'anhaenge'),
    // Push-Abos der Geräte und der Schlüssel des Servers (nicht in der Sicherung).
    pushFile: get('PUSH_FILE') ?? path.join(dataDir, 'push.json'),
    // Automatische Sicherungen (Zeitplan stellen Admins in der App ein).
    backupDir: get('BACKUP_DIR') ?? path.join(dataDir, 'sicherungen'),
    publicRead: PUBLIC_READ,
    trustProxy: TRUST_PROXY,
    // Den ersten Admin darf nur anlegen, wer diesen Code kennt. Ohne SETUP_CODE
    // wird bei jedem Start ein neuer gewürfelt und ins Protokoll geschrieben.
    setupCode: get('SETUP_CODE') || randomBytes(5).toString('hex').toUpperCase(),
  };
}

/**
 * Startet den Server. Löst auf, sobald er lauscht, und gibt zurück, ob schon
 * Benutzer angelegt sind (sonst braucht es den Einrichtungs-Code).
 */
export function startServer(config, { publicDir, updater } = {}) {
  const store = new JsonFileStore(config.dataFile);
  const app = createApp(store, {
    imageDir: config.imageDir, attachmentDir: config.attachmentDir, pushFile: config.pushFile,
    ...(config.backupDir ? { backupDir: config.backupDir } : {}),
    publicRead: config.publicRead, setupCode: config.setupCode, trustProxy: config.trustProxy,
    ...(publicDir ? { publicDir } : {}),
    updater,
  });
  return new Promise((resolve, reject) => {
    const server = app.listen(config.port, config.host);
    server.once('error', reject);
    server.once('listening', async () => {
      server.off('error', reject);
      let hasUsers = true;
      try {
        hasUsers = !!(await store.read()).users?.length;
      } catch { /* Datei kaputt – meldet sich beim ersten Zugriff */ }
      // Jede Minute: fällige Sicherung anlegen und abgelaufene Einträge im Papierkorb löschen.
      const startJobs = () => app.locals.backups.start({ onTick: () => app.locals.purgeTrash() });
      startJobs();
      // Fürs Update: Anschluss freigeben und warten, bis alles gespeichert ist …
      const pause = async () => {
        app.locals.backups.stop();
        const closed = new Promise((done) => { server.close(done); });
        app.locals.liveHub.disconnect();
        server.closeAllConnections();
        await closed;
        await store.peek();
      };
      // … und doch weitermachen, falls der neue Server nicht startet.
      const resume = () => new Promise((done, failed) => {
        server.once('error', failed);
        server.listen(config.port, config.host, () => { server.off('error', failed); startJobs(); done(); });
      });
      const stop = () => {
        app.locals.liveHub.close();
        app.locals.backups.stop();
        server.close(() => process.exit(0));
        setTimeout(() => process.exit(0), 2000).unref();
      };
      resolve({ server, app, store, hasUsers, port: server.address().port, stop, pause, resume });
    });
  });
}
