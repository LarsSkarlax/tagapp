import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import { buildXlsx, excelDate } from '../public/shared/xlsx.js';
import { inventoryToXlsx } from '../public/shared/excel-export.js';

/** Liest die Dateien aus einem (unkomprimierten) ZIP – reicht für den Test. */
function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const files = {};
  let pos = 0;
  while (view.getUint32(pos, true) === 0x04034b50) {
    const method = view.getUint16(pos + 8, true);
    const size = view.getUint32(pos + 18, true);
    const nameLen = view.getUint16(pos + 26, true);
    const extraLen = view.getUint16(pos + 28, true);
    const name = new TextDecoder().decode(bytes.slice(pos + 30, pos + 30 + nameLen));
    const start = pos + 30 + nameLen + extraLen;
    const data = bytes.slice(start, start + size);
    files[name] = new TextDecoder().decode(method === 8 ? inflateRawSync(data) : data);
    pos = start + size;
  }
  return files;
}

test('Excel-Datei hat alle nötigen Teile', () => {
  const files = unzip(buildXlsx([{ name: 'Test', columns: [{ header: 'A' }], rows: [['x']] }]));
  for (const f of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml']) {
    assert.ok(files[f], `${f} fehlt`);
  }
});

test('Inventar-Export: Werte, Sonderzeichen, Zahlen', () => {
  const ts = '2026-11-28T10:00:00.000Z';
  const files = unzip(inventoryToXlsx([
    { name: 'Kabel <XLR> & "Co"', category: 'Kabel', quantity: 20, location: '', inventoryNumber: '', condition: 'defekt', notes: 'a\u0007b', createdAt: ts, updatedAt: ts },
  ]));
  const sheet = files['xl/worksheets/sheet1.xml'];
  assert.match(sheet, /Kabel &lt;XLR&gt; &amp; &quot;Co&quot;/);
  assert.match(sheet, /<c r="C2"><v>20<\/v><\/c>/, 'Anzahl als echte Zahl');
  assert.match(sheet, /Defekt/);
  assert.ok(!sheet.includes('\u0007'), 'Steuerzeichen entfernt');
  assert.match(files['xl/workbook.xml'], /name="Inventar".*name="Nach Kategorie"/);
});

test('Inventar-Export: Sets als Packliste, Verbrauchsmaterial zum Nachkaufen', () => {
  const ts = '2026-11-28T10:00:00.000Z';
  const base = { category: '', locationDetail: '', inventoryNumber: '', manufacturer: '', model: '', serialNumber: '', condition: 'ok', notes: '', images: [], updatedAt: ts };
  const locations = [{ id: 'l1', name: 'Technikraum', parentId: null }];
  const files = unzip(inventoryToXlsx([
    { ...base, id: 's1', name: 'Funk-Case 1', kind: 'set', quantity: 1, locationId: 'l1', setId: null },
    { ...base, id: 'i1', name: 'Handsender', kind: 'geraet', quantity: 4, locationId: null, setId: 's1' },
    { ...base, id: 'c1', name: 'Gaffa', kind: 'verbrauch', quantity: 1, unit: 'Rollen', minStock: 2, locationId: 'l1', setId: null },
    { ...base, id: 'c2', name: 'Kabelbinder', kind: 'verbrauch', quantity: 50, unit: '', minStock: 10, locationId: null, setId: null },
  ], locations));
  assert.match(files['xl/workbook.xml'], /name="Inventar".*name="Nach Lagerort".*name="Nach Kategorie".*name="Sets".*name="Nachkaufen"/);
  assert.match(files['xl/worksheets/sheet1.xml'], /Technikraum › Funk-Case 1/, 'Lagerort eines Set-Teils');
  const sets = files['xl/worksheets/sheet4.xml'];
  assert.match(sets, /Funk-Case 1.*Technikraum.*Handsender/);
  const shop = files['xl/worksheets/sheet5.xml'];
  assert.match(shop, /Gaffa/);
  assert.match(shop, /Nachkaufen/);
  assert.ok(!shop.includes('Kabelbinder'), 'Genug Kabelbinder da');
});

test('Excel-Datum', () => {
  assert.equal(excelDate('1900-01-01'), 2);
  assert.equal(excelDate('2026-11-28'), 46354);
  assert.equal(excelDate(''), null);
});

test('Tabellennamen werden bereinigt und eindeutig', () => {
  const files = unzip(buildXlsx([
    { name: 'A/B?', columns: [{ header: 'x' }], rows: [] },
    { name: 'A B ', columns: [{ header: 'x' }], rows: [] },
  ]));
  assert.match(files['xl/workbook.xml'], /name="A B".*name="A B 2"/);
});
