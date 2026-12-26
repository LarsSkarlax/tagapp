// Spricht mit dem (optionalen) Server. Bietet dieselben Methoden wie
// InventoryService, damit die Oberfläche nicht wissen muss, wo die Daten liegen.
//
// Echtzeit: Über /api/stream (Server-Sent Events) meldet der Server sofort,
// wenn sich etwas geändert hat oder die Regie im Live-Script weiterschaltet.
// Klappt das nicht (alter Browser, Proxy), wird wie früher alle 5 Sekunden
// nachgefragt.
//
// Es wird nur geladen, was sich geändert hat (Gegenstück: src/response-cache.js):
//   - Jede geladene Antwort bleibt mit ihrer Revision im Arbeitsspeicher. Solange
//     der Echtzeit-Kanal steht und keine neuere Revision gemeldet hat, wird
//     sie ohne Anfrage wieder benutzt.
//   - Sonst fragt das Gerät mit dem Fingerabdruck nach („kenne ich schon“).
//   - Schaltet die Regie weiter, steht der neue Stand schon in der Meldung und wird
//     direkt eingesetzt: kein Gerät lädt etwas nach.
//   - Ist der Server weg, zeigt die App den zuletzt geladenen Stand weiter.

const MAX_CACHE = 80;
/** Diese Adressen hängen nicht an der Revision der Daten. */
const NO_CACHE = /^\/(auth|system|backups|push|health|export|update)\b/;
const OFFLINE_TEXT = 'Keine Verbindung zum Server. Bitte gleich noch einmal versuchen.';

export class RemoteService {
  constructor(baseUrl = '') {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.revision = null;
    this.listeners = new Set();
    this.timer = null;
    this.stream = null;
    this.liveListeners = new Set();
    this.clockOffset = 0; // Serverzeit minus Gerätezeit (ms)
    this.token = null;
    this.cache = new Map(); // Adresse -> { revision, tag, data }
    this.missed = false; // konnte etwas nicht geladen werden, weil der Server weg war?
    this.seen = null; // letzte Revision, die der Oberfläche gemeldet wurde
    this.onUnauthorized = null; // wird aufgerufen, wenn die Anmeldung abgelaufen ist
  }

  setToken(token) { if (token !== this.token) this.cache.clear(); this.token = token; }

  get kind() { return 'server'; }

