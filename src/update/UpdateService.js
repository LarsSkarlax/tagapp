// Update der Windows-EXE mit einem Klick (Einstellungen › Systemstatus, nur Admins).
//
// Ablauf von install():
//   1. Neue EXE neben die laufende laden („….neu.exe“), Größe und Prüfsumme
//      (sha256 aus dem GitHub-Release) vergleichen. Ohne Prüfsumme kein Update.
//   2. Sicherung der Daten anlegen.
//   3. Laufende EXE in „….alt.exe“ umbenennen (das erlaubt Windows), die neue
//      bekommt ihren Namen. Verknüpfungen und Autostart stimmen also weiter.
//   4. handover(): Der alte Server gibt den Anschluss frei, startet den neuen und
//      wartet, bis er antwortet. Klappt das nicht, kommt alles zurück und der
//      alte läuft weiter.
//   5. Der neue Server löscht beim Start die alte EXE (cleanUp).
//
// Alles, was mit Windows zu tun hat, steckt in windows/handover.js und
// windows/autostart.js, damit sich der Rest überall testen lässt.

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const FEED = 'https://api.github.com/repos/LarsSkarlax/tagapp/releases/latest';
const CHECK_EVERY_MS = 12 * 3600 * 1000;
const STALL_MS = 60 * 1000; // so lange darf beim Laden nichts ankommen

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

/** „C:\AG\TechnikAG-Server.exe“, „alt“ -> „C:\AG\TechnikAG-Server.alt.exe“ */
export function siblingPath(exePath, mark) {
  const { dir, name, ext } = path.parse(exePath);
  return path.join(dir, `${name}.${mark}${ext}`);
}

/** Virenscanner halten neue Dateien gern kurz fest, darum ein paar Versuche. */
async function patiently(fn, tries = 20) {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (err) {
      if (i >= tries || !['EBUSY', 'EPERM', 'EACCES'].includes(err.code)) throw err;
      await sleep(500);
    }
  }
}

/** Liest aus der Antwort von GitHub, was wir brauchen. Wirft, wenn etwas fehlt. */
export function readRelease(json, assetName) {
  const version = Number(/^server-v(\d+)$/.exec(json?.tag_name ?? '')?.[1]);
  const asset = json?.assets?.find((a) => a.name === assetName);
  const sha256 = /^sha256:([0-9a-f]{64})$/.exec(asset?.digest ?? '')?.[1];
  if (!version || !asset) throw fail('Die Antwort der Update-Seite war nicht zu verstehen.', 502);
  const url = new URL(asset.browser_download_url);
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) throw fail('Die Update-Adresse ist nicht sicher.', 502);
  return { version, url: url.href, size: asset.size, sha256: sha256 ?? null };
}

export class UpdateService {
  /**
   * exePath       die laufende EXE
   * backup(by)    legt eine Sicherung an
   * showRunning() läuft gerade eine Show?
   * handover({ version }) übergibt an die neue EXE. true = der neue Server läuft
   * autostart     { get(), set(on) } oder null (nicht unter Windows)
   */
  constructor({ exePath, version, backup, showRunning, handover, autostart = null, feed = FEED, autoCheck = true, assetName = path.basename(exePath), fetchFn = fetch }) {
    Object.assign(this, { exePath, version, backup, showRunning, handover, autostart, feed, autoCheck, assetName, fetchFn });
    this.release = null;
    this.checkedAt = null;
    this.checkError = null;
    this.step = null; // laden | pruefen | sichern | neustart
    this.progress = 0;
    this.error = null;
  }

  async status() {
    return {
      supported: true,
      current: this.version,
      latest: this.release?.version ?? null,
      newer: Boolean(this.release && this.release.version > this.version),
      size: this.release?.size ?? null,
      checkedAt: this.checkedAt,
      checkError: this.checkError,
      step: this.step,
      progress: this.progress,
      error: this.error,
      autostart: this.autostart ? await this.autostart.get().catch(() => null) : null,
    };
  }

