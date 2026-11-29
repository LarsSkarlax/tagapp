import { promises as fs } from 'node:fs';
import path from 'node:path';
import { generateVapidKeys, sendPush } from './web-push.js';

/**
 * Push-Benachrichtigungen auf dem Server.
 *
 * Speichert in einer eigenen Datei (Standard `data/push.json`, NICHT in der
 * Sicherung, weil es Geräte-Daten sind):
 *   - das VAPID-Schlüsselpaar des Servers (wird beim ersten Start erzeugt,
 *     außer es kommt aus VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY),
 *   - die Abos der Geräte: { id, userId, endpoint, keys, userAgent, createdAt }.
 *
 * Abos gehören immer zu einem angemeldeten Benutzer. Beim Abmelden auf einem
 * Gerät wird dessen Abo entfernt, damit ein geteiltes iPad nicht weiter
 * Nachrichten für die Person davor bekommt.
 */

// Nur an echte Push-Dienste der Browser senden. Sonst könnte jemand eine
// beliebige Adresse (z. B. im Schulnetz) eintragen und der Server würde
// dort Anfragen hinschicken.
const PUSH_HOSTS = [
  'fcm.googleapis.com', 'android.googleapis.com', // Chrome, Android, Opera, Samsung
  'push.services.mozilla.com', // Firefox
  'push.apple.com', // Safari (Mac, iPhone, iPad)
  'notify.windows.com', // Edge
];
export function isPushEndpoint(endpoint) {
  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' || url.port) return false;
    return PUSH_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`));
  } catch { return false; }
}

const MAX_SUBSCRIPTIONS_PER_USER = 10;

export class PushService {
  constructor(filePath, {
    publicKey = process.env.VAPID_PUBLIC_KEY,
    privateKey = process.env.VAPID_PRIVATE_KEY,
    subject = process.env.VAPID_SUBJECT || 'mailto:technik-ag@example.com',
    allowEndpoint = isPushEndpoint,
    send = sendPush,
  } = {}) {
    this.filePath = path.resolve(filePath);
    this.envKeys = publicKey && privateKey ? { publicKey, privateKey } : null;
    this.subject = subject;
    this.allowEndpoint = allowEndpoint;
    this.send = send;
    this.data = null;
    this.queue = Promise.resolve();
  }

  async #load() {
    if (this.data) return this.data;
    let data = {};
    try { data = JSON.parse(await fs.readFile(this.filePath, 'utf8')); } catch (err) { if (err.code !== 'ENOENT') throw err; }
    data.subscriptions ??= [];
    if (this.envKeys) data.vapid = this.envKeys;
    if (!data.vapid) { data.vapid = generateVapidKeys(); this.data = data; await this.#write(); }
    this.data = data;
    return data;
  }

  async #write() {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    const { vapid, ...rest } = this.data;
    // Kommen die Schlüssel aus Umgebungsvariablen, landen sie nicht in der Datei.
    const out = this.envKeys ? rest : this.data;
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(out, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
    await fs.rename(tmp, this.filePath);
  }

  /** Änderungen nacheinander ausführen (wie JsonFileStore). */
  #change(fn) {
    const run = this.queue.then(async () => { const data = await this.#load(); const r = await fn(data); await this.#write(); return r; });
    this.queue = run.catch(() => {});
    return run;
  }

  async publicKey() { return (await this.#load()).vapid.publicKey; }

  async countFor(userId) {
    return (await this.#load()).subscriptions.filter((s) => s.userId === userId).length;
  }

  /** Wer hat auf mindestens einem Gerät Benachrichtigungen an? */
  async subscribedUserIds() {
    return new Set((await this.#load()).subscriptions.map((s) => s.userId));
  }

  /** Ist dieses Gerät für diese Person angemeldet? */
  async hasEndpoint(endpoint, userId) {
    return (await this.#load()).subscriptions.some((s) => s.endpoint === endpoint && s.userId === userId);
  }

  async subscribe(user, subscription, userAgent = '') {
    const endpoint = String(subscription?.endpoint ?? '');
    const keys = { p256dh: String(subscription?.keys?.p256dh ?? ''), auth: String(subscription?.keys?.auth ?? '') };
    if (!this.allowEndpoint(endpoint) || !keys.p256dh || !keys.auth || endpoint.length > 1000 || keys.p256dh.length > 200 || keys.auth.length > 100) {
      throw Object.assign(new Error('Dieses Gerät hat kein gültiges Push-Abo geschickt.'), { status: 400 });
    }
    return this.#change((data) => {
      // Dasselbe Gerät (gleicher Endpoint) gehört immer nur einer Person.
      data.subscriptions = data.subscriptions.filter((s) => s.endpoint !== endpoint);
      const mine = data.subscriptions.filter((s) => s.userId === user.id);
      if (mine.length >= MAX_SUBSCRIPTIONS_PER_USER) {
        const oldest = mine.sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
        data.subscriptions = data.subscriptions.filter((s) => s !== oldest);
      }
      data.subscriptions.push({
        id: globalThis.crypto.randomUUID(), userId: user.id, endpoint, keys,
        userAgent: String(userAgent).slice(0, 200), createdAt: new Date().toISOString(),
      });
      return { ok: true };
    });
  }

  async unsubscribe(endpoint) {
    return this.#change((data) => {
      const before = data.subscriptions.length;
      data.subscriptions = data.subscriptions.filter((s) => s.endpoint !== endpoint);
      return { removed: before - data.subscriptions.length };
    });
  }

  /**
   * Schickt `payload` ({ title, body, url, tag }) an alle Geräte der
   * Benutzer, die `users` durchlässt. Liefert { devices, people, sent, failed }.
   * Abgelaufene Abos werden dabei aufgeräumt.
   */
  async notify(payload, { userIds, exceptUserId, activeUserIds } = {}) {
    const { subscriptions, vapid } = await this.#load();
    const wanted = subscriptions.filter((s) => (!userIds || userIds.includes(s.userId))
      && s.userId !== exceptUserId
      && (!activeUserIds || activeUserIds.has(s.userId)));
    const results = await Promise.all(wanted.map(async (s) => {
      try {
        return { s, ...(await this.send(s, payload, { vapid, subject: this.subject, topic: payload.tag })) };
      } catch (err) {
        return { s, ok: false, error: err.message };
      }
    }));
    const gone = new Set(results.filter((r) => r.gone).map((r) => r.s.endpoint));
    if (gone.size) await this.#change((data) => { data.subscriptions = data.subscriptions.filter((s) => !gone.has(s.endpoint)); });
    const sent = results.filter((r) => r.ok);
    return {
      devices: wanted.length,
      people: new Set(sent.map((r) => r.s.userId)).size,
      sent: sent.length,
      failed: results.length - sent.length,
    };
  }
}
