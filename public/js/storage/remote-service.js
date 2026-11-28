// Spricht mit dem (optionalen) Server. Bietet dieselben Methoden wie
// InventoryService, damit die Oberfläche nicht wissen muss, wo die Daten liegen.
//
// Für die spätere "richtige" Webversion ist das die Stelle, an der z. B.
// Anmeldung (Token im Header) und Echtzeit-Updates (WebSocket/SSE statt
// Abfragen alle paar Sekunden) ergänzt werden.

export class RemoteService {
  constructor(baseUrl = '') {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.revision = null;
    this.listeners = new Set();
    this.timer = null;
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
    if (method !== 'GET' && !path.startsWith('/auth/')) this.#notify('self');
    return data;
  }

  onChange(fn) {
    this.listeners.add(fn);
    this.#startPolling();
    return () => this.listeners.delete(fn);
  }
  #notify(source) { for (const fn of this.listeners) fn(source); }

  // Alle 5 Sekunden nachsehen, ob ein anderes Gerät etwas geändert hat.
  #startPolling() {
    if (this.timer) return;
    this.timer = setInterval(async () => {
      if (document.hidden) return;
      try {
        const before = this.revision;
        const res = await fetch(`${this.baseUrl}/api/revision`, { cache: 'no-store' });
        const { revision } = await res.json();
        this.revision = revision;
        if (before !== null && revision !== before) this.#notify('other');
      } catch { /* offline – beim nächsten Mal wieder versuchen */ }
    }, 5000);
  }

  // Anmeldung & Benutzer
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
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
