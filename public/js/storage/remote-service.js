// Spricht mit dem (optionalen) Server. Bietet dieselben Methoden wie
// InventoryService, damit die Oberfläche nicht wissen muss, wo die Daten liegen.
//
// Echtzeit: Über /api/stream (Server-Sent Events) meldet der Server sofort,
// wenn sich etwas geändert hat oder die Regie im Live-Script weiterschaltet.
// Klappt das nicht (alter Browser, Proxy), wird wie früher alle 5 Sekunden
// nachgefragt.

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
    this.onUnauthorized = null; // wird aufgerufen, wenn die Anmeldung abgelaufen ist
  }

  setToken(token) { this.token = token; }

  get kind() { return 'server'; }

  static async isAvailable(baseUrl = '') {
    try {
      const res = await fetch(`${baseUrl}/api/health`, { cache: 'no-store' });
      return res.ok && (await res.json()).mode === 'server';
    } catch { return false; }
  }

  async #call(method, path, body, { file, fileName } = {}) {
    const res = await fetch(`${this.baseUrl}/api${path}`, {
      method,
      headers: {
        // Dateien gehen als rohe Bytes raus, alles andere als JSON.
        ...(file ? { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(fileName) }
          : body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      },
      body: file ?? (body !== undefined ? JSON.stringify(body) : undefined),
      cache: 'no-store',
    });
    const rev = res.headers.get('X-Revision');
    if (rev !== null) this.revision = Number(rev);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error ?? `Fehler ${res.status}`);
      err.status = res.status;
      err.current = data.current;
      if (res.status === 401 && this.token && !path.startsWith('/auth/')) this.onUnauthorized?.();
      throw err;
    }
    if (method !== 'GET' && !path.startsWith('/auth/') && !path.startsWith('/push/')) this.#notify('self');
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
      const before = this.revision;
      if (msg.revision !== undefined) this.revision = msg.revision;
      if (msg.type === 'live') {
        this.#notifyLive(msg);
      } else if (msg.type === 'hello') {
        // (Neu) verbunden: Was in der Zwischenzeit passiert ist, nachholen.
        if (before !== null && before !== msg.revision) this.#notify('other');
        this.#notifyLive({ type: 'resync' });
      } else if (msg.type === 'change' && before !== msg.revision) {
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
        const before = this.revision;
        const res = await fetch(`${this.baseUrl}/api/revision`, { cache: 'no-store' });
        if (!res.ok) return; // z. B. abgemeldet
        const { revision } = await res.json();
        this.revision = revision;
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
  authStatus() { return this.#call('GET', '/auth/status'); }
  async hasUsers() { return (await this.#call('GET', '/auth/status')).hasUsers; }
  async userForToken() { return (await this.#call('GET', '/auth/status')).user; }
  setupFirstAdmin(input) { return this.#call('POST', '/auth/setup', input); }
  login(username, password) { return this.#call('POST', '/auth/login', { username, password }); }
  logout() { return this.#call('POST', '/auth/logout', {}); }
  listUsers() { return this.#call('GET', '/users'); }
  createUser(input) { return this.#call('POST', '/users', input); }
  updateUser(id, input, version) { return this.#call('PUT', `/users/${id}`, { ...input, version }); }

  listHistory({ entityId, limit, before } = {}) {
    const q = new URLSearchParams(Object.entries({ entityId, limit, before }).filter(([, v]) => v !== undefined && v !== null));
    return this.#call('GET', `/history?${q}`);
  }

  listLocations() { return this.#call('GET', '/locations'); }
  createLocation(input) { return this.#call('POST', '/locations', input); }
  updateLocation(id, input, version) { return this.#call('PUT', `/locations/${id}`, { ...input, version }); }
  deleteLocation(id, version) { return this.#call('DELETE', `/locations/${id}?version=${encodeURIComponent(version ?? '')}`); }

  listItems() { return this.#call('GET', '/items'); }
  /** Zustand des Servers für Einstellungen › Systemstatus. */
  systemInfo() { return this.#call('GET', '/system'); }
  getItem(id) { return this.#call('GET', `/items/${id}`); }
  createItem(input) { return this.#call('POST', '/items', input); }
  updateItem(id, input, version) { return this.#call('PUT', `/items/${id}`, { ...input, version }); }
  deleteItem(id, version) { return this.#call('DELETE', `/items/${id}?version=${encodeURIComponent(version ?? '')}`); }
  adjustStock(id, input) { return this.#call('POST', `/items/${id}/stock`, input); }
  addToSet(setId, itemIds) { return this.#call('POST', `/items/${setId}/contents`, { itemIds }); }

  listEvents() { return this.#call('GET', '/events'); }
  getEvent(id) { return this.#call('GET', `/events/${id}`); }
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
  pushKey() { return this.#call('GET', '/push/key'); }
  pushStatus(endpoint) { return this.#call('POST', '/push/status', { endpoint }); }
  pushSubscribe(subscription) { return this.#call('POST', '/push/subscribe', { subscription }); }
  pushUnsubscribe(endpoint) { return this.#call('POST', '/push/unsubscribe', { endpoint }); }
  pushTest() { return this.#call('POST', '/push/test', {}); }

  // Live-Script
  addCue(eventId, input, { afterId } = {}) { return this.#call('POST', `/events/${eventId}/cues`, { ...input, afterId }); }
  updateCue(eventId, cueId, input, version) { return this.#call('PUT', `/events/${eventId}/cues/${cueId}`, { ...input, version }); }
  deleteCue(eventId, cueId) { return this.#call('DELETE', `/events/${eventId}/cues/${cueId}`); }
  moveCue(eventId, cueId, toIndex) { return this.#call('POST', `/events/${eventId}/cues/${cueId}/move`, { toIndex }); }
  duplicateCue(eventId, cueId) { return this.#call('POST', `/events/${eventId}/cues/${cueId}/duplicate`, {}); }
  copyScript(eventId, fromEventId) { return this.#call('POST', `/events/${eventId}/script/copy`, { fromEventId }); }
  exportScript(eventId) { return this.#call('GET', `/events/${eventId}/script/export`); }
  importScript(eventId, ablauf, { mode, fileName } = {}) { return this.#call('POST', `/events/${eventId}/script/import`, { ablauf, mode, fileName }); }
  liveControl(eventId, input) { return this.#call('POST', `/events/${eventId}/live`, input); }

  // Kanalbelegung
  getPatchDefaults() { return this.#call('GET', '/patch-defaults'); }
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

  listVenues() { return this.#call('GET', '/venues'); }
  getVenue(id) { return this.#call('GET', `/venues/${id}`); }
  createVenue(input) { return this.#call('POST', '/venues', input); }
  updateVenue(id, input, version) { return this.#call('PUT', `/venues/${id}`, { ...input, version }); }
  deleteVenue(id) { return this.#call('DELETE', `/venues/${id}`); }
  getStageTypes() { return this.#call('GET', '/stage-types'); }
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

  listArticles() { return this.#call('GET', '/articles'); }
  getArticle(id) { return this.#call('GET', `/articles/${id}`); }
  createArticle(input) { return this.#call('POST', '/articles', input); }
  updateArticle(id, input, version) { return this.#call('PUT', `/articles/${id}`, { ...input, version }); }
  deleteArticle(id, version) { return this.#call('DELETE', `/articles/${id}?version=${encodeURIComponent(version ?? '')}`); }
  restoreGuide() { return this.#call('POST', '/articles/restore-guide', {}); }

  // Datei-Anhänge: die Datei selbst wird hochgeladen, der Server speichert sie.
  uploadArticleAttachment(articleId, file) { return this.#call('POST', `/articles/${articleId}/attachments`, undefined, { file, fileName: file.name }); }
  removeArticleAttachment(articleId, attachmentId) { return this.#call('DELETE', `/articles/${articleId}/attachments/${attachmentId}`); }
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

  exportData() { return this.#call('GET', '/export'); }
  importData(data) { return this.#call('POST', '/import', data); }

  // Papierkorb (abgelaufene Einträge räumt der Server selbst weg)
  listTrash() { return this.#call('GET', '/trash'); }
  restoreTrash(id) { return this.#call('POST', `/trash/${encodeURIComponent(id)}/restore`, {}); }
  deleteFromTrash(id = null) { return this.#call('DELETE', id ? `/trash/${encodeURIComponent(id)}` : '/trash'); }
  async purgeExpiredTrash() { return { removed: 0, images: [], attachments: [] }; }

  // Automatische Sicherungen (nur mit Server, nur Admins)
  backupStatus() { return this.#call('GET', '/backups'); }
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
