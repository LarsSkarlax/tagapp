// Arbeiten mit einer echten Datei (JSON).
//
// - Überall: Sicherung herunterladen (Export) und wieder einlesen (Import).
//   Auf iPad/Android landet die Datei in „Dateien“ bzw. „Downloads“ und kann
//   z. B. in iCloud, OneDrive oder per AirDrop weitergegeben werden.
// - Chrome/Edge auf Windows/Mac: Die App kann direkt mit einer Datei
//   verbunden werden und speichert jede Änderung automatisch hinein.

import { idbGet, idbSet } from './local-store.js';

export const canLinkFile = () => typeof globalThis.showSaveFilePicker === 'function';

const PICKER = {
  types: [{ description: 'Inventar-Datei', accept: { 'application/json': ['.json'] } }],
};

const isTouchDevice = () => globalThis.matchMedia?.('(pointer: coarse)').matches;

/**
 * Gibt eine Datei an den Nutzer. Auf iPad/Handy über „Teilen“ (dort kann man
 * „In Dateien sichern“, Excel, AirDrop usw. wählen), sonst als Download.
 */
export async function saveFile(blob, filename) {
  const file = new File([blob], filename, { type: blob.type });
  if (isTouchDevice() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return; // Nutzer hat abgebrochen
      // sonst: unten normal herunterladen
    }
  }
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadJson(data, filename) {
  return saveFile(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), filename);
}

export function pickJsonFile() {
  return new Promise((resolve, reject) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      try { resolve(JSON.parse(await file.text())); } catch { reject(new Error('Die Datei konnte nicht gelesen werden (kein gültiges JSON).')); }
    });
    input.click();
  });
}

export class LinkedFile {
  constructor() { this.handle = null; this.status = 'none'; this.lastError = null; }

  /** Beim Start: zuletzt verbundene Datei wiederfinden. */
  async restore() {
    if (!canLinkFile()) return;
    this.handle = (await idbGet('meta', 'fileHandle')) ?? null;
    if (!this.handle) return;
    const perm = await this.handle.queryPermission({ mode: 'readwrite' });
    this.status = perm === 'granted' ? 'linked' : 'needs-permission';
  }

  get name() { return this.handle?.name ?? null; }

  /** Muss durch einen Klick ausgelöst werden (Browser-Vorgabe). */
  async regainPermission() {
    if (!this.handle) return false;
    const perm = await this.handle.requestPermission({ mode: 'readwrite' });
    this.status = perm === 'granted' ? 'linked' : 'needs-permission';
    return this.status === 'linked';
  }

  async createNew(data) {
    this.handle = await showSaveFilePicker({ ...PICKER, suggestedName: 'inventar.json' });
    await idbSet('meta', 'fileHandle', this.handle);
    this.status = 'linked';
    await this.write(data);
  }

  async openExisting() {
    const [handle] = await showOpenFilePicker(PICKER);
    const perm = await handle.requestPermission({ mode: 'readwrite' });
    if (perm !== 'granted') throw new Error('Ohne Schreibrecht kann die Datei nicht verbunden werden.');
    const data = JSON.parse(await (await handle.getFile()).text());
    this.handle = handle;
    await idbSet('meta', 'fileHandle', handle);
    this.status = 'linked';
    return data;
  }

  async unlink() {
    this.handle = null;
    this.status = 'none';
    await idbSet('meta', 'fileHandle', null);
  }

  async write(data) {
    if (this.status !== 'linked') return false;
    try {
      const w = await this.handle.createWritable();
      await w.write(JSON.stringify(data, null, 2) + '\n');
      await w.close();
      this.lastError = null;
      this.lastSaved = new Date();
      return true;
    } catch (err) {
      this.lastError = err;
      this.status = 'needs-permission';
      return false;
    }
  }
}
