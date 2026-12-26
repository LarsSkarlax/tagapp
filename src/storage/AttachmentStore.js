import { promises as fs } from 'node:fs';
import path from 'node:path';

const ID = /^[0-9a-f-]{36}$/;

/**
 * Datei-Anhänge der Anleitungen und Veranstaltungen (PDFs, Playbacks …) als Dateien in einem Ordner
 * (Standard: data/anhaenge). Eine Datei pro Anhang: <id>.bin. Name und Typ
 * stehen in den Daten der Anleitung bzw. Veranstaltung. Später z. B. durch einen Objektspeicher
 * (S3 o. ä.) ersetzbar.
 */
export class AttachmentStore {
  constructor(dir) {
    this.dir = path.resolve(dir);
  }

  file(id) {
    return ID.test(String(id)) ? path.join(this.dir, `${id}.bin`) : null;
  }

  async put(id, bytes) {
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(this.file(id), bytes);
  }

  async delete(id) {
    const f = this.file(id);
    if (f) await fs.rm(f, { force: true });
  }
}
