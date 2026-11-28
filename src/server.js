import { createApp } from './app.js';
import { JsonFileStore } from './storage/JsonFileStore.js';

const PORT = Number(process.env.PORT ?? 3000);
// Standard: nur auf diesem Rechner erreichbar. Mit HOST=0.0.0.0 können
// andere Geräte im selben WLAN (iPad, Handy …) mitarbeiten.
const HOST = process.env.HOST ?? '127.0.0.1';
const DATA_FILE = process.env.DATA_FILE ?? 'data/inventar.json';

const store = new JsonFileStore(DATA_FILE);
createApp(store).listen(PORT, HOST, () => {
  console.log(`Technik-Inventar läuft auf http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`Daten werden gespeichert in: ${store.filePath}`);
});
