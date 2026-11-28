import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { InventoryService } from '../public/shared/inventory.js';
import { inventoryToXlsx } from '../public/shared/excel-export.js';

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

  app.get('/api/events', route(() => service.listEvents()));
  app.get('/api/events/:id', route((req) => service.getEvent(req.params.id)));
  app.post('/api/events', route((req) => service.createEvent(req.body), 201));
  app.put('/api/events/:id', route((req) => service.updateEvent(req.params.id, req.body, ver(req))));
  app.delete('/api/events/:id', route((req) => service.deleteEvent(req.params.id)));
  app.put('/api/events/:id/items', route((req) => service.setEventItems(req.params.id, req.body?.itemIds, ver(req))));
  app.patch('/api/events/:id/items/:itemId', route((req) => service.updateEventItem(req.params.id, req.params.itemId, req.body)));
  app.post('/api/events/:id/return-check/complete', route((req) => service.completeReturnCheck(req.params.id, req.body)));
  app.post('/api/events/:id/return-check/reopen', route((req) => service.reopenReturnCheck(req.params.id)));

  app.get('/api/export', route(() => service.exportData()));
  app.get('/api/export/inventar.xlsx', async (req, res, next) => {
    try {
      const bytes = inventoryToXlsx(await service.listItems());
      res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.set('Content-Disposition', 'attachment; filename="inventar.xlsx"');
      res.send(Buffer.from(bytes));
    } catch (err) { next(err); }
  });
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
