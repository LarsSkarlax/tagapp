import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { createApp } from './app.js';
import { JsonFileStore } from './storage/JsonFileStore.js';

const PORT = Number(process.env.PORT ?? 3000);
// Standard: nur auf diesem Rechner erreichbar. Mit HOST=0.0.0.0 können
// andere Geräte im selben WLAN (iPad, Handy …) mitarbeiten.
const HOST = process.env.HOST ?? '127.0.0.1';
const DATA_FILE = process.env.DATA_FILE ?? 'data/inventar.json';
// Fotos liegen als Dateien neben der Datendatei (nicht in der JSON-Datei).
const IMAGE_DIR = process.env.IMAGE_DIR ?? path.join(path.dirname(DATA_FILE), 'bilder');
// Datei-Anhänge der Anleitungen (PDFs …) ebenso.
const ATTACHMENT_DIR = process.env.ATTACHMENT_DIR ?? path.join(path.dirname(DATA_FILE), 'anhaenge');

// Automatische Sicherungen (Zeitplan stellen Admins in der App ein).
const BACKUP_DIR = process.env.BACKUP_DIR ?? path.join(path.dirname(DATA_FILE), 'sicherungen');

// Push-Abos der Geräte und der Schlüssel des Servers (nicht in der Sicherung).
const PUSH_FILE = process.env.PUSH_FILE ?? path.join(path.dirname(DATA_FILE), 'push.json');

// Anmeldung: Standard ist, dass man ohne Anmeldung nichts sieht (für den Betrieb
// im Internet). PUBLIC_READ=1 erlaubt Lesen ohne Anmeldung wie früher im Schul-WLAN.
const PUBLIC_READ = ['1', 'true', 'ja'].includes(String(process.env.PUBLIC_READ ?? '').toLowerCase());
// Hinter Coolify/Traefik, nginx … TRUST_PROXY=1 setzen (Anzahl der Proxys davor).
const TRUST_PROXY = (() => {
  const v = process.env.TRUST_PROXY;
  if (!v || v === '0' || v === 'false') return false;
  if (v === 'true') return true;
  return /^\d+$/.test(v) ? Number(v) : v;
})();
// Den ersten Admin darf nur anlegen, wer diesen Code kennt. Ohne SETUP_CODE
// wird bei jedem Start ein neuer gewürfelt und unten ins Protokoll geschrieben.
const SETUP_CODE = process.env.SETUP_CODE || randomBytes(5).toString('hex').toUpperCase();

const store = new JsonFileStore(DATA_FILE);
const app = createApp(store, {
  imageDir: IMAGE_DIR, attachmentDir: ATTACHMENT_DIR, pushFile: PUSH_FILE, backupDir: BACKUP_DIR,
  publicRead: PUBLIC_READ, setupCode: SETUP_CODE, trustProxy: TRUST_PROXY,
});
const server = app.listen(PORT, HOST, async () => {
  console.log(`Technik AG läuft auf http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(PUBLIC_READ ? 'Lesen ohne Anmeldung erlaubt (PUBLIC_READ).' : 'Nur angemeldete Benutzer sehen Daten.');
  try {
    if (!(await store.read()).users?.length) {
      console.log(`Noch keine Benutzer. Einrichtungs-Code für den ersten Admin: ${SETUP_CODE}`);
    }
  } catch { /* Datei kaputt – meldet sich beim ersten Zugriff */ }
  console.log(`Daten werden gespeichert in: ${store.filePath}`);
  console.log(`Fotos werden gespeichert in: ${path.resolve(IMAGE_DIR)}`);
  console.log(`Datei-Anhänge werden gespeichert in: ${path.resolve(ATTACHMENT_DIR)}`);
  console.log(`Automatische Sicherungen liegen in: ${path.resolve(BACKUP_DIR)}`);
  // Jede Minute: fällige Sicherung anlegen und abgelaufene Einträge im Papierkorb löschen.
  app.locals.backups.start({ onTick: () => app.locals.purgeTrash() });
});

// Beim Beenden (Strg+C) die offenen Echtzeit-Verbindungen schließen.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    app.locals.liveHub.close();
    app.locals.backups.stop();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  });
}