  async check() {
    try {
      const res = await this.fetchFn(this.feed, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15000) })
        .catch(() => { throw fail('Keine Verbindung zur Update-Seite. Hat der Server-PC Internet?', 502); });
      if (!res.ok) throw fail(`Die Update-Seite antwortet mit Fehler ${res.status}.`, 502);
      this.release = readRelease(await res.json(), this.assetName);
      this.checkError = null;
    } catch (err) {
      this.checkError = err.message;
    }
    this.checkedAt = new Date().toISOString();
    return this.status();
  }

  /** Beim Start und dann zweimal am Tag nachsehen. `onNewer(version)`: für die Meldung im Fenster. */
  start({ onNewer } = {}) {
    if (!this.autoCheck) return;
    const look = async () => {
      const before = this.release?.version;
      const s = await this.check();
      if (s.newer && s.latest !== before) onNewer?.(s.latest);
    };
    look();
    this.timer = setInterval(look, CHECK_EVERY_MS);
    this.timer.unref?.();
  }

  stop() { clearInterval(this.timer); }

  /** Prüft, ob es losgehen kann, und startet das Update im Hintergrund. Fortschritt über status(). */
  async install({ by } = {}) {
    if (this.step) throw fail('Das Update läuft schon.', 409);
    this.step = 'laden';
    this.progress = 0;
    this.error = null;
    try {
      await this.check();
      if (this.checkError) throw fail(this.checkError, 502);
      if (this.release.version <= this.version) throw fail('Das ist schon die neueste Version.');
      if (!this.release.sha256) throw fail('Zu dieser Version fehlt die Prüfsumme. Bitte die EXE von Hand herunterladen.');
      if (await this.showRunning()) throw fail('Gerade läuft eine Show. Bitte erst danach aktualisieren.', 409);
    } catch (err) { this.step = null; throw err; }
    this.running = this.#run(this.release, by).catch((err) => {
      this.error = err.message;
      console.error('Update fehlgeschlagen:', err);
    }).finally(() => { this.step = null; });
    return this.status();
  }

  async #run(release, by) {
    const fresh = siblingPath(this.exePath, 'neu');
    const old = siblingPath(this.exePath, 'alt');
    try {
      await this.#download(release, fresh);
      this.step = 'sichern';
      await this.backup(by);
      // Das Laden kann dauern: Hat inzwischen jemand eine Show gestartet?
      if (await this.showRunning()) throw fail('Inzwischen läuft eine Show. Bitte danach noch einmal versuchen.');
      this.step = 'neustart';
      await patiently(() => fs.promises.rm(old, { force: true }));
      await patiently(() => fs.promises.rename(this.exePath, old));
      try {
        await patiently(() => fs.promises.rename(fresh, this.exePath));
        if (!(await this.handover({ version: release.version }))) throw fail(`Version ${release.version} ist nicht gestartet. Es läuft weiter Version ${this.version}.`);
      } catch (err) {
        // Zurück: die neue Datei beiseite, die alte an ihren Platz.
        if (fs.existsSync(this.exePath)) await patiently(() => fs.promises.rename(this.exePath, fresh));
        await patiently(() => fs.promises.rename(old, this.exePath));
        throw err;
      }
    } catch (err) {
      await patiently(() => fs.promises.rm(fresh, { force: true })).catch(() => {});
      if (err.code === 'ENOSPC') throw fail('Auf dem Server-PC ist nicht genug Platz.');
      if (['EACCES', 'EPERM', 'EROFS'].includes(err.code)) throw fail('Der Server darf in seinem Ordner nichts ändern. Bitte die EXE in einen eigenen Ordner legen, z. B. unter Dokumente.');
      throw err;
    }
  }

  async #download({ url, size, sha256 }, target) {
    const abort = new AbortController();
    let watchdog;
    const alive = () => { clearTimeout(watchdog); watchdog = setTimeout(() => abort.abort(), STALL_MS); };
    alive();
    const hash = createHash('sha256');
    let got = 0;
    const count = async function* count(source) {
      for await (const chunk of source) {
        alive();
        got += chunk.length;
        if (got > size) throw fail('Die geladene Datei ist größer als angekündigt.');
        hash.update(chunk);
        this.progress = got / size;
        yield chunk;
      }
    }.bind(this);
    try {
      const res = await this.fetchFn(url, { signal: abort.signal });
      if (!res.ok || !res.body) throw fail(`Das Herunterladen ging nicht (Fehler ${res.status}).`);
      await pipeline(Readable.fromWeb(res.body), count, fs.createWriteStream(target, { mode: 0o755 }), { signal: abort.signal });
    } catch (err) {
      if (err.status || err.code?.startsWith?.('E')) throw err;
      throw fail('Das Herunterladen wurde unterbrochen. Bitte noch einmal versuchen.');
    } finally { clearTimeout(watchdog); }
    this.step = 'pruefen';
    if (got !== size || hash.digest('hex') !== sha256) throw fail('Die geladene Datei ist beschädigt. Bitte noch einmal versuchen.');
  }
}

/** Nach dem Start: Reste vom letzten Update löschen. Die alte EXE beendet sich evtl. gerade noch. */
export async function cleanUp(exePath, { tries = 60, waitMs = 1000 } = {}) {
  for (let i = 0; i < tries; i++) {
    try {
      for (const mark of ['alt', 'neu']) await fs.promises.rm(siblingPath(exePath, mark), { force: true });
      return true;
    } catch { await new Promise((resolve) => { setTimeout(resolve, waitMs).unref(); }); }
  }
  return false;
}
