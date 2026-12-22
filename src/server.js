import path from 'node:path';
import { readConfig, startServer } from './run.js';

const config = readConfig();
const { store, hasUsers, stop } = await startServer(config);

const { host, port } = config;
console.log(`Technik AG läuft auf http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
console.log(config.publicRead ? 'Lesen ohne Anmeldung erlaubt (PUBLIC_READ).' : 'Nur angemeldete Benutzer sehen Daten.');
if (!hasUsers) console.log(`Noch keine Benutzer. Einrichtungs-Code für den ersten Admin: ${config.setupCode}`);
console.log(`Daten werden gespeichert in: ${store.filePath}`);
console.log(`Fotos werden gespeichert in: ${path.resolve(config.imageDir)}`);
console.log(`Datei-Anhänge werden gespeichert in: ${path.resolve(config.attachmentDir)}`);
console.log(`Automatische Sicherungen liegen in: ${path.resolve(config.backupDir)}`);

// Beim Beenden (Strg+C) die offenen Echtzeit-Verbindungen schließen.
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, stop);
