// Datei-Anhänge an Anleitungen und Veranstaltungen (Handbücher, Playbacks …):
// hochladen, anzeigen, herunterladen, löschen. `owner` ist { type: 'article' |
// 'event', id }. Die Oberfläche dazu steht in views/files.js.
//
// Wie die Fotos werden sie NUR intern gespeichert (im Browser bzw. auf dem
// Server im Ordner data/anhaenge) und sind nicht in der JSON-Sicherung.

import { LocalAttachments } from './storage/local-store.js';
import { ATTACHMENT_OWNERS, attachmentInfo } from '../shared/inventory.js';

function checkSize(owner, file) {
  const max = ATTACHMENT_OWNERS[owner.type].bytes;
  if (!file.size) throw new Error(`„${file.name}“ ist leer.`);
  if (file.size > max) {
    throw new Error(`„${file.name}“ ist zu groß (${fmtBytes(file.size)}, höchstens ${fmtBytes(max)}).`);
  }
}

/** Einheitliche Schnittstelle für lokal und Server. */
export function createAttachmentApi(backend) {
  if (backend.kind === 'server') {
    const svc = backend.service;
    return {
      add: async (owner, file) => {
        checkSize(owner, file);
        return owner.type === 'event' ? svc.uploadEventAttachment(owner.id, file) : svc.uploadArticleAttachment(owner.id, file);
      },
      remove: (owner, attId) => (owner.type === 'event' ? svc.removeEventAttachment(owner.id, attId) : svc.removeArticleAttachment(owner.id, attId)),
      url: async (att, opts) => svc.attachmentUrl(att, opts),
      purge: async () => {}, // macht der Server selbst, wenn der Papierkorb geleert wird
    };
  }
  const store = new LocalAttachments();
  const urls = new Map();
  return {
    add: async (owner, file) => {
      checkSize(owner, file);
      const id = globalThis.crypto.randomUUID();
      await store.put(id, file.slice(0, file.size, file.type)); // als Blob, ohne Verweis auf die Originaldatei
      try {
        const info = { id, name: file.name, size: file.size };
        return await (owner.type === 'event' ? backend.service.addEventAttachment(owner.id, info) : backend.service.addArticleAttachment(owner.id, info));
      } catch (err) {
        await store.delete(id);
        throw err;
      }
    },
    remove: async (owner, attId) => {
      const record = await (owner.type === 'event' ? backend.service.removeEventAttachment(owner.id, attId) : backend.service.removeArticleAttachment(owner.id, attId));
      await store.delete(attId);
      if (urls.has(attId)) { URL.revokeObjectURL(urls.get(attId)); urls.delete(attId); }
      return record;
    },
    url: async (att) => {
      if (!urls.has(att.id)) {
        const blob = await store.get(att.id);
        // Der Typ kommt aus dem Namen, damit der Browser z. B. PDFs richtig zeigt.
        urls.set(att.id, blob ? URL.createObjectURL(new Blob([blob], { type: attachmentInfo(att.name).mime })) : null);
      }
      return urls.get(att.id);
    },
    purge: async (attachments = []) => { for (const att of attachments) await store.delete(att.id); },
  };
}

export function fmtBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

/** Name des Symbols (icon() in ui.js) je Dateiart. */
const ICON = { pdf: 'file', image: 'camera', text: 'note', audio: 'music', video: 'video', file: 'clip' };
export const attachmentIcon = (att) => ICON[attachmentInfo(att.name).kind] ?? ICON.file;

/**
 * Kann dieser Browser die Datei in der App zeigen? PDFs nur, wenn ein
 * PDF-Betrachter eingebaut ist (Android-Chrome hat keinen: dort wird die
 * Datei stattdessen geöffnet bzw. heruntergeladen).
 */
export function canPreview(att) {
  const { kind } = attachmentInfo(att.name);
  if (kind === 'pdf') return navigator.pdfViewerEnabled !== false;
  return kind !== 'file';
}