  /**
   * Gibt es unter dieser Adresse einen Server?
   *   'ja'    er antwortet
   *   'nein'  hier liegt nur die App ohne Server (z. B. GitHub Pages)
   *   'weg'   nicht erreichbar (WLAN weg, Server aus oder startet gerade neu)
   */
  static async probe(baseUrl = '', { timeoutMs = 6000 } = {}) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeoutMs);
    try {
      const res = await fetch(`${baseUrl}/api/health`, { cache: 'no-store', signal: abort.signal });
      if (res.status >= 500) return 'weg'; // der Proxy davor meldet: dahinter antwortet niemand
      return res.ok && (await res.json().catch(() => ({}))).mode === 'server' ? 'ja' : 'nein';
    } catch { return 'weg'; } finally { clearTimeout(timer); }
  }

  /** GET mit Gedächtnis. Liefert immer eine eigene Kopie, die Ansichten dürfen sie verändern. */
  async #get(path) {
    if (NO_CACHE.test(path)) return this.#call('GET', path);
    const old = this.cache.get(path);
    if (old && this.connected && old.revision === this.revision) return structuredClone(old.data);
    const token = this.token;
    let headers = {};
    if (old) headers = path === '/events' ? { 'X-Kenne-Revision': String(old.revision) } : { 'X-Kenne-Stand': old.tag };
    let res;
    try {
      // Im WLAN-Loch hängen Anfragen lange. Gibt es einen alten Stand, nur kurz darauf warten.
      res = await this.#call('GET', path, undefined, { headers, raw: true, timeoutMs: old && !this.connected ? 5000 : 0 });
    } catch (err) {
      if (err.offline) this.missed = true;
      if (err.offline && old) return structuredClone(old.data);
      throw err;
    }
    let { data } = res;
    if (old && res.unchanged) data = old.data;
    else if (old && data?.aenderungen) {
      const byId = new Map([...old.data, ...data.aenderungen.geaendert].map((e) => [e.id, e]));
      data = data.aenderungen.reihenfolge.map((id) => byId.get(id));
      // Darf nicht vorkommen. Falls doch: lieber alles neu holen als eine Lücke zeigen.
      if (data.some((e) => !e)) { this.cache.delete(path); return this.#get(path); }
    }
    // Inzwischen kann die Regie weitergeschaltet haben: dann ist der Eintrag im Gedächtnis neuer.
    const now = this.cache.get(path);
    if (token === this.token && !(now && now !== old && now.revision > res.revision)) {
      this.cache.delete(path); // ans Ende, damit Altes zuerst herausfällt
      this.cache.set(path, { revision: res.revision, tag: res.tag, data });
      if (this.cache.size > MAX_CACHE) this.cache.delete(this.cache.keys().next().value);
    }
    return structuredClone(data);
  }

  /**
   * Die Regie hat geschaltet: neuen Live-Stand direkt einsetzen. Geht nur bei
   * Einträgen, die genau eine Revision älter sind, sonst fehlt etwas dazwischen.
   * `full`: Es hat sich mehr geändert (Show gestartet, beendet) – die
   * Veranstaltung und der Verlauf werden dann nachgeladen.
   */
  #applyLive({ revision, eventId, live, full }) {
    if (!revision) return;
    for (const [path, entry] of this.cache) {
      if (entry.revision !== revision - 1) continue;
      if (path === '/events' || path === `/events/${eventId}`) {
        if (full) continue;
        const patch = (e) => (e.id === eventId ? { ...e, live } : e);
        this.cache.set(path, { revision, tag: '', data: Array.isArray(entry.data) ? entry.data.map(patch) : patch(entry.data) });
      } else if (!full || !path.startsWith('/history')) entry.revision = revision;
    }
  }

  async #call(method, path, body, { file, fileName, headers = {}, raw = false, onOk, timeoutMs = 0 } = {}) {
    const abort = new AbortController();
    const timer = timeoutMs ? setTimeout(() => abort.abort(), timeoutMs) : null;
    const res = await fetch(`${this.baseUrl}/api${path}`, {
      method,
      headers: {
        // Dateien gehen als rohe Bytes raus, alles andere als JSON.
        ...(file ? { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(fileName) }
          : body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        ...headers,
      },
      body: file ?? (body !== undefined ? JSON.stringify(body) : undefined),
      cache: 'no-store',
      signal: abort.signal,
    }).finally(() => clearTimeout(timer)).catch(() => {
      throw Object.assign(new Error(OFFLINE_TEXT), { offline: true });
    });
    const rev = res.headers.get('X-Revision');
    const revision = rev === null ? null : Number(rev);
    // Nie rückwärts: Eine langsame Antwort kann älter sein als die letzte Meldung.
    if (revision !== null) {
      this.revision = Math.max(this.revision ?? 0, revision);
      // Eigene Änderung: Die Meldung dazu muss nicht noch einmal neu zeichnen. Fehlt etwas
      // dazwischen, hat jemand anderes auch etwas geändert, dann kommt sie durch.
      if (this.seen === null || (method !== 'GET' && revision === this.seen + 1)) this.seen = revision;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error ?? `Fehler ${res.status}`);
      err.status = res.status;
      err.offline = [502, 503, 504].includes(res.status); // der Proxy erreicht den Server nicht
      err.current = data.current;
      if (res.status === 401 && this.token && !path.startsWith('/auth/')) this.onUnauthorized?.();
      throw err;
    }
    if (method !== 'GET' && !path.startsWith('/auth/') && !path.startsWith('/push/') && !path.startsWith('/update')) { onOk?.(data); this.#notify('self'); }
    if (raw) return { data, revision, tag: res.headers.get('X-Stand') ?? '', unchanged: res.headers.has('X-Unveraendert') };
    return data;
  }

  onChange(fn) {
    this.listeners.add(fn);
    this.#connect();
    return () => this.listeners.delete(fn);
  }
  #notify(source) { for (const fn of this.listeners) fn(source); }

  /** Nachrichten zum Live-Script: fn({ type: 'live', eventId, live } | { type: 'resync' }) */
  onLive(fn) {
    this.liveListeners.add(fn);
    this.#connect();
    return () => this.liveListeners.delete(fn);
  }
  #notifyLive(msg) { for (const fn of this.liveListeners) fn(msg); }

  /** Uhrzeit des Servers (ms) – damit alle Geräte dieselbe Cue-Zeit zeigen. */
  serverNow() { return Date.now() + this.clockOffset; }

  /** Ist die Echtzeit-Verbindung gerade da? */
  get connected() { return this.stream?.readyState === 1; }

  #connect() {
    if (this.stream || this.timer) return;
    if (typeof EventSource === 'undefined') { this.#startPolling(); return; }
    const es = new EventSource(`${this.baseUrl}/api/stream`);
    this.stream = es;
    es.onopen = () => this.#stopPolling();
    // Der Browser verbindet sich selbst neu. Bis dahin wird abgefragt.
    es.onerror = () => this.#startPolling();
    es.onmessage = (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      if (msg.now) this.clockOffset = Date.parse(msg.now) - Date.now();
      const before = this.seen;
      if (msg.type === 'hello') {
        // Kleinere Revision als bekannt: Auf dem Server liegt ein älterer Datenstand.
        if (msg.revision < this.revision) this.cache.clear();
        this.revision = msg.revision;
        this.seen = msg.revision;
        // (Neu) verbunden: Was in der Zwischenzeit passiert ist, nachholen.
        // Auch wenn sich nichts geändert hat, aber eine Seite nicht laden konnte.
        if ((before !== null && before !== msg.revision) || this.missed) { this.missed = false; this.#notify('other'); }
        this.#notifyLive({ type: 'resync' });
        return;
      }
      if (msg.revision !== undefined) {
        this.revision = Math.max(this.revision ?? 0, msg.revision);
        this.seen = Math.max(before ?? 0, msg.revision);
      }
      if (msg.type === 'live') {
        this.#applyLive(msg);
        this.#notifyLive(msg);
      } else if (msg.type === 'change' && before !== this.seen) {
        this.#notify('other');
      }
    };
  }

  // Ersatz, falls die Echtzeit-Verbindung nicht geht: alle 5 Sekunden nachsehen.
  #startPolling() {
    if (this.timer) return;
    this.timer = setInterval(async () => {
      if (document.hidden || this.connected) return;
      try {
        const before = this.seen;
        const res = await fetch(`${this.baseUrl}/api/revision`, { cache: 'no-store', headers: this.token ? { Authorization: `Bearer ${this.token}` } : {} });
        if (!res.ok) return; // z. B. abgemeldet
        const { revision } = await res.json();
        this.revision = revision;
        this.seen = revision;
        if (before !== null && revision !== before) { this.#notify('other'); this.#notifyLive({ type: 'resync' }); }
      } catch { /* offline – beim nächsten Mal wieder versuchen */ }
    }, 5000);
  }
  #stopPolling() { clearInterval(this.timer); this.timer = null; }

  /** Nach dem An- oder Abmelden den Echtzeit-Kanal neu aufbauen (er hängt am Cookie). */
  reconnect() {
    this.stream?.close();
    this.stream = null;
    this.#stopPolling();
    if (this.listeners.size || this.liveListeners.size) this.#connect();
  }

  // Anmeldung & Benutzer
  /** -> { hasUsers, user, loginRequired, setupCode } */
  authStatus() { return this.#get('/auth/status'); }
  async hasUsers() { return (await this.#call('GET', '/auth/status')).hasUsers; }
  async userForToken() { return (await this.#call('GET', '/auth/status')).user; }
  setupFirstAdmin(input) { return this.#call('POST', '/auth/setup', input); }
  login(username, password) { return this.#call('POST', '/auth/login', { username, password }); }
  logout() { return this.#call('POST', '/auth/logout', {}); }
  listUsers() { return this.#get('/users'); }
  createUser(input) { return this.#call('POST', '/users', input); }
  updateUser(id, input, version) { return this.#call('PUT', `/users/${id}`, { ...input, version }); }

  listHistory({ entityId, limit, before } = {}) {
    const q = new URLSearchParams(Object.entries({ entityId, limit, before }).filter(([, v]) => v !== undefined && v !== null));
    return this.#get(`/history?${q}`);
  }

  listLocations() { return this.#get('/locations'); }
  createLocation(input) { return this.#call('POST', '/locations', input); }
  updateLocation(id, input, version) { return this.#call('PUT', `/locations/${id}`, { ...input, version }); }
  deleteLocation(id, version) { return this.#call('DELETE', `/locations/${id}?version=${encodeURIComponent(version ?? '')}`); }

  listItems() { return this.#get('/items'); }
  /** Zustand des Servers für Einstellungen › Systemstatus. */
  systemInfo() { return this.#get('/system'); }
  getItem(id) { return this.#get(`/items/${id}`); }
  createItem(input) { return this.#call('POST', '/items', input); }
  updateItem(id, input, version) { return this.#call('PUT', `/items/${id}`, { ...input, version }); }
  deleteItem(id, version) { return this.#call('DELETE', `/items/${id}?version=${encodeURIComponent(version ?? '')}`); }
  adjustStock(id, input) { return this.#call('POST', `/items/${id}/stock`, input); }
  addToSet(setId, itemIds) { return this.#call('POST', `/items/${setId}/contents`, { itemIds }); }

  listEvents() { return this.#get('/events'); }
  getEvent(id) { return this.#get(`/events/${id}`); }
  createEvent(input) { return this.#call('POST', '/events', input); }
  updateEvent(id, input, version) { return this.#call('PUT', `/events/${id}`, { ...input, version }); }
  deleteEvent(id) { return this.#call('DELETE', `/events/${id}`); }
  setEventItems(id, itemIds, version) { return this.#call('PUT', `/events/${id}/items`, { itemIds, version }); }
  updateEventItem(eventId, itemId, patch) { return this.#call('PATCH', `/events/${eventId}/items/${itemId}`, patch); }
  checkEventSet(eventId, setId) { return this.#call('POST', `/events/${eventId}/sets/${setId}/check`, {}); }
  completeReturnCheck(eventId, options) { return this.#call('POST', `/events/${eventId}/return-check/complete`, options); }
  reopenReturnCheck(eventId) { return this.#call('POST', `/events/${eventId}/return-check/reopen`, {}); }

  // Team-Besetzung und Benachrichtigungen
  joinShift(eventId, shiftId, { userId } = {}) { return this.#call('POST', `/events/${eventId}/shifts/${shiftId}/join`, { userId }); }
  leaveShift(eventId, shiftId, { userId } = {}) { return this.#call('POST', `/events/${eventId}/shifts/${shiftId}/leave`, { userId }); }
  notifyEvent(eventId, { reminder = false } = {}) { return this.#call('POST', `/events/${eventId}/notify`, { reminder }); }
  pushKey() { return this.#get('/push/key'); }
  pushStatus(endpoint) { return this.#call('POST', '/push/status', { endpoint }); }
  pushSubscribe(subscription) { return this.#call('POST', '/push/subscribe', { subscription }); }
  pushUnsubscribe(endpoint) { return this.#call('POST', '/push/unsubscribe', { endpoint }); }
  pushTest() { return this.#call('POST', '/push/test', {}); }

  // Live-Script
  addCue(eventId, input, { afterId } = {}) { return this.#call('POST', `/events/${eventId}/cues`, { ...input, afterId }); }
  updateCue(eventId, cueId, input, version) { return this.#call('PUT', `/events/${eventId}/cues/${cueId}`, { ...input, version }); }
  deleteCue(eventId, cueId) { return this.#call('DELETE', `/events/${eventId}/cues/${cueId}`); }
  moveCue(eventId, cueId, to) { return this.#call('POST', `/events/${eventId}/cues/${cueId}/move`, to && typeof to === 'object' ? to : { toIndex: to }); }
  duplicateCue(eventId, cueId) { return this.#call('POST', `/events/${eventId}/cues/${cueId}/duplicate`, {}); }
  copyScript(eventId, fromEventId) { return this.#call('POST', `/events/${eventId}/script/copy`, { fromEventId }); }
  exportScript(eventId) { return this.#get(`/events/${eventId}/script/export`); }
  importScript(eventId, ablauf, { mode, fileName } = {}) { return this.#call('POST', `/events/${eventId}/script/import`, { ablauf, mode, fileName }); }
  liveControl(eventId, input) {
    return this.#call('POST', `/events/${eventId}/live`, input, { onOk: (r) => this.#applyLive({ ...r, eventId }) });
  }
  setReady(eventId, input) {
    return this.#call('POST', `/events/${eventId}/ready`, input, { onOk: (r) => this.#applyLive({ ...r, eventId }) });
  }
  applyRunTimes(eventId, input) { return this.#call('POST', `/events/${eventId}/run-times`, input); }

  // Kanalbelegung
  getPatchDefaults() { return this.#get('/patch-defaults'); }
  setPatchDefaults(devices) { return this.#call('PUT', '/patch-defaults', { devices }); }
  createPatch(eventId, { fromEventId, devices } = {}) { return this.#call('POST', `/events/${eventId}/patch`, { fromEventId, devices }); }
  addPatchDevice(eventId, input) { return this.#call('POST', `/events/${eventId}/patch/devices`, input); }
  updatePatchDevice(eventId, deviceId, input, version) { return this.#call('PUT', `/events/${eventId}/patch/devices/${deviceId}`, { ...input, version }); }
  deletePatchDevice(eventId, deviceId) { return this.#call('DELETE', `/events/${eventId}/patch/devices/${deviceId}`); }
  setPatchChannel(eventId, deviceId, dir, n, input) { return this.#call('PATCH', `/events/${eventId}/patch/devices/${deviceId}/${dir}/${n}`, input); }

  addMicRows(eventId, rows, { afterId } = {}) { return this.#call('POST', `/events/${eventId}/mics/rows`, { rows, afterId }); }
  updateMicRow(eventId, rowId, input) { return this.#call('PATCH', `/events/${eventId}/mics/rows/${rowId}`, input); }
  deleteMicRow(eventId, rowId) { return this.#call('DELETE', `/events/${eventId}/mics/rows/${rowId}`); }
  moveMicRow(eventId, rowId, index) { return this.#call('PUT', `/events/${eventId}/mics/rows/${rowId}/position`, { index }); }
  copyMics(eventId, fromEventId, { withPeople = false } = {}) { return this.#call('POST', `/events/${eventId}/mics/copy`, { fromEventId, withPeople }); }

  listVenues() { return this.#get('/venues'); }
  getVenue(id) { return this.#get(`/venues/${id}`); }
  createVenue(input) { return this.#call('POST', '/venues', input); }
  updateVenue(id, input, version) { return this.#call('PUT', `/venues/${id}`, { ...input, version }); }
  deleteVenue(id) { return this.#call('DELETE', `/venues/${id}`); }
  getStageTypes() { return this.#get('/stage-types'); }
  setStageTypes(types) { return this.#call('PUT', '/stage-types', { types }); }
  createStagePlan(eventId, input) { return this.#call('POST', `/events/${eventId}/stage`, input); }
  updateStagePlan(eventId, planId, input, version) { return this.#call('PUT', `/events/${eventId}/stage/${planId}`, { ...input, version }); }
  deleteStagePlan(eventId, planId) { return this.#call('DELETE', `/events/${eventId}/stage/${planId}`); }
  addStageElement(where, input) { return this.#call('POST', boardPath(where), input); }
  addStageElements(where, elements) { return this.#call('POST', boardPath(where), { elements }); }
  updateStageElement(where, id, input) { return this.#call('PATCH', `${boardPath(where)}/${id}`, input); }
  updateStageElements(where, changes) { return this.#call('PATCH', boardPath(where), { changes }); }
  deleteStageElements(where, ids) { return this.#call('POST', `${boardPath(where)}/delete`, { ids }); }
  arrangeStageElement(where, id, to) { return this.#call('POST', `${boardPath(where)}/${id}/arrange`, { to }); }

  listArticles() { return this.#get('/articles'); }
  getArticle(id) { return this.#get(`/articles/${id}`); }
  createArticle(input) { return this.#call('POST', '/articles', input); }
  updateArticle(id, input, version) { return this.#call('PUT', `/articles/${id}`, { ...input, version }); }
  deleteArticle(id, version) { return this.#call('DELETE', `/articles/${id}?version=${encodeURIComponent(version ?? '')}`); }
  restoreGuide() { return this.#call('POST', '/articles/restore-guide', {}); }

  // Datei-Anhänge: die Datei selbst wird hochgeladen, der Server speichert sie.
  uploadArticleAttachment(articleId, file) { return this.#call('POST', `/articles/${articleId}/attachments`, undefined, { file, fileName: file.name }); }
  removeArticleAttachment(articleId, attachmentId) { return this.#call('DELETE', `/articles/${articleId}/attachments/${attachmentId}`); }
  uploadEventAttachment(eventId, file) { return this.#call('POST', `/events/${eventId}/attachments`, undefined, { file, fileName: file.name }); }
  removeEventAttachment(eventId, attachmentId) { return this.#call('DELETE', `/events/${eventId}/attachments/${attachmentId}`); }
  attachmentUrl(att, { download = false } = {}) {
    return `${this.baseUrl}/api/attachments/${att.id}/${encodeURIComponent(att.name)}${download ? '?download' : ''}`;
  }

  // Fotos: werden als JPEG (Daten-URL) hochgeladen und vom Server als Dateien gespeichert.
  async uploadItemImage(itemId, { full, thumb, width, height }) {
    const [fullUrl, thumbUrl] = await Promise.all([blobToDataUrl(full), blobToDataUrl(thumb)]);
    return this.#call('POST', `/items/${itemId}/images`, { full: fullUrl, thumb: thumbUrl, width, height });
  }
  removeItemImage(itemId, imageId) { return this.#call('DELETE', `/items/${itemId}/images/${imageId}`); }
  imageUrl(imageId, variant = 'full') { return `${this.baseUrl}/api/images/${imageId}${variant === 'thumb' ? '?v=thumb' : ''}`; }

  exportData() { return this.#get('/export'); }
  importData(data) { return this.#call('POST', '/import', data); }

  // Papierkorb (abgelaufene Einträge räumt der Server selbst weg)
  listTrash() { return this.#get('/trash'); }
  restoreTrash(id) { return this.#call('POST', `/trash/${encodeURIComponent(id)}/restore`, {}); }
  deleteFromTrash(id = null) { return this.#call('DELETE', id ? `/trash/${encodeURIComponent(id)}` : '/trash'); }
  async purgeExpiredTrash() { return { removed: 0, images: [], attachments: [] }; }

  // Update des Servers (nur Windows-EXE, nur Admins)
  updateStatus() { return this.#call('GET', '/update'); }
  checkUpdate() { return this.#call('POST', '/update/check', {}); }
  installUpdate() { return this.#call('POST', '/update/install', {}); }
  setAutostart(on) { return this.#call('PUT', '/update/autostart', { on }); }

  // Automatische Sicherungen (nur mit Server, nur Admins)
  backupStatus() { return this.#get('/backups'); }
  setBackupSettings(settings) { return this.#call('PUT', '/backups/settings', settings); }
  createBackup() { return this.#call('POST', '/backups', {}); }
  restoreBackup(name) { return this.#call('POST', `/backups/${encodeURIComponent(name)}/restore`, {}); }
  deleteBackup(name) { return this.#call('DELETE', `/backups/${encodeURIComponent(name)}`); }
  backupDownloadUrl(name) { return `${this.baseUrl}/api/backups/${encodeURIComponent(name)}/download`; }
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** Ort ({ venueId }) oder Bühnenplan ({ eventId, planId }) als API-Pfad. */
function boardPath(where) {
  return where.venueId ? `/venues/${where.venueId}/elements` : `/events/${where.eventId}/stage/${where.planId}/elements`;
}
