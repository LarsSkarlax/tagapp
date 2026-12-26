// Jeder Test bekommt einen eigenen Server mit leeren Daten in einem temporären Ordner.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test as base, expect } from '@playwright/test';
import { readConfig, startServer } from '../src/run.js';
import { APP_VERSION } from '../public/shared/releases.js';

export { expect };
export const PASSWORD = 'richtig-lang';
export const SETUP_CODE = 'TEST-CODE';

export const test = base.extend({
  server: async ({}, use) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tag-e2e-'));
    const config = readConfig({ PORT: '0', DATA_FILE: path.join(dir, 'inventar.json'), SETUP_CODE });
    const started = await startServer(config);
    config.port = started.port; // nach pause() wieder unter derselben Adresse
    const url = `http://localhost:${started.port}`;
    let token = '';
    let up = true;
    const api = async (method, route, body) => {
      const res = await fetch(`${url}/api${route}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(`${method} ${route}: ${data.error}`);
      return data;
    };
    await use({
      url,
      api,
      /** Legt den Admin „Mia“ an, ohne die Oberfläche. */
      async setup() { ({ token } = await api('POST', '/auth/setup', { displayName: 'Mia', username: 'mia', password: PASSWORD, setupCode: SETUP_CODE })); },
      /** Dieses Gerät ist schon als Mia angemeldet. */
      async signIn(page) {
        await page.addInitScript(([t, v]) => {
          if (localStorage.getItem('test-angemeldet')) return; // nur beim ersten Laden, danach gilt, was die App tut
          localStorage.setItem('test-angemeldet', '1');
          localStorage.setItem('technik-inventar:token', t);
          localStorage.setItem('technik-inventar:seen-version', String(v));
        }, [token, APP_VERSION]);
      },
      async down() { up = false; await started.pause(); },
      async back() { await started.resume(); up = true; },
    });
    started.app.locals.liveHub.close();
    if (up) await started.pause();
    await fs.rm(dir, { recursive: true, force: true });
  },
});

/** Eine Veranstaltung heute mit drei Bausteinen für Licht und Ton. */
export async function createShow({ api }) {
  const event = await api('POST', '/events', { title: 'Winterkonzert', date: new Date().toISOString().slice(0, 10) });
  const cues = [
    { type: 'programm', title: 'Begrüßung', duration: '2', blocks: [{ team: 'Licht', text: 'Spot an' }] },
    { type: 'musik', title: 'Chor', duration: '3:30', blocks: [{ team: 'Ton', text: 'Chor-Mikros auf' }] },
    { type: 'programm', title: 'Zugabe', blocks: [{ team: 'Licht', text: 'Alles bunt' }] },
  ];
  for (const cue of cues) await api('POST', `/events/${event.id}/cues`, cue);
  return api('GET', `/events/${event.id}`);
}
