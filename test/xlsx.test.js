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
