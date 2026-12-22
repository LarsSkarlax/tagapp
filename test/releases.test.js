// „Was ist neu“: Version, Neuigkeiten und Service Worker müssen zusammenpassen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { APP_VERSION, RELEASES, releasesSince } from '../public/shared/releases.js';

test('APP_VERSION passt zu sw.js und zum neuesten Eintrag', async () => {
  const sw = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
  assert.equal(/const VERSION = 'v(\d+)'/.exec(sw)?.[1], String(APP_VERSION), 'VERSION in sw.js = APP_VERSION');
  assert.equal(RELEASES[0].version, APP_VERSION, 'oben in RELEASES steht die aktuelle Version');
  for (const file of ['shared/releases.js', 'js/whatsnew.js', 'js/diagnostics.js', 'js/views/status.js']) assert.ok(sw.includes(`'${file}'`), file);
});

test('Neuigkeiten sind absteigend sortiert und vollständig', () => {
  for (let i = 1; i < RELEASES.length; i++) assert.ok(RELEASES[i - 1].version > RELEASES[i].version);
  for (const r of RELEASES) {
    assert.match(r.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(r.title && r.items.length, `Version ${r.version}`);
  }
  assert.deepEqual(releasesSince(APP_VERSION), []);
  // Versionen dürfen Lücken haben (parallele Pull Requests zählen verschieden hoch).
  assert.deepEqual(releasesSince(RELEASES[2].version).map((r) => r.version), [RELEASES[0].version, RELEASES[1].version]);
});
