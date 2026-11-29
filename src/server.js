import path from 'node:path';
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

// Push-Abos der Geräte und der Schlüssel des Servers (nicht in der Sicherung).
const PUSH_FILE = process.env.PUSH_FILE ?? path.join(path.dirname(DATA_FILE), 'push.json');

const store = new JsonFileStore(DATA_FILE);
const app = createApp(store, { imageDir: IMAGE_DIR, attachmentDir: ATTACHMENT_DIR, pushFile: PUSH_FILE });
const server = app.listen(PORT, HOST, () => {
  console.log(`Technik AG läuft auf http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`Daten werden gespeichert in: ${store.filePath}`);
  console.log(`Fotos werden gespeichert in: ${path.resolve(IMAGE_DIR)}`);
  console.log(`Datei-Anhänge werden gespeichert in: ${path.resolve(ATTACHMENT_DIR)}`);
});

// Beim Beenden (Strg+C) die offenen Echtzeit-Verbindungen schließen.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    app.locals.liveHub.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  });
}
