// Papierkorb: Was gelöscht wird, ist nicht sofort weg, sondern liegt
// TRASH_DAYS Tage in `data.trash` und lässt sich wiederherstellen.
// Danach (oder wenn ein Admin den Papierkorb leert) ist es endgültig gelöscht,
// erst dann werden auch Fotos und Datei-Anhänge entfernt.
//
// Ein Eintrag sieht so aus:
//   { id, type, entityId, name, deletedAt, deletedBy: { id, name },
//     data: <der gelöschte Datensatz>, ctx: { … was zum Zurücklegen nötig ist } }
//
// Läuft im Browser und auf dem Server. Die eigentlichen Änderungen
// (Löschen/Wiederherstellen) macht InventoryService in inventory.js.

export const TRASH_DAYS = 30;
const DAY = 86400000;

export const TRASH_TYPES = {
  item: { label: 'Gerät / Material', icon: 'box' },
  event: { label: 'Veranstaltung', icon: 'calendar' },
  article: { label: 'Wissen', icon: 'book' },
  location: { label: 'Lagerort', icon: 'shelf' },
  venue: { label: 'Ort', icon: 'pin' },
  cue: { label: 'Ablauf-Baustein', icon: 'play' },
  stagePlan: { label: 'Bühnenplan', icon: 'stage' },
  patchDevice: { label: 'Kanal-Gerät', icon: 'plug' },
};

export const trashTypeLabel = (type) => TRASH_TYPES[type]?.label ?? 'Eintrag';

/** Wann wird der Eintrag endgültig gelöscht? (ISO) */
export function trashExpiresAt(entry) {
  return new Date(new Date(entry.deletedAt).getTime() + TRASH_DAYS * DAY).toISOString();
}

export function isTrashExpired(entry, now = Date.now()) {
  return new Date(trashExpiresAt(entry)).getTime() <= now;
}

/** Ganze Tage bis zum endgültigen Löschen (mindestens 0). */
export function trashDaysLeft(entry, now = Date.now()) {
  return Math.max(0, Math.ceil((new Date(trashExpiresAt(entry)).getTime() - now) / DAY));
}

/** Für die Liste: alles außer dem (evtl. großen) Datensatz selbst. */
export function trashSummary(entry) {
  const { data, ...rest } = entry;
  return {
    ...rest,
    expiresAt: trashExpiresAt(entry),
    files: trashFiles([entry]).images.length + trashFiles([entry]).attachments.length,
  };
}

/** Fotos und Datei-Anhänge, die mit den Einträgen endgültig wegfallen. */
export function trashFiles(entries) {
  const images = [];
  const attachments = [];
  for (const e of entries) {
    if (e.type === 'item') images.push(...(e.data?.images ?? []).map((img) => ({ id: img.id })));
    if (e.type === 'article' || e.type === 'event') attachments.push(...(e.data?.attachments ?? []).map((att) => ({ id: att.id })));
  }
  return { images, attachments };
}

/** „vor 3 Tagen von Lena“-Text ist Sache der Oberfläche; hier nur das Wo. */
export function trashContext(entry) {
  if (['cue', 'stagePlan', 'patchDevice'].includes(entry.type)) return entry.ctx?.eventTitle ? `in „${entry.ctx.eventTitle}“` : '';
  if (entry.type === 'location' && entry.ctx?.path && entry.ctx.path !== entry.name) return entry.ctx.path;
  return '';
}
