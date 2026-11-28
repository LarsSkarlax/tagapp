// Fotos von Geräten: verkleinern, speichern, anzeigen.
//
// Fotos werden NUR intern gespeichert (im Browser bzw. auf dem Server) und
// sind weder im Excel-Export noch in der JSON-Sicherung enthalten.

import { LocalImages } from './storage/local-store.js';
import { esc, hue, initials } from './ui.js';

const FULL_MAX = 1600;  // längste Seite in Pixeln für die große Ansicht
const THUMB_MAX = 320;  // für Vorschaubilder in Listen

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Dieses Bild kann der Browser nicht öffnen.')); };
    img.src = url;
  });
}

function resize(img, max, quality) {
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // durchsichtige PNGs bekommen weißen Hintergrund
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve({ blob: b, width: w, height: h }) : reject(new Error('Foto konnte nicht verkleinert werden.'))), 'image/jpeg', quality);
  });
}

/** Macht aus einem (Handy-)Foto eine handliche große Version und ein Vorschaubild. */
export async function prepareImage(file) {
  if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|heic|heif|gif)$/i.test(file.name)) {
    throw new Error(`„${file.name}“ ist kein Bild.`);
  }
  const { img, url } = await loadImage(file);
  try {
    const full = await resize(img, FULL_MAX, 0.82);
    const thumb = await resize(img, THUMB_MAX, 0.75);
    return { full: full.blob, thumb: thumb.blob, width: full.width, height: full.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Einheitliche Foto-Schnittstelle für lokal und Server. */
export function createImageApi(backend) {
  if (backend.kind === 'server') {
    const svc = backend.service;
    return {
      add: async (itemId, file) => svc.uploadItemImage(itemId, await prepareImage(file)),
      remove: (itemId, imageId) => svc.removeItemImage(itemId, imageId),
      url: async (imageId, variant) => svc.imageUrl(imageId, variant),
      purge: async () => {}, // macht der Server beim Löschen des Geräts selbst
    };
  }
  const store = new LocalImages();
  const urls = new Map();
  return {
    add: async (itemId, file) => {
      const prepared = await prepareImage(file);
      const id = globalThis.crypto.randomUUID();
      await store.put(id, prepared);
      try {
        return await backend.service.addItemImage(itemId, { id, width: prepared.width, height: prepared.height, size: prepared.full.size });
      } catch (err) {
        await store.delete(id);
        throw err;
      }
    },
    remove: async (itemId, imageId) => {
      const item = await backend.service.removeItemImage(itemId, imageId);
      await store.delete(imageId);
      return item;
    },
    url: async (imageId, variant = 'full') => {
      const key = `${imageId}:${variant}`;
      if (!urls.has(key)) {
        const blob = await store.get(imageId, variant);
        urls.set(key, blob ? URL.createObjectURL(blob) : null);
      }
      return urls.get(key);
    },
    purge: async (images = []) => { for (const img of images) await store.delete(img.id); },
  };
}

/**
 * Nach dem Zeichnen einer Seite: alle <img data-image="id" data-variant="thumb">
 * mit der richtigen Adresse versehen (lokal liegen die Fotos in IndexedDB).
 */
export async function hydrateImages(root, images) {
  await Promise.all([...root.querySelectorAll('img[data-image]:not([src])')].map(async (img) => {
    const url = await images.url(img.dataset.image, img.dataset.variant || 'full').catch(() => null);
    if (url) {
      img.addEventListener('error', () => img.closest('.thumb, .photo')?.classList.add('missing'), { once: true });
      img.src = url;
    } else {
      img.closest('.thumb, .photo')?.classList.add('missing');
    }
  }));
}

/**
 * HTML für ein kleines Vorschaubild (erstes Foto eines Geräts).
 * Ohne Foto: farbiges Feld mit Initialen (Farbe je Kategorie), damit Listen
 * ruhig aussehen. In kleinen Listen (size = 'small') dann lieber gar nichts.
 */
export function thumbHtml(item, size = '') {
  const first = item.images?.[0];
  if (!first) {
    if (size === 'small') return '';
    return `<span class="thumb ph ${size}" style="--h:${hue(item.category || item.name)}" aria-hidden="true">${esc(initials(item.name))}</span>`;
  }
  return `<span class="thumb ${size}"><img data-image="${first.id}" data-variant="thumb" alt="" loading="lazy"></span>`;
}
