import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { parseSettings, lanAddresses, urlFor, shouldOpenBrowser, SETTINGS_TEMPLATE } from '../src/windows/helpers.js';
import { readConfig } from '../src/run.js';

test('einstellungen.txt: Kommentare, Anführungszeichen, Windows-Zeilenenden', () => {
  const s = parseSettings('# PORT=1\r\nPORT=3001\r\n setup_code = "ABC" \r\nKAPUTT\r\nLEER=\r\n=x\r\n');
  assert.deepEqual(s, { PORT: '3001', SETUP_CODE: 'ABC' });
  assert.deepEqual(parseSettings(SETTINGS_TEMPLATE), {}, 'Vorlage ändert nichts, alles ist auskommentiert');
});

test('Netzwerk-Adressen: echtes WLAN zuerst, virtuelle und interne nach hinten bzw. weg', () => {
  const list = lanAddresses({
    'Loopback Pseudo-Interface 1': [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
    'vEthernet (WSL)': [{ family: 'IPv4', address: '172.20.48.1', internal: false }],
    'Ethernet 2': [{ family: 'IPv4', address: '169.254.10.2', internal: false }],
    WLAN: [
      { family: 'IPv6', address: 'fe80::1', internal: false },
      { family: 'IPv4', address: '192.168.178.23', internal: false },
    ],
  });
  assert.deepEqual(list.map((a) => a.address), ['192.168.178.23', '172.20.48.1', '169.254.10.2']);
  assert.equal(list[0].name, 'WLAN');
});

test('Adresse und Browser öffnen', () => {
  assert.equal(urlFor('192.168.0.5', 3000), 'http://192.168.0.5:3000');
  assert.equal(urlFor('192.168.0.5', 80), 'http://192.168.0.5');
  assert.equal(shouldOpenBrowser(undefined, false), true);
  assert.equal(shouldOpenBrowser(undefined, true), false);
  assert.equal(shouldOpenBrowser('immer', true), true);
  assert.equal(shouldOpenBrowser('nie', false), false);
});

test('readConfig: Einstellungen schlagen die Vorgaben der EXE', () => {
  const exeDefaults = { HOST: '0.0.0.0', DATA_FILE: path.join('C:', 'AG', 'Technik-AG-Daten', 'inventar.json') };
  const a = readConfig({}, exeDefaults);
  assert.equal(a.host, '0.0.0.0');
  assert.equal(a.port, 3000);
  assert.equal(a.imageDir, path.join('C:', 'AG', 'Technik-AG-Daten', 'bilder'));
  assert.match(a.setupCode, /^[0-9A-F]{10}$/);
  const b = readConfig({ HOST: '127.0.0.1', PORT: '8080', SETUP_CODE: 'X1', PUBLIC_READ: 'ja' }, exeDefaults);
  assert.deepEqual([b.host, b.port, b.setupCode, b.publicRead], ['127.0.0.1', 8080, 'X1', true]);
  const c = readConfig({});
  assert.equal(c.host, '127.0.0.1', 'npm start bleibt wie bisher nur auf diesem Rechner');
  assert.equal(c.dataFile, 'data/inventar.json');
});
