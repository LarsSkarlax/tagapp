import { createHash } from 'node:crypto';
import { gzip } from 'node:zlib';
import { promisify } from 'node:util';

/**
 * Nur schicken, was ein Gerät noch nicht hat (Gegenstück: remote-service.js).
 *
 * 1. Jede GET-Antwort trägt einen Fingerabdruck (`X-Stand`). Schickt ein Gerät
 *    ihn beim nächsten Mal mit (`X-Kenne-Stand`) und hat sich nichts geändert,
 *    kommt nur `X-Unveraendert: 1` zurück.
 * 2. Die Liste der Veranstaltungen enthält alle Textbücher und wird schnell groß.
 *    Dafür merkt sich EventDelta, seit welcher Revision jede Veranstaltung so
 *    aussieht, und schickt nur die geänderten.
 * 3. Größere Antworten werden komprimiert, das hilft bei schwachem WLAN.
 *
 * Eigene Header statt ETag, weil der Browser-Cache sonst mitreden würde.
 */

const gz = promisify(gzip);
const GZIP_FROM = 2048; // Bytes
const fingerprint = (text) => createHash('sha1').update(text).digest('base64url').slice(0, 16);

/** Antwort auf eine GET-Anfrage: unverändert, komprimiert oder normal. */
export async function sendJson(req, res, body) {
  const json = JSON.stringify(body);
  const tag = fingerprint(json);
  res.set('X-Stand', tag);
  res.type('application/json');
  if (req.get('X-Kenne-Stand') === tag) {
    res.set('X-Unveraendert', '1');
    return res.send('{}');
  }
  if (json.length > GZIP_FROM && /\bgzip\b/.test(req.get('accept-encoding') ?? '')) {
    res.set('Content-Encoding', 'gzip');
    res.vary('Accept-Encoding');
    return res.send(await gz(json, { level: 4 }));
  }
  return res.send(json);
}

export class EventDelta {
  constructor() {
    this.start = null; // erste Revision, über die wir Bescheid wissen
    this.revision = null;
    this.known = new Map(); // id -> { hash, since }
  }

  #update(events, revision) {
    if (this.revision === revision) return;
    this.start ??= revision;
    const next = new Map();
    for (const e of events) {
      const hash = fingerprint(JSON.stringify(e));
      const old = this.known.get(e.id);
      next.set(e.id, old?.hash === hash ? old : { hash, since: revision });
    }
    this.known = next;
    this.revision = revision;
  }

  /** Kennt das Gerät den Stand `from`? Dann nur die Änderungen seitdem, sonst null (= alles schicken). */
  changes({ events, revision }, from) {
    // Zwei Anfragen können sich überholen: Für einen älteren Stand lieber alles schicken.
    if (this.revision !== null && revision < this.revision) return null;
    this.#update(events, revision);
    if (!Number.isInteger(from) || from < this.start || from > revision) return null;
    return { reihenfolge: events.map((e) => e.id), geaendert: events.filter((e) => this.known.get(e.id).since > from) };
  }
}
