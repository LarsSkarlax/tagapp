/**
 * Echtzeit-Kanal zu allen offenen Geräten (Server-Sent Events).
 *
 * Jedes Gerät hält eine Verbindung zu GET /api/stream offen. Der Server
 * schickt darüber kurze Nachrichten (JSON):
 *   { type: 'hello',  revision, now }               direkt nach dem Verbinden
 *   { type: 'change', revision, now }               irgendetwas wurde geändert
 *   { type: 'live',   revision, now, eventId, live } die Regie hat weitergeschaltet
 *
 * `now` ist die Uhrzeit des Servers, damit alle Geräte dieselbe Zeit im
 * Cue anzeigen, auch wenn ihre eigenen Uhren etwas falsch gehen.
 *
 * SSE statt WebSocket, weil es über ganz normales HTTP läuft: keine
 * Zusatzbibliothek, funktioniert hinter den meisten Proxys, und der Browser
 * verbindet sich nach einem Abbruch (WLAN weg) von selbst neu. Für eine
 * spätere öffentliche Version mit mehreren Server-Prozessen müsste `publish`
 * über z. B. Redis/PostgreSQL LISTEN an alle Prozesse verteilt werden.
 */
export class LiveHub {
  constructor({ heartbeatMs = 25000 } = {}) {
    this.clients = new Set();
    // Regelmäßig ein Kommentar, damit Proxys/WLAN die Verbindung nicht kappen.
    this.timer = setInterval(() => this.#send(': ping\n\n'), heartbeatMs);
    this.timer.unref?.();
  }

  get size() { return this.clients.size; }

  /** Nimmt eine Anfrage an GET /api/stream an und hält sie offen. */
  attach(req, res, hello) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no', // nginx: nicht puffern
    });
    res.write('retry: 3000\n\n');
    res.write(`data: ${JSON.stringify({ type: 'hello', now: new Date().toISOString(), ...hello })}\n\n`);
    this.clients.add(res);
    const drop = () => this.clients.delete(res);
    req.on('close', drop);
    res.on('error', drop);
  }

  publish(message) {
    this.#send(`data: ${JSON.stringify({ now: new Date().toISOString(), ...message })}\n\n`);
  }

  #send(chunk) {
    for (const res of this.clients) {
      try { res.write(chunk); } catch { this.clients.delete(res); }
    }
  }

  /** Alle Verbindungen schließen (beim Herunterfahren und in Tests). */
  close() {
    clearInterval(this.timer);
    this.disconnect();
  }

  /** Nur trennen. Die Geräte verbinden sich von selbst neu, z. B. mit dem Server nach dem Update. */
  disconnect() {
    for (const res of this.clients) res.end();
    this.clients.clear();
  }
}
