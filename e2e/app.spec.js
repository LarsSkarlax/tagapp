import { test, expect, createShow, PASSWORD, SETUP_CODE } from './fixtures.js';

const main = (page) => page.locator('main');

test('Ersten Admin anlegen, abmelden, wieder anmelden', async ({ page, server }) => {
  await page.goto(server.url);
  const dialog = page.locator('#login-dialog');
  await expect(dialog.getByRole('heading', { name: 'Ersten Admin anlegen' })).toBeVisible();
  await dialog.getByLabel('Dein Name').fill('Mia');
  await dialog.getByLabel('Benutzername').fill('mia');
  await dialog.locator('[name=password]').fill(PASSWORD);
  await dialog.locator('[name=password2]').fill(PASSWORD);
  await dialog.getByLabel('Einrichtungs-Code').fill(SETUP_CODE);
  await dialog.getByRole('button', { name: 'Anlegen und anmelden' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('body')).not.toHaveClass(/locked/);

  await page.evaluate(() => { localStorage.removeItem('technik-inventar:token'); });
  await page.context().clearCookies();
  await page.reload();
  await expect(dialog.getByRole('heading', { name: 'Anmelden' })).toBeVisible();
  await dialog.getByLabel('Benutzername').fill('mia');
  await dialog.locator('[name=password]').fill('falsch-falsch');
  await dialog.getByRole('button', { name: 'Anmelden' }).click();
  await expect(page.locator('.toast-error')).toBeVisible();
  await dialog.locator('[name=password]').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Anmelden' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('body')).not.toHaveClass(/locked/);
});

test('Veranstaltung und Ablauf anlegen, nichts geht beim Schließen verloren', async ({ page, server }) => {
  await server.setup();
  await server.signIn(page);
  await page.goto(`${server.url}/#/veranstaltungen`);
  await main(page).locator('[data-action="new-event"]').first().click();
  const dialog = page.locator('#event-dialog');
  await dialog.locator('[name=title]').fill('Winterkonzert');

  // Esc fragt nach, „Weiter bearbeiten“ behält alles.
  await page.keyboard.press('Escape');
  const ask = page.locator('#confirm');
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Weiter bearbeiten' }).click();
  await expect(ask).toBeHidden();
  await expect(dialog.locator('[name=title]')).toHaveValue('Winterkonzert');
  await dialog.locator('button[type=submit]').click();
  await expect(dialog).toBeHidden();
  await expect(main(page)).toContainText('Winterkonzert');

  const [event] = await server.api('GET', '/events');
  await page.goto(`${server.url}/#/veranstaltungen/${event.id}/ablauf`);
  await main(page).locator('[data-action="add-cue"][data-type="programm"]').click();
  const cue = page.locator('#cue-dialog');
  await cue.locator('[name=title]').fill('Begrüßung');
  await cue.locator('[name=notes]').fill('Schulleitung spricht zuerst');

  // Seite neu geladen (oder Akku leer): Der Entwurf ist noch da.
  await page.waitForTimeout(600);
  page.on('dialog', (d) => d.accept());
  await page.reload();
  await main(page).locator('[data-action="add-cue"][data-type="programm"]').click();
  await cue.getByRole('button', { name: 'Entwurf einsetzen' }).click();
  await expect(cue.locator('[name=notes]')).toHaveValue('Schulleitung spricht zuerst');
  await cue.locator('button[type=submit]').click();
  await expect(cue).toBeHidden();
  await expect(main(page).locator('.cue-title', { hasText: 'Begrüßung' })).toBeVisible();

  // Gespeichert: kein Entwurf mehr. Ohne Änderung schließt Esc sofort.
  await main(page).locator('[data-action="add-cue"][data-type="programm"]').click();
  await expect(cue).toBeVisible();
  await expect(cue.locator('.draft-offer')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(cue).toBeHidden();
  await expect(ask).toBeHidden();

  // Verwerfen heißt weg.
  await main(page).locator('[data-action="add-cue"][data-type="programm"]').click();
  await cue.locator('[name=title]').fill('Doch nicht');
  await cue.getByRole('button', { name: 'Abbrechen' }).click();
  await ask.getByRole('button', { name: 'Verwerfen' }).click();
  await expect(cue).toBeHidden();
  await main(page).locator('[data-action="add-cue"][data-type="programm"]').click();
  await expect(cue).toBeVisible();
  await expect(cue.locator('.draft-offer')).toHaveCount(0);
});

test('Entwurf bleibt, wenn jemand anderes denselben Baustein geändert hat', async ({ page, server }) => {
  await server.setup();
  const event = await createShow(server);
  const [first] = event.cues;
  await server.signIn(page);
  await page.goto(`${server.url}/#/veranstaltungen/${event.id}/ablauf`);
  const edit = main(page).locator(`.cue[data-cue="${first.id}"] [data-action="edit-cue"]`);
  await edit.click();
  const cue = page.locator('#cue-dialog');
  await cue.locator('[name=notes]').fill('Mein langer Text');
  await server.api('PUT', `/events/${event.id}/cues/${first.id}`, { title: 'Begrüßung neu', version: first.version });
  await cue.locator('button[type=submit]').click();
  await expect(cue).toBeHidden();
  await expect(page.locator('.toast-error')).toContainText('Entwurf');
  await edit.click();
  await cue.getByRole('button', { name: 'Entwurf einsetzen' }).click();
  await expect(cue.locator('[name=notes]')).toHaveValue('Mein langer Text');
  await cue.locator('button[type=submit]').click();
  await expect(cue).toBeHidden();
  const saved = await server.api('GET', `/events/${event.id}`);
  expect(saved.cues[0].notes).toBe('Mein langer Text');
});

test('Bereit melden, GO auf zwei Geräten, echte Zeiten', async ({ page: regie, browser, server }) => {
  await server.setup();
  const event = await createShow(server);
  await server.signIn(regie);
  const context = await browser.newContext();
  const crew = await context.newPage();
  await server.signIn(crew);
  await regie.goto(`${server.url}/#/live/${event.id}/regie`);
  await crew.goto(`${server.url}/#/live/${event.id}`);

  await expect(regie.locator('.lv-ready-head')).toContainText('Noch kein Team');
  await crew.getByRole('button', { name: 'Licht bereit melden' }).click();
  await expect(regie.locator('.lv-ready-head')).toContainText('Es fehlt noch: Ton');
  await expect(regie.locator('.go-sub')).toContainText('Ton noch nicht bereit');
  await crew.getByRole('button', { name: 'Ton bereit melden' }).click();
  await expect(regie.locator('.lv-ready-head')).toContainText('Alle Teams sind bereit');

  await regie.locator('[data-action="live-next"]').click();
  await expect(crew.locator('.lv-now h2')).toHaveText('Begrüßung');

  // Ab jetzt lädt beim Weiterschalten kein Gerät etwas nach, die Regie schickt nur den Klick.
  await crew.waitForTimeout(500);
  const requests = { regie: [], crew: [] };
  for (const [name, page] of [['regie', regie], ['crew', crew]]) {
    page.on('request', (r) => { if (r.url().includes('/api/')) requests[name].push(`${r.method()} ${new URL(r.url()).pathname}`); });
  }
  await regie.locator('[data-action="live-next"]').click();
  await expect(crew.locator('.lv-now h2')).toHaveText('Chor');
  await expect(regie.locator('.lv-now h2')).toHaveText('Chor');
  await regie.locator('[data-action="live-prev"]').click();
  await expect(crew.locator('.lv-now h2')).toHaveText('Begrüßung');
  await regie.waitForTimeout(500);
  expect(requests.crew).toEqual([]);
  expect(requests.regie).toEqual(Array(2).fill(`POST /api/events/${event.id}/live`));

  // Ein Baustein muss länger als fünf Sekunden laufen, sonst gilt er als durchgeschaltet.
  await regie.waitForTimeout(5500);
  await regie.locator('[data-action="live-stop"]').click();
  await regie.locator('#confirm-ok').click();
  await expect(crew.locator('.lv-now')).toContainText('Beendet');
  await regie.getByRole('link', { name: 'Echte Zeiten ansehen' }).click();
  const row = regie.locator('.run-table tr', { hasText: 'Begrüßung' });
  await expect(row.locator('.run-diff')).toHaveText(/^−1:\d\d$/);
  await regie.locator('[data-action="run-apply"]').click();
  await expect(regie.locator('.toast').last()).toContainText('in den Ablauf übernommen');
  const saved = await server.api('GET', `/events/${event.id}`);
  expect(saved.cues[0].durationSec).toBeGreaterThanOrEqual(5);
  expect(saved.cues[0].durationSec).toBeLessThan(40);
  expect(saved.cues[1].durationSec).toBe(210);
  await context.close();
});

test('Bausteine am Griff ziehen, auch in einen zugeklappten Akt', async ({ page, server }) => {
  await server.setup();
  const event = await createShow(server);
  await server.api('POST', `/events/${event.id}/cues`, { type: 'abschnitt', title: 'Akt 2' });
  await server.api('POST', `/events/${event.id}/cues`, { type: 'szene', title: 'Balkon' });
  await server.signIn(page);
  await page.goto(`${server.url}/#/veranstaltungen/${event.id}/ablauf`);
  const titles = page.locator('.cue-list .cue-title');
  const row = (title) => page.locator('.cue-list > li', { hasText: title });
  const drag = async (from, to, { part = 0.9, drop = true } = {}) => {
    await row(from).locator('.cue-grip').hover();
    await page.mouse.down(); // ab hier zeichnet die App nicht mehr neu
    const b = await row(to).boundingBox();
    await page.mouse.move(b.x + 20, b.y + b.height * part, { steps: 6 });
    await expect(page.locator('.cue-ghost')).toContainText(from);
    if (drop) await page.mouse.up();
  };
  await expect(titles).toHaveText(['Begrüßung', 'Chor', 'Zugabe', 'Akt 2', 'Balkon']);
  await drag('Begrüßung', 'Zugabe');
  await expect(titles).toHaveText(['Chor', 'Zugabe', 'Begrüßung', 'Akt 2', 'Balkon']);
  await expect.poll(async () => (await server.api('GET', `/events/${event.id}`)).cues.map((c) => c.title)).toEqual(['Chor', 'Zugabe', 'Begrüßung', 'Akt 2', 'Balkon']);

  // Esc bricht ab.
  await drag('Begrüßung', 'Chor', { part: 0.1, drop: false });
  await page.keyboard.press('Escape');
  await expect(page.locator('.cue-ghost')).toHaveCount(0);
  await page.mouse.up();
  await expect(titles).toHaveText(['Chor', 'Zugabe', 'Begrüßung', 'Akt 2', 'Balkon']);

  // Zugeklappter Akt: Der Baustein kommt ans Ende, der Akt klappt auf.
  await row('Akt 2').locator('[data-action="toggle-section"]').click();
  await expect(row('Balkon')).toBeHidden();
  await drag('Chor', 'Akt 2');
  await expect(titles).toHaveText(['Zugabe', 'Begrüßung', 'Akt 2', 'Balkon', 'Chor']);
  await expect(row('Balkon')).toBeVisible();

  // Kommt beim Ziehen eine Änderung von jemand anderem an, bleibt der Baustein am Finger.
  await page.route(`**/api/events/${event.id}`, async (route) => { await new Promise((r) => { setTimeout(r, 400); }); await route.continue(); });
  const loading = page.waitForRequest(`**/api/events/${event.id}`);
  await server.api('PUT', `/events/${event.id}`, { title: 'Sommerkonzert', version: event.version });
  await loading;
  await drag('Chor', 'Begrüßung', { drop: false });
  await page.waitForTimeout(800);
  await expect(page.locator('.cue-ghost')).toHaveText('Chor');
  await page.mouse.up();
  await expect(titles).toHaveText(['Zugabe', 'Begrüßung', 'Chor', 'Akt 2', 'Balkon']);
  await expect(main(page)).toContainText('Sommerkonzert');
  await page.unroute(`**/api/events/${event.id}`);
  await drag('Chor', 'Balkon');
  await expect(titles).toHaveText(['Zugabe', 'Begrüßung', 'Akt 2', 'Balkon', 'Chor']);

  // Der Akt nimmt seine Bausteine mit.
  await server.api('POST', `/events/${event.id}/cues`, { type: 'abschnitt', title: 'Finale' });
  await expect(titles).toHaveCount(6);
  await drag('Akt 2', 'Finale');
  await expect(titles).toHaveText(['Zugabe', 'Begrüßung', 'Finale', 'Akt 2', 'Balkon', 'Chor']);
  const saved = await server.api('GET', `/events/${event.id}`);
  expect(saved.cues.map((c) => c.title)).toEqual(['Zugabe', 'Begrüßung', 'Finale', 'Akt 2', 'Balkon', 'Chor']);
});

test('Dateien an der Veranstaltung: hochladen, ansehen, löschen', async ({ page, server }) => {
  await server.setup();
  const event = await createShow(server);
  await server.signIn(page);
  await page.goto(`${server.url}/#/veranstaltungen/${event.id}/dateien`);
  await page.locator('#attachment-input').waitFor({ state: 'attached' });
  const chooser = page.waitForEvent('filechooser');
  await main(page).locator('[data-action="add-attachment"]').click();
  await (await chooser).setFiles([
    { name: 'Raumplan.txt', mimeType: 'text/plain', buffer: Buffer.from('Bühne links, Pult hinten') },
    { name: 'Folien.pptx', mimeType: 'application/octet-stream', buffer: Buffer.from('PK') },
  ]);
  await expect(main(page).locator('.attachments > li')).toHaveCount(2);
  await main(page).locator('[data-action="show-attachment"]').click();
  await expect(page.locator('#attachment-dialog pre')).toHaveText('Bühne links, Pult hinten');
  await page.keyboard.press('Escape');
  const download = page.waitForEvent('download');
  await main(page).locator('a[aria-label="Folien.pptx herunterladen"]').click();
  expect((await download).suggestedFilename()).toBe('Folien.pptx');
  await main(page).locator('[aria-label="Raumplan.txt löschen"]').click();
  await page.locator('#confirm-ok').click();
  await expect(main(page).locator('.attachments > li')).toHaveCount(1);
  expect((await server.api('GET', `/events/${event.id}`)).attachments.map((a) => a.name)).toEqual(['Folien.pptx']);
});

test('Rückkontrolle abhaken und abschließen', async ({ page, server }) => {
  await server.setup();
  const item = await server.api('POST', '/items', { name: 'Funkmikro', quantity: 2, category: 'Ton' });
  const event = await server.api('POST', '/events', { title: 'Theater', date: '2026-01-10', itemIds: [item.id] });
  await server.signIn(page);
  await page.goto(`${server.url}/#/veranstaltungen/${event.id}/rueckkontrolle`);
  await main(page).locator('[data-action="set-status"][data-status="vorhanden"]').first().click();
  await expect(main(page).locator('[data-action="set-status"][data-status="vorhanden"].on')).toBeVisible();
  await main(page).locator('[data-action="complete-return-check"]').click();
  await page.locator('#complete-dialog button[type=submit]').click();
  await expect(main(page)).toContainText('Abgeschlossen am');
  const saved = await server.api('GET', `/events/${event.id}`);
  expect(saved.items[0].status).toBe('vorhanden');
  expect(saved.returnCheck.completedAt).toBeTruthy();
});

test('Server kurz weg: Die App wartet und bleibt angemeldet', async ({ page, server }) => {
  await server.setup();
  const event = await createShow(server);
  await server.signIn(page);
  await page.goto(`${server.url}/#/start`);
  await expect(main(page)).toContainText('Winterkonzert');
  await page.goto(`${server.url}/#/veranstaltungen`);
  // Der Offline-Speicher muss die App ausliefern können, wenn der Server weg ist.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => caches.keys()));
  await page.reload();
  await expect(main(page)).toContainText('Winterkonzert');
  await page.goto(`${server.url}/#/start`);
  await expect(main(page)).toContainText('Zuletzt geändert');
  await page.goto(`${server.url}/#/veranstaltungen`);

  await server.down();
  // Weiter blättern geht mit dem zuletzt geladenen Stand.
  await page.goto(`${server.url}/#/start`);
  await expect(main(page)).toContainText('Winterkonzert');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Server nicht erreichbar' })).toBeVisible();
  await server.back();
  await expect(main(page)).toContainText('Winterkonzert', { timeout: 15_000 });
  await expect(page.locator('body')).not.toHaveClass(/locked/);
  await expect(page.locator('#login-dialog')).toBeHidden();
  expect(event.id).toBeTruthy();
});
