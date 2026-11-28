// Speicher im Browser (IndexedDB). Funktioniert auf allen Geräten, auch
// offline und ohne Server: Mac, Windows, Android, iPad.
//
// Gleiche Schnittstelle wie der Datei-Speicher auf dem Server:
//   read(), transaction(fn)
// Dadurch kann dieselbe Fachlogik (shared/inventory.js) genutzt werden.

import { emptyData, migrate } from '../../shared/inventory.js';

const DB_NAME = 'technik-inventar';
const DB_VERSION = 3; // 2: eigener Speicher für Fotos, 3: für Datei-Anhänge
const KEY = 'main';

let dbPromise;
export function openDb() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of ['data', 'meta', 'images', 'attachments']) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function wrap(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function idbGet(storeName, key) {
  const db = await openDb();
  return wrap(db.transaction(storeName).objectStore(storeName).get(key));
}

export async function idbDelete(storeName, key) {
  const db = await openDb();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).delete(key);
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function idbSet(storeName, key, value) {
  const db = await openDb();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).put(value, key);
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// Sperre über alle offenen Tabs hinweg (falls der Browser sie kann),
// sonst nur innerhalb dieses Tabs.
let localQueue = Promise.resolve();
function exclusive(fn) {
  if (navigator.locks?.request) return navigator.locks.request(DB_NAME, fn);
  const run = localQueue.then(fn);
  localQueue = run.catch(() => {});
  return run;
}

export class LocalStore {
  constructor() {
    this.listeners = new Set();
    this.channel = 'BroadcastChannel' in globalThis ? new BroadcastChannel(DB_NAME) : null;
    // Andere Tabs/Fenster haben etwas geändert -> neu anzeigen.
    this.channel?.addEventListener('message', () => this.#notify('other'));
  }

  get kind() { return 'local'; }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  #notify(source) { for (const fn of this.listeners) fn(source); }

  async read() {
    const stored = await idbGet('data', KEY);
    // Ältere Datenstände werden beim Lesen automatisch umgewandelt.
    return stored ? migrate(stored) : emptyData();
  }

  transaction(fn) {
    return exclusive(async () => {
      const draft = await this.read();
      const result = await fn(draft);
      draft.revision = (draft.revision ?? 0) + 1;
      await idbSet('data', KEY, draft);
      this.channel?.postMessage({ revision: draft.revision });
      this.#notify('self');
      return structuredClone(result);
    });
  }
}

/** Fotos im Browser: pro Foto { full: Blob, thumb: Blob }. Nicht Teil von Sicherung/Export. */
export class LocalImages {
  put(id, { full, thumb }) { return idbSet('images', id, { full, thumb }); }
  async get(id, variant = 'full') { return (await idbGet('images', id))?.[variant] ?? null; }
  delete(id) { return idbDelete('images', id); }
}

/** Datei-Anhänge der Anleitungen im Browser: pro Anhang ein Blob. Nicht Teil von Sicherung/Export. */
export class LocalAttachments {
  put(id, blob) { return idbSet('attachments', id, blob); }
  get(id) { return idbGet('attachments', id).then((b) => b ?? null); }
  delete(id) { return idbDelete('attachments', id); }
}
