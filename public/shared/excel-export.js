// Inventar als Excel-Datei (.xlsx). Läuft im Browser und auf dem Server.
// Fotos sind absichtlich nicht dabei – sie bleiben nur in der App.

import { buildXlsx } from './xlsx.js';
import { CONDITION_LABEL, KIND_LABEL, STOCK_LABEL, locationIndex, placeIndex, needsRestock, stockStatus } from './inventory.js';

const byCategoryThenName = (a, b) =>
  (a.category || '').localeCompare(b.category || '', 'de') || a.name.localeCompare(b.name, 'de');
const byName = (a, b) => a.name.localeCompare(b.name, 'de', { numeric: true });

/** Erzeugt die Excel-Datei mit dem Inventar (Bytes als Uint8Array). */
export function inventoryToXlsx(items, locations = []) {
  const loc = locationIndex(locations);
  const place = placeIndex(items, locations, loc);
  const sorted = [...items].sort(byCategoryThenName);
  const kind = (i) => i.kind ?? 'geraet';
  const condition = (i) => CONDITION_LABEL[i.condition] ?? i.condition;

  const inventory = {
    name: 'Inventar',
    columns: [
      { header: 'Name', width: 34 },
      { header: 'Kategorie', width: 18 },
      { header: 'Anzahl', width: 9, type: 'number' },
      { header: 'Lagerort', width: 34 },
      { header: 'Platz', width: 16 },
      { header: 'Inventarnummer', width: 17 },
      { header: 'Hersteller', width: 16 },
      { header: 'Modell', width: 18 },
      { header: 'Seriennummer', width: 18 },
      { header: 'Zustand', width: 14 },
      { header: 'Art', width: 18 },
      { header: 'Einheit', width: 10 },
      { header: 'Mindestbestand', width: 15, type: 'number' },
      { header: 'Notizen', width: 50, type: 'wrap' },
      { header: 'Zuletzt geändert', width: 16, type: 'date' },
      { header: 'Geändert von', width: 18 },
    ],
    rows: sorted.map((i) => [
      i.name, i.category, i.quantity, place.path(i), i.locationDetail,
      i.inventoryNumber, i.manufacturer, i.model, i.serialNumber, condition(i),
      KIND_LABEL[kind(i)], kind(i) === 'verbrauch' ? i.unit || 'Stück' : '', i.minStock ?? null,
      i.notes, i.updatedAt, i.updatedBy?.name ?? '',
    ]),
  };

  // Packliste je Lagerort: Was gehört in welchen Wagen / welche Box?
  // Teile eines Sets stehen direkt hinter ihrem Lagerort, unter dem Namen des Sets.
  const order = new Map(loc.tree().map(({ location }, n) => [location.id, n]));
  const byLocation = [...items].sort((a, b) =>
    (order.get(place.locationIdOf(a)) ?? 1e9) - (order.get(place.locationIdOf(b)) ?? 1e9)
    || (place.setOf(a)?.name ?? '').localeCompare(place.setOf(b)?.name ?? '', 'de')
    || byName(a, b));
  const storage = {
    name: 'Nach Lagerort',
    columns: [
      { header: 'Lagerort', width: 40 },
      { header: 'Platz', width: 16 },
      { header: 'Gerät', width: 34 },
      { header: 'Anzahl', width: 9, type: 'number' },
      { header: 'Inventarnummer', width: 17 },
      { header: 'Zustand', width: 14 },
    ],
    rows: byLocation.map((i) => [
      place.path(i) || '(kein Lagerort)', i.locationDetail, i.name, i.quantity, i.inventoryNumber, condition(i),
    ]),
  };

  const perCategory = new Map();
  for (const i of sorted) {
    const key = i.category || 'Ohne Kategorie';
    const s = perCategory.get(key) ?? { entries: 0, pieces: 0, notOk: 0 };
    s.entries += 1;
    s.pieces += kind(i) === 'verbrauch' ? 0 : i.quantity; // Material zählt nicht als „Teile“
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

  const sheets = [inventory, storage, summary];

  // Packliste je Set/Case – zum Ausdrucken und in den Deckel kleben.
  const sets = place.sets();
  if (sets.length) {
    sheets.push({
      name: 'Sets',
      columns: [
        { header: 'Set / Case', width: 28 },
        { header: 'Lagerort des Sets', width: 30 },
        { header: 'Inhalt', width: 34 },
        { header: 'Anzahl', width: 9, type: 'number' },
        { header: 'Einheit', width: 10 },
        { header: 'Inventarnummer', width: 17 },
        { header: 'Zustand', width: 14 },
      ],
      rows: sets.flatMap((set) => {
        const where = loc.path(set.locationId) || '(kein Lagerort)';
        const contents = place.contents(set.id);
        if (!contents.length) return [[set.name, where, '(leer)', null, '', '', '']];
        return contents.map((c) => [set.name, where, c.name, c.quantity, kind(c) === 'verbrauch' ? c.unit || 'Stück' : '', c.inventoryNumber, condition(c)]);
      }),
    });
  }

  // Einkaufsliste: Verbrauchsmaterial, das leer ist oder den Mindestbestand erreicht hat.
  if (items.some((i) => kind(i) === 'verbrauch')) {
    sheets.push({
      name: 'Nachkaufen',
      columns: [
        { header: 'Material', width: 30 },
        { header: 'Bestand', width: 10, type: 'number' },
        { header: 'Mindestbestand', width: 15, type: 'number' },
        { header: 'Einheit', width: 10 },
        { header: 'Status', width: 14 },
        { header: 'Lagerort', width: 34 },
        { header: 'Notizen', width: 40, type: 'wrap' },
      ],
      rows: items.filter(needsRestock).sort(byName).map((i) => [
        i.name, i.quantity, i.minStock ?? null, i.unit || 'Stück', STOCK_LABEL[stockStatus(i)], place.path(i), i.notes,
      ]),
    });
  }

  return buildXlsx(sheets);
}
