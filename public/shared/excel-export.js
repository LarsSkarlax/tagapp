// Inventar als Excel-Datei (.xlsx). Läuft im Browser und auf dem Server.

import { buildXlsx } from './xlsx.js';
import { CONDITION_LABEL } from './inventory.js';

const byCategoryThenName = (a, b) =>
  (a.category || '').localeCompare(b.category || '', 'de') || a.name.localeCompare(b.name, 'de');

/** Erzeugt die Excel-Datei mit dem Inventar (Bytes als Uint8Array). */
export function inventoryToXlsx(items) {
  const sorted = [...items].sort(byCategoryThenName);

  const inventory = {
    name: 'Inventar',
    columns: [
      { header: 'Name', width: 34 },
      { header: 'Kategorie', width: 18 },
      { header: 'Anzahl', width: 9, type: 'number' },
      { header: 'Lagerort', width: 24 },
      { header: 'Inventarnummer', width: 17 },
      { header: 'Zustand', width: 14 },
      { header: 'Notizen', width: 50, type: 'wrap' },
      { header: 'Angelegt', width: 12, type: 'date' },
      { header: 'Zuletzt geändert', width: 16, type: 'date' },
    ],
    rows: sorted.map((i) => [
      i.name, i.category, i.quantity, i.location, i.inventoryNumber,
      CONDITION_LABEL[i.condition] ?? i.condition, i.notes, i.createdAt, i.updatedAt,
    ]),
  };

  const perCategory = new Map();
  for (const i of sorted) {
    const key = i.category || 'Ohne Kategorie';
    const s = perCategory.get(key) ?? { entries: 0, pieces: 0, notOk: 0 };
    s.entries += 1;
    s.pieces += i.quantity;
    if (i.condition !== 'ok') s.notOk += 1;
    perCategory.set(key, s);
  }
  const summary = {
    name: 'Nach Kategorie',
    columns: [
      { header: 'Kategorie', width: 24 },
      { header: 'Einträge', width: 10, type: 'number' },
      { header: 'Teile', width: 10, type: 'number' },
      { header: 'Nicht in Ordnung', width: 17, type: 'number' },
    ],
    rows: [...perCategory].map(([cat, s]) => [cat, s.entries, s.pieces, s.notOk]),
  };

  return buildXlsx([inventory, summary]);
}
