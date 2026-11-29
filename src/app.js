import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { InventoryService, MAX_ATTACHMENT_BYTES, attachmentInfo } from '../public/shared/inventory.js';
import { inventoryToXlsx } from '../public/shared/excel-export.js';
import { ImageStore, decodeJpegDataUrl } from './storage/ImageStore.js';
import { AttachmentStore } from './storage/AttachmentStore.js';
import { LiveHub } from './live-hub.js';
import { PushService } from './push/PushService.js';
import { shiftNotification } from '../public/shared/shifts.js';

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

/**
 * Baut die Server-App. Der Server ist OPTIONAL: Die Web-App funktioniert auch
 * ganz ohne ihn (dann speichert jedes Gerät für sich). Mit Server teilen sich
 * alle Geräte im Netz einen Datenbestand.
 *
 * Die REST-API bildet die Methoden von InventoryService ab, damit der Browser
 * zwischen "lokal" und "Server" umschalten kann, ohne dass sich die
 * Oberfläche ändert. Anmeldung: Header `Authorization: Bearer <token>`.
 *
 * Echtzeit: Über GET /api/stream erfahren alle Geräte sofort von Änderungen
 * und vom Weiterschalten im Live-Script (siehe live-hub.js). Der Kanal liegt
 * unter `app.locals.liveHub`.
 */
