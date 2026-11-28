// Wählt aus, wo die Daten liegen:
//   "local"  – nur auf diesem Gerät (Browser-Speicher, optional mit Datei)
//   "server" – auf dem gemeinsamen Server, alle Geräte sehen dasselbe
//   "auto"   – Server, wenn die App von einem Server geladen wurde, sonst lokal
//
// Die Oberfläche bekommt in beiden Fällen ein Objekt mit denselben Methoden.

import { InventoryService } from '../shared/inventory.js';
import { LocalStore } from './storage/local-store.js';
import { RemoteService } from './storage/remote-service.js';

const KEY = 'technik-inventar:storageMode';

export function getStorageMode() {
  try { return localStorage.getItem(KEY) ?? 'auto'; } catch { return 'auto'; }
}
export function setStorageMode(mode) {
  try { localStorage.setItem(KEY, mode); } catch { /* egal */ }
}

export async function createBackend() {
  const mode = getStorageMode();
  if (mode !== 'local' && (await RemoteService.isAvailable())) {
    const service = new RemoteService();
    return { kind: 'server', service, onChange: (fn) => service.onChange(fn) };
  }
  const store = new LocalStore();
  const service = new InventoryService(store);
  return { kind: 'local', service, store, onChange: (fn) => store.onChange(fn), serverWanted: mode === 'server' };
}
