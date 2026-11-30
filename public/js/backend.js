// Wählt aus, wo die Daten liegen:
//   "local"  – nur auf diesem Gerät (Browser-Speicher, optional mit Datei)
//   "server" – auf dem gemeinsamen Server, alle Geräte sehen dasselbe
//   "auto"   – Server, wenn die App von einem Server geladen wurde, sonst lokal
//
// Die Oberfläche bekommt in beiden Fällen ein Objekt mit denselben Methoden.
// Außerdem merkt sich diese Datei, wer auf diesem Gerät angemeldet ist.

import { InventoryService } from '../shared/inventory.js';
import { LocalStore } from './storage/local-store.js';
import { RemoteService } from './storage/remote-service.js';
import { createImageApi } from './images.js';
import { createAttachmentApi } from './attachments.js';
import { createPushApi } from './push.js';

const MODE_KEY = 'technik-inventar:storageMode';
const TOKEN_KEY = 'technik-inventar:token';

const storage = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* egal */ } },
};

export const getStorageMode = () => storage.get(MODE_KEY) ?? 'auto';
export const setStorageMode = (mode) => storage.set(MODE_KEY, mode);

export async function createBackend() {
  const mode = getStorageMode();
  // loginRequired: Ohne Anmeldung ist nichts zu sehen (Server im Internet).
  // setupCode: Für den ersten Admin braucht es den Code aus dem Server-Protokoll.
  const session = { user: null, token: storage.get(TOKEN_KEY), hasUsers: false, loginRequired: false, setupCode: false };
  let backend;

  if (mode !== 'local' && (await RemoteService.isAvailable())) {
    const service = new RemoteService();
    service.setToken(session.token);
    backend = { kind: 'server', service, onChange: (fn) => service.onChange(fn) };
  } else {
    const store = new LocalStore();
    // Lokal ist die Anmeldung eine Sperre in der Oberfläche: Wer Zugriff auf
    // das Gerät und die Entwicklerwerkzeuge hat, kommt trotzdem an die Daten.
    const service = new InventoryService(store, { actor: () => session.user });
    backend = { kind: 'local', service, store, onChange: (fn) => store.onChange(fn), serverWanted: mode === 'server' };
  }

  // Live-Script: Mit Server kommen die Klicks der Regie über den Echtzeit-Kanal.
  // Ohne Server laufen sie über die normalen Änderungs-Meldungen (andere Tabs).
  backend.onLive = (fn) => backend.service.onLive?.(fn) ?? (() => {});
  backend.serverNow = () => backend.service.serverNow?.() ?? Date.now();
  backend.isConnected = () => (backend.kind === 'server' ? backend.service.connected : true);

  backend.session = session;
  backend.images = createImageApi(backend);
  backend.attachments = createAttachmentApi(backend);
  backend.push = createPushApi(backend);

  backend.refreshSession = async () => {
    if (backend.service.authStatus) {
      const st = await backend.service.authStatus();
      Object.assign(session, { hasUsers: st.hasUsers, user: session.token ? st.user : null, loginRequired: Boolean(st.loginRequired), setupCode: Boolean(st.setupCode) });
    } else {
      session.hasUsers = await backend.service.hasUsers();
      session.user = session.token ? await backend.service.userForToken(session.token).catch(() => null) : null;
    }
    if (!session.user && session.token) backend.setToken(null);
    return session;
  };

  backend.setToken = (token) => {
    session.token = token;
    storage.set(TOKEN_KEY, token);
    backend.service.setToken?.(token);
  };

  backend.login = async (username, password) => {
    const { token, user } = await backend.service.login(username, password);
    backend.setToken(token);
    session.user = user;
    session.hasUsers = true;
    backend.service.reconnect?.();
    return user;
  };

  backend.setupFirstAdmin = async (input) => {
    const { token, user } = await backend.service.setupFirstAdmin(input);
    backend.setToken(token);
    session.user = user;
    session.hasUsers = true;
    session.setupCode = false;
    backend.service.reconnect?.();
    return user;
  };

  backend.logout = async () => {
    // Ein geteiltes iPad soll danach keine Nachrichten für diese Person mehr bekommen.
    await backend.push.disable().catch(() => {});
    await backend.service.logout(session.token).catch(() => {});
    backend.setToken(null);
    session.user = null;
    backend.service.reconnect?.();
  };

  await backend.refreshSession();
  return backend;
}
