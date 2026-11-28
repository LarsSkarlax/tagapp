// Bereich „Einstellungen“: Speicherort, Datei, Sicherung, Installation.

import { getStorageMode, setStorageMode } from '../backend.js';
import { LinkedFile, canLinkFile, downloadJson, pickJsonFile } from '../storage/file-sync.js';
import { actions, esc, today, toast, confirmDialog, registerActions, registerChanges } from '../ui.js';

export const linkedFile = new LinkedFile();
let ctx; // { backend, render, renderStatus, handleError }

export function initSettings(context) { ctx = context; }

export async function viewSettings() {
  const { backend } = ctx;
  const mode = getStorageMode();
  const fileBlock = backend.kind !== 'local' ? '' : canLinkFile() ? `
    <section class="card pad">
      <h2>Mit Datei arbeiten</h2>
      <p class="muted small">Chrome und Edge können direkt in eine Datei speichern (z. B. in einem OneDrive- oder Schul-Ordner). Jede Änderung wird sofort hineingeschrieben.</p>
      ${linkedFile.status === 'linked' ? `<p>Verbunden mit <strong>${esc(linkedFile.name)}</strong>${linkedFile.lastSaved ? `, zuletzt gespeichert ${linkedFile.lastSaved.toLocaleTimeString('de-DE')}` : ''}.</p>
        <button class="btn" data-action="unlink-file">Trennen</button>`
      : linkedFile.status === 'needs-permission' ? `<p>Die Datei <strong>${esc(linkedFile.name)}</strong> braucht erneut deine Erlaubnis.</p>
        <button class="btn primary" data-action="regain-file">Wieder verbinden</button> <button class="btn" data-action="unlink-file">Trennen</button>`
      : '<button class="btn primary" data-action="open-file">Datei öffnen …</button> <button class="btn" data-action="new-file">Neue Datei anlegen …</button>'}
    </section>` : `
    <section class="card pad">
      <h2>Mit Datei arbeiten</h2>
      <p class="muted small">Dieser Browser kann nicht direkt in eine Datei speichern (das geht nur in Chrome/Edge am Computer). Die Daten liegen sicher im Speicher dieses Geräts. Nutze „Sicherung speichern“, um eine Datei zu erhalten, z. B. für iCloud oder zum Weitergeben.</p>
    </section>`;

  return `
    <h1>Einstellungen</h1>
    <section class="card pad">
      <h2>Wo liegen die Daten?</h2>
      <p>Aktuell: <strong>${backend.kind === 'server' ? 'auf dem gemeinsamen Server (alle Geräte sehen dasselbe)' : 'nur auf diesem Gerät'}</strong>.</p>
      ${backend.serverWanted ? '<p class="warn">Der Server ist gerade nicht erreichbar, deshalb wird lokal gearbeitet.</p>' : ''}
      <label class="radio"><input type="radio" name="mode" value="auto" data-change="storage-mode" ${mode === 'auto' ? 'checked' : ''}> Automatisch (Server, wenn vorhanden)</label>
      <label class="radio"><input type="radio" name="mode" value="local" data-change="storage-mode" ${mode === 'local' ? 'checked' : ''}> Immer nur auf diesem Gerät</label>
    </section>
    ${fileBlock}
    <section class="card pad">
      <h2>Sicherung</h2>
      <p class="muted small">Speichert alles (Inventar und Veranstaltungen) als JSON-Datei bzw. stellt eine Sicherung wieder her. Beim Einlesen wird der aktuelle Stand ersetzt. Für eine Tabelle zum Weitergeben gibt es im Inventar den Excel-Export.</p>
      <button class="btn" data-action="export-json">Sicherung speichern</button>
      <button class="btn" data-action="import-json">Sicherung einlesen …</button>
    </section>
    <section class="card pad">
      <h2>Als App installieren</h2>
      <p class="muted small"><strong>iPad/iPhone:</strong> In Safari auf „Teilen“ → „Zum Home-Bildschirm“. <strong>Android:</strong> In Chrome im Menü „App installieren“. <strong>Windows/Mac:</strong> In Chrome/Edge rechts in der Adressleiste auf das Installieren-Symbol.</p>
    </section>`;
}

/** Nach jeder eigenen Änderung: in die verbundene Datei schreiben. */
export async function syncFile() {
  const { backend } = ctx;
  if (backend.kind !== 'local' || linkedFile.status !== 'linked') return;
  const ok = await linkedFile.write(await backend.service.exportData());
  if (!ok) toast('Konnte nicht in die Datei speichern. Unter Einstellungen wieder verbinden.', 'error');
  ctx.renderStatus();
}

registerActions({
  'export-json': async () => downloadJson(await ctx.backend.service.exportData(), `Inventar-Sicherung-${today()}.json`),
  'import-json': async () => {
    const data = await pickJsonFile();
    if (!data) return;
    const events = (data.events ?? data.checks ?? []).length;
    if (!(await confirmDialog(`Sicherung mit ${data.items?.length ?? 0} Geräten und ${events} Veranstaltungen einlesen? Der aktuelle Stand wird ersetzt.`, 'Einlesen', true))) return;
    await ctx.backend.service.importData(data);
    toast('Sicherung eingelesen.');
  },
  'open-file': async () => {
    const data = await linkedFile.openExisting();
    await ctx.backend.service.importData(data);
    toast(`Datei ${linkedFile.name} geöffnet.`);
  },
  'new-file': async () => {
    await linkedFile.createNew(await ctx.backend.service.exportData());
    toast(`Gespeichert in ${linkedFile.name}.`);
    ctx.render();
  },
  'regain-file': async () => {
    if (await linkedFile.regainPermission()) { await syncFile(); toast('Datei wieder verbunden.'); }
    ctx.render();
  },
  'unlink-file': async () => { await linkedFile.unlink(); ctx.render(); },
  'storage-status': async () => {
    if (linkedFile.status === 'needs-permission') await actions['regain-file']();
    else location.hash = '#/einstellungen';
  },
});

registerChanges({
  'storage-mode': (el) => { setStorageMode(el.value); location.reload(); },
});
