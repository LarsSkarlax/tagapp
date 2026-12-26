import express from 'express';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { InventoryService, MAX_ATTACHMENT_BYTES, MAX_EVENT_FILE_BYTES, attachmentInfo, canEditData } from '../public/shared/inventory.js';
import { inventoryToXlsx } from '../public/shared/excel-export.js';
import { ImageStore, decodeJpegDataUrl } from './storage/ImageStore.js';
import { AttachmentStore } from './storage/AttachmentStore.js';
import { LiveHub } from './live-hub.js';
import { PushService } from './push/PushService.js';
import { shiftNotification } from '../public/shared/shifts.js';
import { LoginGuard } from './login-guard.js';
import { BackupService } from './backup/BackupService.js';
import { APP_VERSION } from '../public/shared/releases.js';
import { EventDelta, sendJson } from './response-cache.js';

// Die fertige Windows-EXE packt die Dateien woanders hin und übergibt publicDir.
const defaultPublicDir = () => path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

/**
 * Baut die Server-App. Der Server ist OPTIONAL: Die Web-App funktioniert auch
 * ganz ohne ihn (dann speichert jedes Gerät für sich). Mit Server teilen sich
 * alle Geräte im Netz einen Datenbestand.
 *
 * Die REST-API bildet die Methoden von InventoryService ab, damit der Browser
 * zwischen "lokal" und "Server" umschalten kann, ohne dass sich die
 * Oberfläche ändert. Anmeldung: Header `Authorization: Bearer <token>`.
 *
 * Zusätzlich setzt der Server beim Anmelden ein Cookie (HttpOnly). Das gilt
 * nur für GET-Anfragen, damit Fotos (<img>), Datei-Anhänge und der
 * Echtzeit-Kanal auch ohne Header funktionieren. Ändern geht nur mit Header,
 * so können fremde Seiten nichts im Namen einer angemeldeten Person tun.
 *
 * Echtzeit: Über GET /api/stream erfahren alle Geräte sofort von Änderungen
 * und vom Weiterschalten im Live-Script (siehe live-hub.js). Der Kanal liegt
 * unter `app.locals.liveHub`.
 *
 * Für den Betrieb im Internet (Optionen):
 *   publicRead  false (Standard): Ohne Anmeldung sieht man nichts außer der
 *               Anmeldeseite. true: Lesen ohne Anmeldung wie früher im Schul-WLAN.
 *   setupCode   Den ersten Admin darf nur anlegen, wer diesen Code kennt
 *               (steht beim Start im Server-Protokoll). null = ohne Code.
 *   trustProxy  hinter einem Reverse-Proxy (Coolify/Traefik, nginx …), damit
 *               IP-Adressen und https richtig erkannt werden.
 *   backupDir   Ordner für die automatischen Sicherungen (Standard: neben
 *               dem Foto-Ordner „sicherungen“). Die Automatik startet
 *               server.js über `app.locals.backups.start()`.
 */
