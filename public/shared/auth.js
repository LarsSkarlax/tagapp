// Passwörter und Anmelde-Tokens. Läuft im Browser und in Node.js (Web Crypto).
//
// Passwörter werden nie im Klartext gespeichert, sondern mit PBKDF2 (SHA-256,
// vielen Durchläufen und zufälligem Salz) "gehasht". Anmelde-Tokens werden
// ebenfalls nur als Hash abgelegt.

// OWASP-Empfehlung für PBKDF2-SHA256 (2023). Ältere Hashes (150.000) werden
// beim nächsten Anmelden automatisch erneuert (needsRehash).
const ITERATIONS = 600_000;
const enc = new TextEncoder();
const subtle = () => globalThis.crypto.subtle;

const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (hex) => new Uint8Array(hex.match(/../g).map((h) => parseInt(h, 16)));

export function randomHex(bytes = 32) {
  return toHex(globalThis.crypto.getRandomValues(new Uint8Array(bytes)));
}

async function pbkdf2(password, saltHex, iterations) {
  const key = await subtle().importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle().deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations }, key, 256);
  return toHex(bits);
}

/** -> { salt, hash, iterations } zum Speichern beim Benutzer */
export async function hashPassword(password) {
  const salt = randomHex(16);
  return { salt, hash: await pbkdf2(password, salt, ITERATIONS), iterations: ITERATIONS };
}

export async function verifyPassword(password, stored) {
  if (!stored?.salt || !stored?.hash) return false;
  const hash = await pbkdf2(password, stored.salt, stored.iterations ?? ITERATIONS);
  // Vergleich in konstanter Zeit
  let diff = hash.length ^ stored.hash.length;
  for (let i = 0; i < hash.length && i < stored.hash.length; i++) diff |= hash.charCodeAt(i) ^ stored.hash.charCodeAt(i);
  return diff === 0;
}

/** Wurde dieses Passwort mit weniger Durchläufen gespeichert als heute üblich? */
export function needsRehash(stored) {
  return Boolean(stored?.salt) && (stored.iterations ?? 150_000) < ITERATIONS;
}

export async function sha256(text) {
  return toHex(await subtle().digest('SHA-256', enc.encode(text)));
}
