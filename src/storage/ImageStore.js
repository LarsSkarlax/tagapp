import { promises as fs } from 'node:fs';
import path from 'node:path';

const ID = /^[0-9a-f-]{36}$/;
const VARIANTS = ['full', 'thumb'];

/**
 * Fotos der Geräte als Dateien in einem Ordner (Standard: data/bilder).
 * Pro Foto zwei Dateien: <id>.jpg (groß) und <id>-thumb.jpg (Vorschau).
 * Später z. B. durch einen Objektspeicher (S3 o. ä.) ersetzbar.
 */
export class ImageStore {
  constructor(dir) {
    this.dir = path.resolve(dir);
  }

  file(id, variant = 'full') {
    if (!ID.test(String(id)) || !VARIANTS.includes(variant)) return null;
    return path.join(this.dir, variant === 'thumb' ? `${id}-thumb.jpg` : `${id}.jpg`);
  }

  async put(id, { full, thumb }) {
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(this.file(id, 'full'), full);
    await fs.writeFile(this.file(id, 'thumb'), thumb);
  }

  async delete(id) {
    for (const v of VARIANTS) {
      const f = this.file(id, v);
      if (f) await fs.rm(f, { force: true });
    }
  }
}

/** Nimmt "data:image/jpeg;base64,..." entgegen und prüft, ob es wirklich ein JPEG ist. */
export function decodeJpegDataUrl(value, maxBytes) {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(value ?? ''));
  if (!m) return null;
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length < 4 || buf.length > maxBytes) return null;
  if (buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return null;
  return buf;
}