export function createApp(store, {
  imageDir = 'data/bilder', attachmentDir = 'data/anhaenge', pushFile = 'data/push.json', push,
  publicRead = false, setupCode = null, trustProxy = false, loginGuard = new LoginGuard(),
  backupDir = path.join(path.dirname(path.resolve(imageDir)), 'sicherungen'), backups: backupService,
  publicDir = defaultPublicDir(),
  updater, // (deps) => UpdateService, nur in der Windows-EXE
} = {}) {
  const base = new InventoryService(store);
  const images = new ImageStore(imageDir);
  const files = new AttachmentStore(attachmentDir);
  const hub = new LiveHub();
  const pushService = push ?? new PushService(pushFile);
  const backups = backupService ?? new BackupService({ store, imageDir, attachmentDir, dir: backupDir });
  const app = express();
  app.locals.liveHub = hub;
  const update = updater?.({
    backup: (by) => backups.create('vor-update', { by }),
    // Ein vor Stunden vergessener Lauf zählt nicht als Show.
    showRunning: async () => (await base.eventsSnapshot()).events
      .some((e) => e.live?.status === 'running' && Date.now() - Date.parse(e.live.startedAt) < 12 * 3600 * 1000),
  }) ?? null;
  app.locals.update = update;
  app.locals.push = pushService;
  app.locals.backups = backups;
  // Papierkorb: Abgelaufenes endgültig löschen, samt Fotos und Anhängen.
  app.locals.purgeTrash = async () => {
    const res = await base.purgeExpiredTrash();
    for (const img of res.images) await images.delete(img.id);
    for (const att of res.attachments) await files.delete(att.id);
    if (res.removed) hub.publish({ type: 'change', revision: await base.revision() });
    return res;
  };
  app.disable('x-powered-by');
  if (trustProxy) app.set('trust proxy', trustProxy);

  // Grundlegende Schutz-Header für alle Antworten.
  // Content-Security-Policy: Die App lädt Skripte nur von sich selbst. Selbst
  // wenn es jemand schafft, HTML in einen Text zu schmuggeln, läuft darin kein
  // Skript. Inline-Styles (style="…") braucht die Oberfläche, Inline-Skripte nicht.
  const CSP = [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:", "media-src 'self' blob:", "font-src 'self'", "connect-src 'self'",
    "worker-src 'self'", "manifest-src 'self'", "frame-src 'self' blob:", "object-src 'none'",
    "base-uri 'self'", "form-action 'self'", "frame-ancestors 'self'",
  ].join('; ');
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'same-origin');
    res.set('X-Frame-Options', 'SAMEORIGIN');
    res.set('Content-Security-Policy', CSP);
    res.set('Permissions-Policy', 'geolocation=(), microphone=(), payment=(), usb=(), camera=(self)');
    // Diese beiden wirken nur über https (über http:// im Schul-WLAN meldet der Browser sonst einen Fehler).
    if (req.secure) {
      res.set('Cross-Origin-Opener-Policy', 'same-origin');
      res.set('Strict-Transport-Security', 'max-age=15552000');
    }
    next();
  });
  app.use(express.json({ limit: '15mb' }));

  // Wer ist angemeldet? Für jede Anfrage ein eigener Service mit diesem Benutzer.
  const COOKIE = 'tag_sitzung';
  const tokenOf = (req) => /^Bearer (\S+)$/.exec(req.get('authorization') ?? '')?.[1] ?? null;
  const cookieOf = (req) => new RegExp(`(?:^|;\\s*)${COOKIE}=([0-9a-f]{64})(?:;|$)`).exec(req.get('cookie') ?? '')?.[1] ?? null;
  const setCookie = (req, res, token) => res.cookie(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/api', maxAge: 30 * 86400000,
  });
  const clearCookie = (req, res) => res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/api' });
  // Diese Adressen gehen auch ohne Anmeldung (sonst könnte man sich nie anmelden).
  const OPEN = new Set(['/health', '/auth/status', '/auth/setup', '/auth/login', '/auth/logout', '/push/unsubscribe']);
  app.use('/api', async (req, res, next) => {
    try {
      const header = tokenOf(req);
      const cookie = cookieOf(req);
      req.token = header ?? (req.method === 'GET' || req.method === 'HEAD' ? cookie : null);
      let extended = false;
      req.user = await base.userForToken(req.token, { onExtend: () => { extended = true; } });
      // Ältere Anmeldungen bekommen das Cookie nachgereicht, verlängerte ein neues.
      if (req.user && (extended || (header && cookie !== header))) setCookie(req, res, req.token);
      else if (!req.user && cookie && req.token === cookie) clearCookie(req, res);
      req.service = new InventoryService(store, { actor: () => req.user });
      if (!publicRead && !req.user && !OPEN.has(req.path)) throw Object.assign(new Error('Bitte zuerst anmelden.'), { status: 401 });
      next();
    } catch (err) { next(err); }
  });

  // Jede Antwort trägt die aktuelle Revision, damit Geräte merken,
  // wenn jemand anderes etwas geändert hat. Nach jeder Änderung bekommen
  // außerdem alle verbundenen Geräte sofort Bescheid (außer bei An-/Abmelden).
  const route = (fn, status = 200) => async (req, res, next) => {
    try {
      if (req.method === 'GET') {
        // Revision VOR dem Lesen: Kommt gerade eine Änderung dazwischen, holt das Gerät
        // sie beim nächsten Mal, statt den alten Stand für den neuen zu halten.
        res.set('X-Revision', String(await base.revision()));
        await sendJson(req, res.status(status), await fn(req.service, req));
        return;
      }
      const body = await fn(req.service, req);
      const revision = await base.revision();
      res.set('X-Revision', String(revision));
      res.status(status).json(body);
      if (!req.path.startsWith('/api/auth/') && !req.path.startsWith('/api/push/') && !req.noChange) {
        hub.publish(req.liveMessage ?? { type: 'change', revision });
      }
    } catch (err) { next(err); }
  };
  const ver = (req) => req.body?.version ?? req.query.version;

  app.get('/api/health', route(async () => ({ ok: true, mode: 'server', version: APP_VERSION })));
  // Für Einstellungen › Systemstatus: läuft der Server rund? Nur für Angemeldete,
  // auch wenn Lesen ohne Anmeldung erlaubt ist (PUBLIC_READ).
  const startedAt = new Date();
  app.get('/api/system', route(async (s, req) => {
    if (!req.user) throw Object.assign(new Error('Bitte zuerst anmelden.'), { status: 401 });
    const stat = store.filePath ? await fs.stat(store.filePath).catch(() => null) : null;
    return {
      startedAt: startedAt.toISOString(),
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      node: process.version,
      revision: await s.revision(),
      liveClients: hub.size,
      dataBytes: stat?.size ?? null,
      dataSavedAt: stat?.mtime?.toISOString() ?? null,
      pushDevices: await pushService.countFor(req.user.id).catch(() => null),
    };
  }));
  app.get('/api/revision', route(async (s) => ({ revision: await s.revision() })));
  app.get('/api/stream', async (req, res, next) => {
    try { hub.attach(req, res, { revision: await base.revision() }); } catch (err) { next(err); }
  });

  // Anmeldung & Benutzer
  app.get('/api/auth/status', route(async (s, req) => {
    const hasUsers = await s.hasUsers();
    return { hasUsers, user: req.user, loginRequired: !publicRead, setupCode: !hasUsers && Boolean(setupCode) };
  }));
  const sameText = (a, b) => {
    const x = String(a ?? '').trim().toUpperCase();
    const y = String(b ?? '').toUpperCase();
    let diff = x.length ^ y.length;
    for (let i = 0; i < y.length; i++) diff |= (x.charCodeAt(i) || 0) ^ y.charCodeAt(i);
    return diff === 0;
  };
  app.post('/api/auth/setup', route(async (s, req) => {
    loginGuard.check(req.ip, '#setup');
    if (setupCode && !(await s.hasUsers()) && !sameText(req.body?.setupCode, setupCode)) {
      loginGuard.failed(req.ip, '#setup');
      throw Object.assign(new Error('Der Einrichtungs-Code stimmt nicht. Er steht im Protokoll des Servers (z. B. in Coolify unter „Logs“).'), { status: 403 });
    }
    const result = await s.setupFirstAdmin(req.body);
    setCookie(req, req.res, result.token);
    return result;
  }));
  app.post('/api/auth/login', route(async (s, req) => {
    const name = req.body?.username;
    loginGuard.check(req.ip, name);
    try {
      const result = await s.login(name, req.body?.password);
      loginGuard.succeeded(req.ip, name);
      setCookie(req, req.res, result.token);
      return result;
    } catch (err) {
      if (err.status === 401) loginGuard.failed(req.ip, name);
      throw err;
    }
  }));
  app.post('/api/auth/logout', route(async (s, req) => {
    clearCookie(req, req.res);
    return s.logout(tokenOf(req) ?? cookieOf(req));
  }));
  app.get('/api/users', route((s) => s.listUsers()));
  app.post('/api/users', route((s, req) => s.createUser(req.body), 201));
  app.put('/api/users/:id', route((s, req) => s.updateUser(req.params.id, req.body, ver(req), { keepToken: req.token })));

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
    res.set('Cache-Control', `${publicRead ? 'public' : 'private'}, max-age=31536000, immutable`);
    res.type('image/jpeg');
    return res.sendFile(file, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: 'Foto nicht gefunden.' });
    });
  });

  // Veranstaltungen
  const eventDelta = new EventDelta();
  app.get('/api/events', route(async (s, req) => {
    const snapshot = await s.eventsSnapshot();
    const from = req.get('X-Kenne-Revision');
    const delta = eventDelta.changes(snapshot, from === undefined ? NaN : Number(from));
    return delta ? { aenderungen: delta } : snapshot.events;
  }));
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
    if (!canEditData(req.user)) throw Object.assign(new Error('Als Gast kannst du nur lesen, nichts ändern.'), { status: 403 });
    const event = await s.getEvent(req.params.id);
    const last = lastNotice.get(event.id) ?? 0;
    if (Date.now() - last < 60000) throw Object.assign(new Error('Für diese Veranstaltung wurde gerade erst eine Benachrichtigung geschickt. Bitte kurz warten.'), { status: 429 });
    lastNotice.set(event.id, Date.now());
    // Nur echte Konten der AG: aktiv, kein Gast, nicht man selbst.
    const users = (await s.listUsers()).filter((u) => u.active && u.role !== 'gast' && u.id !== req.user.id);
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
  app.post('/api/events/:id/cues/:cueId/move', route((s, req) => s.moveCue(req.params.id, req.params.cueId, req.body?.beforeId === undefined ? req.body?.toIndex : { beforeId: req.body.beforeId, withSection: Boolean(req.body.withSection) })));
  app.post('/api/events/:id/cues/:cueId/duplicate', route((s, req) => s.duplicateCue(req.params.id, req.params.cueId), 201));
  app.post('/api/events/:id/script/copy', route((s, req) => s.copyScript(req.params.id, req.body?.fromEventId)));
  // Austauschformat „Technik AG Ablauf“ (shared/ablauf.js, Schema unter /ablauf-schema.json)
  app.get('/api/events/:id/script/export', route((s, req) => s.exportScript(req.params.id)));
  app.post('/api/events/:id/script/import', route((s, req) => s.importScript(req.params.id, req.body?.ablauf, { mode: req.body?.mode, fileName: req.body?.fileName })));
  // Der neue Live-Stand geht direkt an alle Geräte, sie müssen nichts nachladen.
  const announceLive = (req, { id, live, revision, full }) => {
    req.liveMessage = { type: 'live', eventId: id, live, revision, full };
    return { id, live, revision, full };
  };
  app.post('/api/events/:id/live', route(async (s, req) => {
    return announceLive(req, await s.liveControl(req.params.id, req.body));
  }));
  app.post('/api/events/:id/ready', route(async (s, req) => announceLive(req, await s.setReady(req.params.id, req.body))));
  app.post('/api/events/:id/run-times', route((s, req) => s.applyRunTimes(req.params.id, req.body)));

  // Kanalbelegung (Mischpult, Stagebox …)
  app.get('/api/patch-defaults', route((s) => s.getPatchDefaults()));
  app.put('/api/patch-defaults', route((s, req) => s.setPatchDefaults(req.body?.devices)));
  app.post('/api/events/:id/patch', route((s, req) => s.createPatch(req.params.id, { fromEventId: req.body?.fromEventId, devices: req.body?.devices }), 201));
  app.post('/api/events/:id/patch/devices', route((s, req) => s.addPatchDevice(req.params.id, req.body), 201));
  app.put('/api/events/:id/patch/devices/:deviceId', route((s, req) => s.updatePatchDevice(req.params.id, req.params.deviceId, req.body, ver(req))));
  app.delete('/api/events/:id/patch/devices/:deviceId', route((s, req) => s.deletePatchDevice(req.params.id, req.params.deviceId)));
  app.patch('/api/events/:id/patch/devices/:deviceId/:dir/:n', route((s, req) => s.setPatchChannel(req.params.id, req.params.deviceId, req.params.dir, req.params.n, req.body)));

  // Mikrofon-Belegung (wer trägt welches Mikrofon?)
  app.post('/api/events/:id/mics/rows', route((s, req) => s.addMicRows(req.params.id, req.body?.rows, { afterId: req.body?.afterId }), 201));
  app.patch('/api/events/:id/mics/rows/:rowId', route((s, req) => s.updateMicRow(req.params.id, req.params.rowId, req.body)));
  app.delete('/api/events/:id/mics/rows/:rowId', route((s, req) => s.deleteMicRow(req.params.id, req.params.rowId)));
  app.put('/api/events/:id/mics/rows/:rowId/position', route((s, req) => s.moveMicRow(req.params.id, req.params.rowId, req.body?.index)));
  app.post('/api/events/:id/mics/copy', route((s, req) => s.copyMics(req.params.id, req.body?.fromEventId, { withPeople: Boolean(req.body?.withPeople) }), 201));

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
    if (req.user.role === 'gast') throw Object.assign(new Error('Benachrichtigungen gibt es nur für Mitglieder der AG.'), { status: 403 });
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
  const fileRoutes = (base, maxBytes, add, remove) => {
    const rawUpload = express.raw({ type: () => true, limit: maxBytes });
    app.post(`${base}/:id/attachments`, (req, res, next) => {
      // Erst die Anmeldung prüfen, dann die (große) Datei annehmen.
      if (!req.user) return next(Object.assign(new Error('Bitte zuerst anmelden.'), { status: 401 }));
      if (!canEditData(req.user)) return next(Object.assign(new Error('Als Gast kannst du nur lesen, nichts ändern.'), { status: 403 }));
      return rawUpload(req, res, (err) => next(err?.type === 'entity.too.large'
        ? Object.assign(new Error(`Die Datei ist zu groß (höchstens ${maxBytes / 1024 / 1024} MB).`), { status: 413 })
        : err));
    }, route(async (s, req) => {
      const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      let name = '';
      try { name = decodeURIComponent(req.get('x-file-name') ?? ''); } catch { /* bleibt leer */ }
      const id = globalThis.crypto.randomUUID();
      await files.put(id, bytes);
      try {
        return await add(s, req.params.id, { id, name, size: bytes.length });
      } catch (err) {
        await files.delete(id);
        throw err;
      }
    }, 201));
    app.delete(`${base}/:id/attachments/:attId`, route(async (s, req) => {
      const owner = await remove(s, req.params.id, req.params.attId);
      await files.delete(req.params.attId);
      return owner;
    }));
  };
  fileRoutes('/api/articles', MAX_ATTACHMENT_BYTES, (s, id, file) => s.addArticleAttachment(id, file), (s, id, attId) => s.removeArticleAttachment(id, attId));
  fileRoutes('/api/events', MAX_EVENT_FILE_BYTES, (s, id, file) => s.addEventAttachment(id, file), (s, id, attId) => s.removeEventAttachment(id, attId));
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

  // Papierkorb (shared/trash.js): ansehen/wiederherstellen alle, die ändern
  // dürfen; endgültig löschen nur Admins. Erst dann verschwinden die Dateien.
  const dropFiles = async (res) => {
    for (const img of res.images) await images.delete(img.id);
    for (const att of res.attachments) await files.delete(att.id);
    return { removed: res.removed };
  };
  app.get('/api/trash', route((s) => s.listTrash()));
  app.post('/api/trash/:id/restore', route((s, req) => s.restoreTrash(req.params.id)));
  app.delete('/api/trash/:id', route(async (s, req) => dropFiles(await s.deleteFromTrash(req.params.id))));
  app.delete('/api/trash', route(async (s) => dropFiles(await s.deleteFromTrash())));

  // Automatische Sicherungen auf dem Server (backup/BackupService.js). Nur Admins.
  const byOf = (req) => (req.user ? { id: req.user.id, name: req.user.displayName } : null);
  app.get('/api/backups', route(async (s) => { await s.assertAdmin(); return backups.status(); }));
  app.put('/api/backups/settings', route(async (s, req) => {
    await s.setBackupSettings(req.body);
    return backups.status();
  }));
  app.post('/api/backups', route(async (s, req) => {
    await s.assertAdmin();
    return backups.create('manual', { by: byOf(req) });
  }, 201));
  app.get('/api/backups/:name/download', async (req, res, next) => {
    try {
      await req.service.assertAdmin();
      const data = await backups.readData(req.params.name);
      res.set('Content-Type', 'application/json; charset=utf-8');
      res.set('Content-Disposition', `attachment; filename="technik-ag-${req.params.name}.json"`);
      res.send(JSON.stringify(data, null, 2));
    } catch (err) { next(err); }
  });
  app.post('/api/backups/:name/restore', route(async (s, req) => {
    await s.assertAdmin();
    const data = await backups.readData(req.params.name);
    await backups.create('vor-wiederherstellen', { by: byOf(req) });
    const restoredFiles = await backups.restoreFiles(req.params.name);
    return { ...(await s.importData(data)), restoredFiles };
  }));
  app.delete('/api/backups/:name', route(async (s, req) => { await s.assertAdmin(); return backups.remove(req.params.name); }));

  // Update der Windows-EXE (nur Admins, siehe update/UpdateService.js)
  const updateRoute = (fn, status) => route(async (s, req) => {
    await s.assertAdmin();
    req.noChange = true; // an den Daten ändert sich nichts
    if (!update) {
      if (req.method === 'GET') return { supported: false };
      throw Object.assign(new Error('Dieser Server lässt sich nicht aus der App heraus aktualisieren.'), { status: 400 });
    }
    return fn(req);
  }, status);
  app.get('/api/update', updateRoute(() => update.status()));
  app.post('/api/update/check', updateRoute(() => update.check()));
  app.post('/api/update/install', updateRoute((req) => update.install({ by: byOf(req) }), 202));
  app.put('/api/update/autostart', updateRoute(async (req) => {
    if (!update.autostart) throw Object.assign(new Error('Das geht nur unter Windows.'), { status: 400 });
    await update.autostart.set(Boolean(req.body?.on));
    return update.status();
  }));

  // Sicherung & Excel
  app.get('/api/export', route((s) => s.exportData()));
  app.post('/api/import', route(async (s, req) => {
    // Vorher den aktuellen Stand sichern – falls die falsche Datei erwischt wurde.
    if (await s.hasUsers() && Array.isArray(req.body?.items)) {
      await s.assertAdmin();
      await backups.create('vor-einlesen', { by: byOf(req) });
    }
    return s.importData(req.body);
  }));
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