export function createApp(store, { imageDir = 'data/bilder', attachmentDir = 'data/anhaenge', pushFile = 'data/push.json', push } = {}) {
  const base = new InventoryService(store);
  const images = new ImageStore(imageDir);
  const files = new AttachmentStore(attachmentDir);
  const hub = new LiveHub();
  const pushService = push ?? new PushService(pushFile);
  const app = express();
  app.locals.liveHub = hub;
  app.locals.push = pushService;
  app.disable('x-powered-by');
  app.use(express.json({ limit: '15mb' }));

  // Wer ist angemeldet? Für jede Anfrage ein eigener Service mit diesem Benutzer.
  const tokenOf = (req) => /^Bearer (\S+)$/.exec(req.get('authorization') ?? '')?.[1] ?? null;
  app.use('/api', async (req, res, next) => {
    try {
      req.token = tokenOf(req);
      req.user = await base.userForToken(req.token);
      req.service = new InventoryService(store, { actor: () => req.user });
      next();
    } catch (err) { next(err); }
  });

  // Jede Antwort trägt die aktuelle Revision, damit Geräte merken,
  // wenn jemand anderes etwas geändert hat. Nach jeder Änderung bekommen
  // außerdem alle verbundenen Geräte sofort Bescheid (außer bei An-/Abmelden).
  const route = (fn, status = 200) => async (req, res, next) => {
    try {
      const body = await fn(req.service, req);
      const revision = await base.revision();
      res.set('X-Revision', String(revision));
      res.status(status).json(body);
      if (req.method !== 'GET' && !req.path.startsWith('/api/auth/') && !req.path.startsWith('/api/push/') && !req.noChange) {
        hub.publish(req.liveMessage ? { ...req.liveMessage, revision } : { type: 'change', revision });
      }
    } catch (err) { next(err); }
  };
  const ver = (req) => req.body?.version ?? req.query.version;

  app.get('/api/health', route(async () => ({ ok: true, mode: 'server' })));
  app.get('/api/revision', route(async (s) => ({ revision: await s.revision() })));
  app.get('/api/stream', async (req, res, next) => {
    try { hub.attach(req, res, { revision: await base.revision() }); } catch (err) { next(err); }
  });

  // Anmeldung & Benutzer
  app.get('/api/auth/status', route(async (s, req) => ({ hasUsers: await s.hasUsers(), user: req.user })));
  app.post('/api/auth/setup', route((s, req) => s.setupFirstAdmin(req.body)));
  app.post('/api/auth/login', route((s, req) => s.login(req.body?.username, req.body?.password)));
  app.post('/api/auth/logout', route((s, req) => s.logout(req.token)));
  app.get('/api/users', route((s) => s.listUsers()));
  app.post('/api/users', route((s, req) => s.createUser(req.body), 201));
  app.put('/api/users/:id', route((s, req) => s.updateUser(req.params.id, req.body, ver(req))));

  // Verlauf
  app.get('/api/history', route((s, req) => s.listHistory(req.query)));

  // Lager
  app.get('/api/locations', route((s) => s.listLocations()));
  app.post('/api/locations', route((s, req) => s.createLocation(req.body), 201));
  app.put('/api/locations/:id', route((s, req) => s.updateLocation(req.params.id, req.body, ver(req))));
  app.delete('/api/locations/:id', route((s, req) => s.deleteLocation(req.params.id, ver(req))));

  // Inventar
  app.get('/api/items', route((s) => s.listItems()));
  app.get('/api/items/:id', route((s, req) => s.getItem(req.params.id)));
  app.post('/api/items', route((s, req) => s.createItem(req.body), 201));
  app.put('/api/items/:id', route((s, req) => s.updateItem(req.params.id, req.body, ver(req))));
  app.delete('/api/items/:id', route(async (s, req) => {
    const res = await s.deleteItem(req.params.id, ver(req));
    for (const img of res.images) await images.delete(img.id);
    return res;
  }));
  app.post('/api/items/:id/stock', route((s, req) => s.adjustStock(req.params.id, req.body)));
  app.post('/api/items/:id/contents', route((s, req) => s.addToSet(req.params.id, req.body?.itemIds)));

  // Fotos (nur intern gespeichert – nicht in Sicherung oder Excel)
  app.post('/api/items/:id/images', route(async (s, req) => {
    if (!req.user) throw Object.assign(new Error('Bitte zuerst anmelden.'), { status: 401 });
    const full = decodeJpegDataUrl(req.body?.full, 8 * 1024 * 1024);
    const thumb = decodeJpegDataUrl(req.body?.thumb, 1024 * 1024);
    if (!full || !thumb) throw Object.assign(new Error('Das Foto konnte nicht gelesen werden (nur JPEG).'), { status: 400 });
    const id = globalThis.crypto.randomUUID();
    await images.put(id, { full, thumb });
    try {
      return await s.addItemImage(req.params.id, { id, width: req.body.width, height: req.body.height, size: full.length });
    } catch (err) {
      await images.delete(id);
      throw err;
    }
  }, 201));
  app.delete('/api/items/:id/images/:imageId', route(async (s, req) => {
    const item = await s.removeItemImage(req.params.id, req.params.imageId);
    await images.delete(req.params.imageId);
    return item;
  }));
  app.get('/api/images/:imageId', (req, res) => {
    const file = images.file(req.params.imageId, req.query.v === 'thumb' ? 'thumb' : 'full');
    if (!file) return res.status(404).json({ error: 'Foto nicht gefunden.' });
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    res.set('X-Content-Type-Options', 'nosniff');
    res.type('image/jpeg');
    return res.sendFile(file, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: 'Foto nicht gefunden.' });
    });
  });

  // Veranstaltungen
  app.get('/api/events', route((s) => s.listEvents()));
  app.get('/api/events/:id', route((s, req) => s.getEvent(req.params.id)));
  app.post('/api/events', route((s, req) => s.createEvent(req.body), 201));
  app.put('/api/events/:id', route((s, req) => s.updateEvent(req.params.id, req.body, ver(req))));
  app.delete('/api/events/:id', route((s, req) => s.deleteEvent(req.params.id)));
  app.put('/api/events/:id/items', route((s, req) => s.setEventItems(req.params.id, req.body?.itemIds, ver(req))));
  app.patch('/api/events/:id/items/:itemId', route((s, req) => s.updateEventItem(req.params.id, req.params.itemId, req.body)));
  app.post('/api/events/:id/sets/:setId/check', route((s, req) => s.checkEventSet(req.params.id, req.params.setId)));
  app.post('/api/events/:id/return-check/complete', route((s, req) => s.completeReturnCheck(req.params.id, req.body)));
  // Team-Besetzung: für eine Rolle eintragen / austragen (Admins auch für andere)
  app.post('/api/events/:id/shifts/:shiftId/join', route((s, req) => s.joinShift(req.params.id, req.params.shiftId, { userId: req.body?.userId })));
  app.post('/api/events/:id/shifts/:shiftId/leave', route((s, req) => s.leaveShift(req.params.id, req.params.shiftId, { userId: req.body?.userId })));

  // Push: alle (außer der Person, die schickt) über die Veranstaltung informieren.
  // Höchstens einmal pro Minute und Veranstaltung, damit niemand aus Versehen spammt.
  const lastNotice = new Map();
  app.post('/api/events/:id/notify', route(async (s, req) => {
    if (!req.user) throw Object.assign(new Error('Bitte zuerst anmelden.'), { status: 401 });
    const event = await s.getEvent(req.params.id);
    const last = lastNotice.get(event.id) ?? 0;
    if (Date.now() - last < 60000) throw Object.assign(new Error('Für diese Veranstaltung wurde gerade erst eine Benachrichtigung geschickt. Bitte kurz warten.'), { status: 429 });
    lastNotice.set(event.id, Date.now());
    const users = (await s.listUsers()).filter((u) => u.active && u.id !== req.user.id);
    const active = new Set(users.map((u) => u.id));
    const day = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' });
    // Mehrtägig: „Mo., 2.3. – So., 8.3.“
    const dateText = !event.date ? '' : event.endDate && event.endDate !== event.date ? `${day(event.date)} – ${day(event.endDate)}` : day(event.date);
    const result = await pushService.notify(shiftNotification(event, { reminder: Boolean(req.body?.reminder), dateText }), { activeUserIds: active });
    const subscribed = await pushService.subscribedUserIds();
    const withoutPush = users.filter((u) => !subscribed.has(u.id)).length;
    if (result.people) await s.noteEventNotification(event.id, `Push-Benachrichtigung an ${result.people} ${result.people === 1 ? 'Person' : 'Personen'} geschickt`);
    return { ...result, members: users.length, withoutPush };
  }));
  app.post('/api/events/:id/return-check/reopen', route((s, req) => s.reopenReturnCheck(req.params.id)));

  // Live-Script
  app.post('/api/events/:id/cues', route((s, req) => s.addCue(req.params.id, req.body, { afterId: req.body?.afterId }), 201));
  app.put('/api/events/:id/cues/:cueId', route((s, req) => s.updateCue(req.params.id, req.params.cueId, req.body, ver(req))));
  app.delete('/api/events/:id/cues/:cueId', route((s, req) => s.deleteCue(req.params.id, req.params.cueId)));
  app.post('/api/events/:id/cues/:cueId/move', route((s, req) => s.moveCue(req.params.id, req.params.cueId, req.body?.toIndex)));
  app.post('/api/events/:id/cues/:cueId/duplicate', route((s, req) => s.duplicateCue(req.params.id, req.params.cueId), 201));
  app.post('/api/events/:id/script/copy', route((s, req) => s.copyScript(req.params.id, req.body?.fromEventId)));
  app.post('/api/events/:id/live', route(async (s, req) => {
    const result = await s.liveControl(req.params.id, req.body);
    req.liveMessage = { type: 'live', eventId: result.id, live: result.live };
    return result;
  }));

  // Kanalbelegung (Mischpult, Stagebox …)
  app.get('/api/patch-defaults', route((s) => s.getPatchDefaults()));
  app.put('/api/patch-defaults', route((s, req) => s.setPatchDefaults(req.body?.devices)));
  app.post('/api/events/:id/patch', route((s, req) => s.createPatch(req.params.id, { fromEventId: req.body?.fromEventId }), 201));
  app.post('/api/events/:id/patch/devices', route((s, req) => s.addPatchDevice(req.params.id, req.body), 201));
  app.put('/api/events/:id/patch/devices/:deviceId', route((s, req) => s.updatePatchDevice(req.params.id, req.params.deviceId, req.body, ver(req))));
  app.delete('/api/events/:id/patch/devices/:deviceId', route((s, req) => s.deletePatchDevice(req.params.id, req.params.deviceId)));
  app.patch('/api/events/:id/patch/devices/:deviceId/:dir/:n', route((s, req) => s.setPatchChannel(req.params.id, req.params.deviceId, req.params.dir, req.params.n, req.body)));

  // Orte und Bühnenpläne
  app.get('/api/venues', route((s) => s.listVenues()));
  app.post('/api/venues', route((s, req) => s.createVenue(req.body), 201));
  app.get('/api/venues/:id', route((s, req) => s.getVenue(req.params.id)));
  app.put('/api/venues/:id', route((s, req) => s.updateVenue(req.params.id, req.body, ver(req))));
  app.delete('/api/venues/:id', route((s, req) => s.deleteVenue(req.params.id)));
  app.get('/api/stage-types', route((s) => s.getStageTypes()));
  app.put('/api/stage-types', route((s, req) => s.setStageTypes(req.body?.types ?? null)));
  app.post('/api/events/:id/stage', route((s, req) => s.createStagePlan(req.params.id, req.body), 201));
  app.put('/api/events/:id/stage/:planId', route((s, req) => s.updateStagePlan(req.params.id, req.params.planId, req.body, ver(req))));
  app.delete('/api/events/:id/stage/:planId', route((s, req) => s.deleteStagePlan(req.params.id, req.params.planId)));
  // Elemente: gleiche Wege für einen Ort (/venues/:venueId) und einen Plan (/events/:eventId/stage/:planId).
  const board = (req) => (req.params.venueId ? { venueId: req.params.venueId } : { eventId: req.params.eventId, planId: req.params.planId });
  for (const base of ['/api/venues/:venueId/elements', '/api/events/:eventId/stage/:planId/elements']) {
    app.post(base, route((s, req) => (Array.isArray(req.body?.elements) ? s.addStageElements(board(req), req.body.elements) : s.addStageElement(board(req), req.body)), 201));
    app.patch(base, route((s, req) => s.updateStageElements(board(req), req.body?.changes)));
    app.post(`${base}/delete`, route((s, req) => s.deleteStageElements(board(req), req.body?.ids)));
    app.patch(`${base}/:elementId`, route((s, req) => s.updateStageElement(board(req), req.params.elementId, req.body)));
    app.post(`${base}/:elementId/arrange`, route((s, req) => s.arrangeStageElement(board(req), req.params.elementId, req.body?.to)));
  }
  // Push-Benachrichtigungen (Web Push). Abos gehören zu angemeldeten Benutzern.
  app.get('/api/push/key', route(async (s, req) => ({
    publicKey: await pushService.publicKey(),
    devices: req.user ? await pushService.countFor(req.user.id) : 0,
  })));
  app.post('/api/push/status', route(async (s, req) => ({ subscribed: Boolean(req.user) && await pushService.hasEndpoint(String(req.body?.endpoint ?? ''), req.user.id) })));
  app.post('/api/push/subscribe', route(async (s, req) => {
    if (!req.user) throw Object.assign(new Error('Bitte zuerst anmelden.'), { status: 401 });
    return pushService.subscribe(req.user, req.body?.subscription, req.get('user-agent'));
  }, 201));
  // Ohne Anmeldung möglich: Nach dem Abmelden muss das Gerät sein Abo noch löschen können.
  app.post('/api/push/unsubscribe', route(async (s, req) => pushService.unsubscribe(String(req.body?.endpoint ?? ''))));
  app.post('/api/push/test', route(async (s, req) => {
    if (!req.user) throw Object.assign(new Error('Bitte zuerst anmelden.'), { status: 401 });
    return pushService.notify({
      title: 'Technik AG: Test', body: 'So sehen Benachrichtigungen auf diesem Gerät aus. 🎉', url: '#/einstellungen', tag: 'test',
    }, { userIds: [req.user.id] });
  }));

  // Wissen
  app.get('/api/articles', route((s) => s.listArticles()));
  app.get('/api/articles/:id', route((s, req) => s.getArticle(req.params.id)));
  app.post('/api/articles', route((s, req) => s.createArticle(req.body), 201));
  app.put('/api/articles/:id', route((s, req) => s.updateArticle(req.params.id, req.body, ver(req))));
  app.delete('/api/articles/:id', route(async (s, req) => {
    const res = await s.deleteArticle(req.params.id, ver(req));
    for (const att of res.attachments) await files.delete(att.id);
    return res;
  }));
  app.post('/api/articles/restore-guide', route((s) => s.restoreGuide()));

  // Datei-Anhänge (PDF, Bilder …). Hochgeladen wird die Datei direkt als
  // Inhalt der Anfrage, der Name steht im Header X-File-Name.
  const rawUpload = express.raw({ type: () => true, limit: MAX_ATTACHMENT_BYTES });
  app.post('/api/articles/:id/attachments', (req, res, next) => {
    // Erst die Anmeldung prüfen, dann die (große) Datei annehmen.
    if (!req.user) return next(Object.assign(new Error('Bitte zuerst anmelden.'), { status: 401 }));
    return rawUpload(req, res, (err) => next(err?.type === 'entity.too.large'
      ? Object.assign(new Error(`Die Datei ist zu groß (höchstens ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB).`), { status: 413 })
      : err));
  }, route(async (s, req) => {
    const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    let name = '';
    try { name = decodeURIComponent(req.get('x-file-name') ?? ''); } catch { /* bleibt leer */ }
    const id = globalThis.crypto.randomUUID();
    await files.put(id, bytes);
    try {
      return await s.addArticleAttachment(req.params.id, { id, name, size: bytes.length });
    } catch (err) {
      await files.delete(id);
      throw err;
    }
  }, 201));
  app.delete('/api/articles/:id/attachments/:attId', route(async (s, req) => {
    const article = await s.removeArticleAttachment(req.params.id, req.params.attId);
    await files.delete(req.params.attId);
    return article;
  }));
  // Der Name am Ende der Adresse ist nur für den Browser (Titel/Download-Name).
  app.get(['/api/attachments/:attId', '/api/attachments/:attId/:name'], async (req, res, next) => {
    try {
      const att = files.file(req.params.attId) ? await base.findAttachment(req.params.attId) : null;
      if (!att) return res.status(404).json({ error: 'Datei nicht gefunden.' });
      const info = attachmentInfo(att.name);
      const download = req.query.download !== undefined || !info.viewable;
      res.set('Content-Type', info.mime);
      res.set('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(att.name)}`);
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Cache-Control', 'private, max-age=31536000, immutable');
      // Nichts aus der Datei darf Skripte im Namen der App ausführen.
      // (PDFs ausgenommen: der PDF-Betrachter des Browsers verträgt „sandbox“ nicht.)
      if (info.kind !== 'pdf') res.set('Content-Security-Policy', "sandbox; default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'");
      return res.sendFile(files.file(att.id), (err) => {
        if (err && !res.headersSent) res.status(404).json({ error: 'Datei nicht gefunden.' });
      });
    } catch (err) { return next(err); }
  });

  // Sicherung & Excel
  app.get('/api/export', route((s) => s.exportData()));
  app.post('/api/import', route((s, req) => s.importData(req.body)));
  app.get('/api/export/inventar.xlsx', async (req, res, next) => {
    try {
      const bytes = inventoryToXlsx(await req.service.listItems(), await req.service.listLocations());
      res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.set('Content-Disposition', 'attachment; filename="inventar.xlsx"');
      res.send(Buffer.from(bytes));
    } catch (err) { next(err); }
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'Unbekannte Adresse.' }));
  app.use(express.static(publicDir));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status ?? err.statusCode ?? 500;
    if (status >= 500) console.error(err);
    res.status(status).json({
      error: status >= 500 ? 'Interner Fehler auf dem Server.' : err.message,
      ...(err.current ? { current: err.current } : {}),
    });
  });

  return app;
}
