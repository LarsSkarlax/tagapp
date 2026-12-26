import { promises as fs } from 'node:fs';
import path from 'node:path';
import { emptyData, migrate } from '../../public/shared/inventory.js';

/**
 * Speichert den kompletten Datenbestand als eine JSON-Datei.
 *
 * - Alle Änderungen laufen nacheinander über eine Warteschlange, damit sich
 *   gleichzeitige Anfragen (z. B. zwei Handys im selben WLAN) nicht
 *   gegenseitig überschreiben.
 * - Geschrieben wird "atomar": erst in eine temporäre Datei, dann umbenennen.
 *   Stürzt der Rechner mitten im Speichern ab, bleibt die alte Datei heil.
 *
 * Diese Klasse ist bewusst die EINZIGE Stelle, die weiß, dass es eine Datei
 * gibt (auf dem Server). Im Browser gibt es mit `public/js/storage/local-store.js`
 * das Gegenstück, das in IndexedDB speichert. Später kann hier eine
 * Datenbank-Variante (z. B. SQLite/PostgreSQL) eingesetzt werden, die dieselbe
 * Schnittstelle anbietet:
 *   read(): Promise<Data>
 *   transaction(fn): Promise<Ergebnis von fn>
 */
export class JsonFileStore {
  constructor(filePath) {
    this.filePath = path.resolve(filePath);
    this.queue = Promise.resolve();
    this.cache = null;
  }

  async load() {
    if (this.cache) return this.cache;
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      // Ältere Datenstände werden beim Laden automatisch umgewandelt.
      this.cache = migrate(JSON.parse(raw));
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      this.cache = emptyData();
    }
    return this.cache;
  }

  /** Liefert eine Kopie des aktuellen Stands (nur lesen). */
  async read() {
    await this.queue;
    return structuredClone(await this.load());
  }

  /**
   * Der aktuelle Stand ohne Kopie – nur zum Lesen, nichts daran ändern!
   * Jede Änderung legt einen neuen Stand an, ein einmal geholter bleibt gleich.
   */
  async peek() {
    await this.queue;
    return this.load();
  }

  /**
   * Führt eine Änderung exklusiv aus. `fn` bekommt eine Arbeitskopie der
   * Daten und darf sie verändern. Wirft `fn` einen Fehler, wird nichts
   * gespeichert.
   * `quiet`: Die Änderung geht die anderen Geräte nichts an (An- und Abmelden),
   * die Revision bleibt deshalb gleich und niemand lädt neu.
   */
  transaction(fn, { quiet = false } = {}) {
    const run = this.queue.then(async () => {
      const draft = structuredClone(await this.load());
      const result = await fn(draft);
      if (!quiet) draft.revision = (draft.revision ?? 0) + 1;
      await this.#write(draft);
      this.cache = draft;
      return structuredClone(result);
    });
    // Ein Fehler in einer Transaktion darf die Warteschlange nicht blockieren.
    this.queue = run.catch(() => {});
    return run;
  }

  async #write(data) {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
    await fs.rename(tmp, this.filePath);
  }
}
