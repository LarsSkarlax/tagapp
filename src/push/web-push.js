/**
 * Web Push ohne fremde Bibliothek (nur node:crypto).
 *
 * - Verschlüsselung der Nachricht nach RFC 8291 („aes128gcm“, RFC 8188):
 *   Nur das Gerät, das sich angemeldet hat, kann den Inhalt lesen – der
 *   Push-Dienst von Google/Apple/Mozilla sieht ihn nicht.
 * - Absender-Nachweis nach RFC 8292 (VAPID): ein kurzes, mit dem
 *   privaten Schlüssel des Servers signiertes JWT.
 *
 * Ein Abo (vom Browser, `PushSubscription.toJSON()`):
 *   { endpoint: 'https://…', keys: { p256dh: '<base64url>', auth: '<base64url>' } }
 */
import crypto from 'node:crypto';

export const b64u = {
  encode: (buf) => Buffer.from(buf).toString('base64url'),
  decode: (str) => Buffer.from(String(str), 'base64url'),
};

function hmac(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

/** Neues VAPID-Schlüsselpaar (P-256). Beides base64url, öffentlich = 65 Bytes „roh“. */
export function generateVapidKeys() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' });
  const raw = Buffer.concat([Buffer.from([4]), b64u.decode(jwk.x), b64u.decode(jwk.y)]);
  return { publicKey: b64u.encode(raw), privateKey: privateKey.export({ format: 'jwk' }).d };
}

function vapidPrivateKey({ publicKey, privateKey }) {
  const raw = b64u.decode(publicKey);
  if (raw.length !== 65 || raw[0] !== 4) throw new Error('Ungültiger VAPID-Schlüssel.');
  return crypto.createPrivateKey({
    format: 'jwk',
    key: { kty: 'EC', crv: 'P-256', d: privateKey, x: b64u.encode(raw.subarray(1, 33)), y: b64u.encode(raw.subarray(33)) },
  });
}

/** Authorization-Header für einen Push-Dienst (RFC 8292). */
export function vapidAuthorization(endpoint, keys, subject, { now = Date.now(), ttlSeconds = 12 * 3600 } = {}) {
  const header = b64u.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64u.encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(now / 1000) + ttlSeconds,
    sub: subject,
  }));
  const unsigned = `${header}.${claims}`;
  const signature = crypto.sign('sha256', Buffer.from(unsigned), { key: vapidPrivateKey(keys), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${unsigned}.${b64u.encode(signature)}, k=${keys.publicKey}`;
}

/**
 * Verschlüsselt `payload` für ein Abo (RFC 8291). `salt` und `serverKeys`
 * nur für Tests vorgeben – sonst werden sie jedes Mal neu erzeugt.
 */
export function encryptPayload(payload, subscription, { salt = crypto.randomBytes(16), serverKeys } = {}) {
  const uaPublic = b64u.decode(subscription?.keys?.p256dh ?? '');
  const authSecret = b64u.decode(subscription?.keys?.auth ?? '');
  if (uaPublic.length !== 65 || authSecret.length < 16) throw new Error('Ungültiges Push-Abo (Schlüssel fehlen).');

  const ecdh = crypto.createECDH('prime256v1');
  if (serverKeys) ecdh.setPrivateKey(b64u.decode(serverKeys.privateKey));
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);

  // Schlüssel ableiten (HKDF mit SHA-256, jeweils nur ein Block).
  const prkKey = hmac(authSecret, shared);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic, Buffer.from([1])]);
  const ikm = hmac(prkKey, keyInfo);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12);

  // Ein einziger Datensatz: Inhalt + Trennzeichen 0x02 („letzter Datensatz“).
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);

  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, body]);
}

/**
 * Schickt eine Nachricht an ein Abo. Liefert { ok, status, gone }.
 * `gone` = das Abo gibt es nicht mehr (Gerät abgemeldet, App gelöscht) und
 * sollte entfernt werden.
 */
export async function sendPush(subscription, payload, { vapid, subject, ttl = 24 * 3600, urgency = 'normal', topic, fetchImpl = fetch } = {}) {
  const body = encryptPayload(typeof payload === 'string' ? payload : JSON.stringify(payload), subscription);
  const headers = {
    'Content-Type': 'application/octet-stream',
    'Content-Encoding': 'aes128gcm',
    TTL: String(ttl),
    Urgency: urgency,
    Authorization: vapidAuthorization(subscription.endpoint, vapid, subject),
  };
  // Topic: Eine neuere Nachricht mit demselben Topic ersetzt eine noch nicht zugestellte.
  if (topic) headers.Topic = topic.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
  const res = await fetchImpl(subscription.endpoint, { method: 'POST', headers, body });
  return { ok: res.status >= 200 && res.status < 300, status: res.status, gone: res.status === 404 || res.status === 410 };
}
