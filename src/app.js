import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { InventoryService } from '../public/shared/inventory.js';

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

/**
 * Baut die Server-App. Der Server ist OPTIONAL: Die Web-App funktioniert auch
 * ganz ohne ihn (dann speichert jedes Gerät für sich). Mit Server teilen sich
 * alle Geräte im Netz einen Datenbestand.
 *
 * Die REST-API bildet 1:1 die Methoden von InventoryService ab, damit der
 * Browser zwischen "lokal" und "Server" umschalten kann, ohne dass sich die
 * Oberfläche ändert.
 */
export function createApp(store) {
  const service = new InventoryService(store);
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  // Jede Antwort trägt die aktuelle Revision, damit Geräte merken,
  // wenn jemand anderes etwas geändert hat.
  const send = async (res, status, body) => {
    res.set('X-Revision', String(await service.revision()));
    res.status(status).json(body);
  };
  const route = (fn, status = 200) => async (req, res, next) => {
    try { await send(res, status, await fn(req)); } catch (err) { next(err); }
  };
  const ver = (req) => req.body?.version ?? req.query.version;

  app.get('/api/health', route(async () => ({ ok: true, mode: 'server' })));
  app.get('/api/revision', route(async () => ({ revision: await service.revision() })));

  app.get('/api/items', route(() => service.listItems()));
  app.get('/api/items/:id', route((req) => service.getItem(req.params.id)));
  app.post('/api/items', route((req) => service.createItem(req.body), 201));
  app.put('/api/items/:id', route((req) => service.updateItem(req.params.id, req.body, ver(req))));
  app.delete('/api/items/:id', route((req) => service.deleteItem(req.params.id, ver(req))));

  app.get('/api/checks', route(() => service.listChecks()));
  app.get('/api/checks/:id', route((req) => service.getCheck(req.params.id)));
  app.post('/api/checks', route((req) => service.createCheck(req.body), 201));
  app.patch('/api/checks/:id/entries/:itemId', route((req) => service.updateCheckEntry(req.params.id, req.params.itemId, req.body)));
  app.post('/api/checks/:id/complete', route((req) => service.completeCheck(req.params.id, req.body)));
  app.delete('/api/checks/:id', route((req) => service.deleteCheck(req.params.id)));

  app.get('/api/export', route(() => service.exportData()));
  app.post('/api/import', route((req) => service.importData(req.body)));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Unbekannte Adresse.' }));
  app.use(express.static(publicDir));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status ?? 500;
    if (status === 500) console.error(err);
    res.status(status).json({
      error: status === 500 ? 'Interner Fehler auf dem Server.' : err.message,
      ...(err.current ? { current: err.current } : {}),
    });
  });

  return app;
}
