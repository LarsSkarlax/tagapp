// Bremse gegen das Durchprobieren von Passwörtern.
//
// Zählt Fehlversuche je Gerät (IP-Adresse) und je Gerät + Benutzername in
// einem Zeitfenster. Ist die Grenze erreicht, wird bis zum Ende des Fensters
// abgelehnt (HTTP 429). Eine erfolgreiche Anmeldung setzt den Zähler für
// diesen Namen zurück. Alles liegt nur im Speicher – nach einem Neustart
// beginnt die Zählung neu, das reicht für eine Schul-App.

export class LoginGuard {
  constructor({ windowMs = 15 * 60000, perName = 5, perIp = 30, now = () => Date.now() } = {}) {
    this.windowMs = windowMs;
    this.limits = { name: perName, ip: perIp };
    this.now = now;
    this.hits = new Map(); // key -> { count, until }
  }

  #entry(key) {
    const e = this.hits.get(key);
    if (e && e.until <= this.now()) { this.hits.delete(key); return null; }
    return e ?? null;
  }

  #keys(ip, name) {
    return [['ip', `ip:${ip}`], ['name', `name:${ip}:${String(name ?? '').trim().toLowerCase()}`]];
  }

  /** Wirft einen Fehler mit status 429, wenn zu viele Fehlversuche da waren. */
  check(ip, name) {
    for (const [kind, key] of this.#keys(ip, name)) {
      const e = this.#entry(key);
      if (e && e.count >= this.limits[kind]) {
        const minutes = Math.max(1, Math.ceil((e.until - this.now()) / 60000));
        const err = new Error(`Zu viele Fehlversuche. Bitte in ${minutes} ${minutes === 1 ? 'Minute' : 'Minuten'} noch einmal versuchen.`);
        err.status = 429;
        throw err;
      }
    }
  }

  failed(ip, name) {
    if (this.hits.size > 5000) for (const key of [...this.hits.keys()]) this.#entry(key); // aufräumen
    for (const [, key] of this.#keys(ip, name)) {
      const e = this.#entry(key) ?? { count: 0, until: this.now() + this.windowMs };
      e.count += 1;
      this.hits.set(key, e);
    }
  }

  succeeded(ip, name) {
    this.hits.delete(this.#keys(ip, name)[1][1]);
  }
}
