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
  }

  get kind() { return 'server'; }

  static async isAvailable(baseUrl = '') {
    try {
      const res = await fetch(`${baseUrl}/api/health`, { cache: 'no-store' });
      return res.ok && (await res.json()).mode === 'server';
    } catch { return false; }
  }

  async #call(method, path, body) {
    const res = await fetch(`${this.baseUrl}/api${path}`, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    const rev = res.headers.get('X-Revision');
    if (rev !== null) this.revision = Number(rev);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error ?? `Fehler ${res.status}`);
      err.status = res.status;
      err.current = data.current;
      throw err;
    }
    if (method !== 'GET') this.#notify('self');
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

  revisionNow() { return this.#call('GET', '/revision').then((r) => r.revision); }

  listItems() { return this.#call('GET', '/items'); }
  getItem(id) { return this.#call('GET', `/items/${id}`); }
  createItem(input) { return this.#call('POST', '/items', input); }
  updateItem(id, input, version) { return this.#call('PUT', `/items/${id}`, { ...input, version }); }
  deleteItem(id, version) { return this.#call('DELETE', `/items/${id}?version=${encodeURIComponent(version ?? '')}`); }

  listEvents() { return this.#call('GET', '/events'); }
  getEvent(id) { return this.#call('GET', `/events/${id}`); }
  createEvent(input) { return this.#call('POST', '/events', input); }
  updateEvent(id, input, version) { return this.#call('PUT', `/events/${id}`, { ...input, version }); }
  deleteEvent(id) { return this.#call('DELETE', `/events/${id}`); }
  setEventItems(id, itemIds, version) { return this.#call('PUT', `/events/${id}/items`, { itemIds, version }); }
  updateEventItem(eventId, itemId, patch) { return this.#call('PATCH', `/events/${eventId}/items/${itemId}`, patch); }
  completeReturnCheck(eventId, options) { return this.#call('POST', `/events/${eventId}/return-check/complete`, options); }
  reopenReturnCheck(eventId) { return this.#call('POST', `/events/${eventId}/return-check/reopen`, {}); }

  exportData() { return this.#call('GET', '/export'); }
  importData(data) { return this.#call('POST', '/import', data); }
}
