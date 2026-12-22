// Datei-Anhänge der Anleitungen (PDF-Handbücher, Bilder, Szenen-Dateien …):
// hochladen, anzeigen, herunterladen, löschen.
//
// Wie die Fotos werden sie NUR intern gespeichert (im Browser bzw. auf dem
// Server im Ordner data/anhaenge) und sind nicht in der JSON-Sicherung.

import { LocalAttachments } from './storage/local-store.js';
import { MAX_ATTACHMENT_BYTES, attachmentInfo } from '../shared/inventory.js';

function checkSize(file) {
  if (!file.size) throw new Error(`„${file.name}“ ist leer.`);
  if (file.size > MAX_ATTACHMENT_BYTES) {
    throw new Error(`„${file.name}“ ist zu groß (${fmtBytes(file.size)}, höchstens ${fmtBytes(MAX_ATTACHMENT_BYTES)}).`);
  }
}

/** Einheitliche Schnittstelle für lokal und Server. */
export function createAttachmentApi(backend) {
  if (backend.kind === 'server') {
    const svc = backend.service;
    return {
      add: async (articleId, file) => { checkSize(file); return svc.uploadArticleAttachment(articleId, file); },
      remove: (articleId, attId) => svc.removeArticleAttachment(articleId, attId),
      url: async (att, opts) => svc.attachmentUrl(att, opts),
      purge: async () => {}, // macht der Server beim Löschen der Anleitung selbst
    };
  }
  const store = new LocalAttachments();
  const urls = new Map();
  return {
    add: async (articleId, file) => {
      checkSize(file);
      const id = globalThis.crypto.randomUUID();
      await store.put(id, file.slice(0, file.size, file.type)); // als Blob, ohne Verweis auf die Originaldatei
      try {
        return await backend.service.addArticleAttachment(articleId, { id, name: file.name, size: file.size });
      } catch (err) {
        await store.delete(id);
        throw err;
      }
    },
    remove: async (articleId, attId) => {
      const article = await backend.service.removeArticleAttachment(articleId, attId);
      await store.delete(attId);
      if (urls.has(attId)) { URL.revokeObjectURL(urls.get(attId)); urls.delete(attId); }
      return article;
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
