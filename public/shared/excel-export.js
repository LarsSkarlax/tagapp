// Inventar als Excel-Datei (.xlsx). Läuft im Browser und auf dem Server.

import { buildXlsx } from './xlsx.js';
import { CONDITION_LABEL, locationIndex } from './inventory.js';

const byCategoryThenName = (a, b) =>
  (a.category || '').localeCompare(b.category || '', 'de') || a.name.localeCompare(b.name, 'de');

/** Erzeugt die Excel-Datei mit dem Inventar (Bytes als Uint8Array). */
export function inventoryToXlsx(items, locations = []) {
  const loc = locationIndex(locations);
  const sorted = [...items].sort(byCategoryThenName);

  const inventory = {
    name: 'Inventar',
    columns: [
      { header: 'Name', width: 34 },
      { header: 'Kategorie', width: 18 },
      { header: 'Anzahl', width: 9, type: 'number' },
      { header: 'Lagerort', width: 30 },
      { header: 'Platz', width: 16 },
      { header: 'Inventarnummer', width: 17 },
      { header: 'Hersteller', width: 16 },
      { header: 'Modell', width: 18 },
      { header: 'Seriennummer', width: 18 },
      { header: 'Zustand', width: 14 },
      { header: 'Notizen', width: 50, type: 'wrap' },
      { header: 'Zuletzt geändert', width: 16, type: 'date' },
      { header: 'Geändert von', width: 18 },
    ],
    rows: sorted.map((i) => [
      i.name, i.category, i.quantity, i.locationId ? loc.path(i.locationId) : '', i.locationDetail,
      i.inventoryNumber, i.manufacturer, i.model, i.serialNumber,
      CONDITION_LABEL[i.condition] ?? i.condition, i.notes, i.updatedAt, i.updatedBy?.name ?? '',
    ]),
  };

  // Packliste je Lagerort: Was gehört in welchen Wagen / welche Box?
  const order = new Map(loc.tree().map(({ location }, n) => [location.id, n]));
  const byLocation = [...items].sort((a, b) =>
    (order.get(a.locationId) ?? 1e9) - (order.get(b.locationId) ?? 1e9) || a.name.localeCompare(b.name, 'de'));
  const storage = {
    name: 'Nach Lagerort',
    columns: [
      { header: 'Lagerort', width: 34 },
      { header: 'Platz', width: 16 },
      { header: 'Gerät', width: 34 },
      { header: 'Anzahl', width: 9, type: 'number' },
      { header: 'Inventarnummer', width: 17 },
      { header: 'Zustand', width: 14 },
    ],
    rows: byLocation.map((i) => [
      i.locationId ? loc.path(i.locationId) : '(kein Lagerort)', i.locationDetail, i.name, i.quantity,
      i.inventoryNumber, CONDITION_LABEL[i.condition] ?? i.condition,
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

  return buildXlsx([inventory, storage, summary]);
}
