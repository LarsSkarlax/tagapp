import { promises as fs } from 'node:fs';
import path from 'node:path';
import { backupSettings, backupDue, nextBackupAt } from '../../public/shared/backup.js';

// Ein Ordner pro Sicherung, z. B. sicherungen/sicherung-2026-12-20_18-00-00/
//   inventar.json   alle Daten (wie „Sicherung speichern“, ohne Anmelde-Sitzungen)
//   info.json       wann, warum, wie viel
//   bilder/         Fotos der Geräte
//   anhaenge/       Datei-Anhänge der Anleitungen
// Fotos und Anhänge ändern sich nie (jede Datei hat eine eigene id). Sie werden
// deshalb als „harter Link“ abgelegt: kostet keinen zusätzlichen Platz, die
// Datei bleibt aber in der Sicherung, auch wenn sie in der App gelöscht wird.
// Geht das nicht (anderes Laufwerk), wird kopiert.
const NAME = /^sicherung-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(-\d+)?$/;
const REASONS = new Set(['auto', 'manual', 'vor-einlesen', 'vor-wiederherstellen', 'vor-update']);

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

export class BackupService {
  /**
   * store: JsonFileStore (read/transaction), imageDir/attachmentDir: Ordner der
   * Dateien, dir: Ordner für die Sicherungen.
   */
  constructor({ store, imageDir, attachmentDir, dir, log = console }) {
    this.store = store;
    this.imageDir = path.resolve(imageDir);
    this.attachmentDir = path.resolve(attachmentDir);
    this.dir = path.resolve(dir);
    this.log = log;
    this.running = Promise.resolve();
    this.lastCheckAt = null; // letzte automatische Prüfung (auch ohne neue Sicherung)
    this.lastError = null;
    this.timer = null;
  }

  async settings() {
    return backupSettings((await this.store.read()).backupSettings);
  }

  /** Alle Sicherungen, neueste zuerst. */
  async list() {
    const names = await fs.readdir(this.dir).catch((e) => (e.code === 'ENOENT' ? [] : Promise.reject(e)));
    const out = [];
    for (const name of names.filter((n) => NAME.test(n))) {
      const info = await fs.readFile(path.join(this.dir, name, 'info.json'), 'utf8').then(JSON.parse).catch(() => null);
      if (info) out.push({ name, ...info });
    }
    return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.name.localeCompare(a.name));
  }

  /** Überblick für die Einstellungen. */
  async status() {
    const [settings, backups] = await Promise.all([this.settings(), this.list()]);
    const lastAuto = this.#lastAutoAt(backups);
    return {
      dir: this.dir, settings, backups,
      nextAt: settings.enabled ? nextBackupAt(settings, lastAuto).toISOString() : null,
      lastCheckAt: this.lastCheckAt, lastError: this.lastError,
    };
  }

  #lastAutoAt(backups) {
    const auto = backups.find((b) => b.reason === 'auto')?.createdAt ?? null;
    if (!auto) return this.lastCheckAt;
    return this.lastCheckAt && this.lastCheckAt > auto ? this.lastCheckAt : auto;
  }

  /** Legt eine Sicherung an. Läuft nie doppelt gleichzeitig. -> info */
  create(reason = 'manual', { by = null } = {}) {
    const run = this.running.then(() => this.#create(reason, by));
    this.running = run.catch(() => {});
    return run;
  }

  async #create(reason, by) {
    if (!REASONS.has(reason)) throw fail('Unbekannter Anlass für die Sicherung.');
    const data = await this.store.read();
    const { sessions, ...rest } = data;
    const createdAt = new Date();
    let name = `sicherung-${stamp(createdAt)}`;
    for (let i = 2; await exists(path.join(this.dir, name)); i++) name = `sicherung-${stamp(createdAt)}-${i}`;
    const target = path.join(this.dir, name);
    const tmp = path.join(this.dir, `.${name}.tmp`);
    await fs.rm(tmp, { recursive: true, force: true });
    await fs.mkdir(tmp, { recursive: true });
    try {
      await fs.writeFile(path.join(tmp, 'inventar.json'), JSON.stringify(rest, null, 2) + '\n', 'utf8');
      const images = await linkAll(this.imageDir, path.join(tmp, 'bilder'));
      const attachments = await linkAll(this.attachmentDir, path.join(tmp, 'anhaenge'));
      const dataBytes = Buffer.byteLength(JSON.stringify(rest));
      const info = {
        createdAt: createdAt.toISOString(), reason, by, revision: data.revision ?? 0,
        items: data.items?.length ?? 0, events: data.events?.length ?? 0, users: data.users?.length ?? 0,
        files: images.count + attachments.count, bytes: dataBytes + images.bytes + attachments.bytes,
      };
      await fs.writeFile(path.join(tmp, 'info.json'), JSON.stringify(info, null, 2) + '\n', 'utf8');
      await fs.rename(tmp, target);
      await this.#prune();
      return { name, ...info };
    } catch (e) {
      await fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
      throw e;
    }
  }

  /** Hebt nur die letzten `keep` Sicherungen auf (die neueste bleibt immer). */
  async #prune() {
    const { keep } = await this.settings();
    const all = await this.list();
    for (const old of all.slice(Math.max(1, keep))) await fs.rm(path.join(this.dir, old.name), { recursive: true, force: true });
  }

  #folder(name) {
    if (!NAME.test(String(name ?? ''))) throw fail('Diese Sicherung gibt es nicht.', 404);
    return path.join(this.dir, name);
  }

  /** Daten einer Sicherung (zum Herunterladen oder Wiederherstellen). */
  async readData(name) {
    const raw = await fs.readFile(path.join(this.#folder(name), 'inventar.json'), 'utf8').catch(() => null);
    if (raw === null) throw fail('Diese Sicherung gibt es nicht.', 404);
    return JSON.parse(raw);
  }

  async remove(name) {
    const folder = this.#folder(name);
    if (!(await exists(folder))) throw fail('Diese Sicherung gibt es nicht.', 404);
    await fs.rm(folder, { recursive: true, force: true });
    return { name };
  }

  /**
   * Holt fehlende Fotos/Anhänge aus der Sicherung zurück (vorhandene bleiben,
   * sie sind ja dieselben Dateien). -> Anzahl zurückgeholter Dateien
   */
  async restoreFiles(name) {
    const folder = this.#folder(name);
    return (await copyMissing(path.join(folder, 'bilder'), this.imageDir))
      + (await copyMissing(path.join(folder, 'anhaenge'), this.attachmentDir));
  }

  /** Automatik: jede Minute prüfen. Läuft auch, wenn niemand die App offen hat. */
  start({ everyMs = 60_000, onTick } = {}) {
    if (this.timer) return;
    const tick = async () => {
      await this.tick().catch(() => {});
      await onTick?.().catch?.(() => {});
    };
    setTimeout(tick, 5_000).unref?.();
    this.timer = setInterval(tick, everyMs);
    this.timer.unref?.();
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
  }

  /** Prüft einmal, ob eine automatische Sicherung fällig ist. -> info | null */
  async tick(now = new Date()) {
    try {
      const settings = await this.settings();
      const backups = await this.list();
      if (!backupDue(settings, this.#lastAutoAt(backups), now)) return null;
      this.lastCheckAt = now.toISOString();
      // Nichts geändert seit der letzten Sicherung? Dann keine neue.
      const { revision = 0 } = await this.store.read();
      if (backups.length && backups[0].revision === revision) { this.lastError = null; return null; }
      const info = await this.create('auto');
      this.lastError = null;
      this.log.log?.(`Automatische Sicherung angelegt: ${info.name}`);
      return info;
    } catch (e) {
      this.lastError = { at: now.toISOString(), message: e.message };
      this.log.error?.('Automatische Sicherung fehlgeschlagen:', e);
      return null;
    }
  }
}

async function exists(p) {
  return fs.access(p).then(() => true, () => false);
}

async function linkAll(from, to) {
  const names = await fs.readdir(from).catch(() => []);
  let count = 0;
  let bytes = 0;
  for (const name of names) {
    const src = path.join(from, name);
    const stat = await fs.stat(src).catch(() => null);
    if (!stat?.isFile()) continue;
    if (!count) await fs.mkdir(to, { recursive: true });
    const dest = path.join(to, name);
    await fs.link(src, dest).catch(() => fs.copyFile(src, dest));
    count += 1;
    bytes += stat.size;
  }
  return { count, bytes };
}

async function copyMissing(from, to) {
  const names = await fs.readdir(from).catch(() => []);
  let n = 0;
  for (const name of names) {
    const dest = path.join(to, name);
    if (await exists(dest)) continue;
    await fs.mkdir(to, { recursive: true });
    await fs.copyFile(path.join(from, name), dest);
    n += 1;
  }
  return n;
}
