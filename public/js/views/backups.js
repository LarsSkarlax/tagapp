// Einstellungen › Daten und Sicherung › „Automatische Sicherung“ (nur mit Server,
// nur Admins). Der Server legt die Sicherungen nach Zeitplan in einem Ordner
// neben den Daten ab (src/backup/BackupService.js, Zeitplan in shared/backup.js).

import {
  BACKUP_FREQUENCIES, WEEKDAYS, BACKUP_KEEP_CHOICES, BACKUP_REASON_LABEL, backupSettingsText,
} from '../../shared/backup.js';
import { bytesText } from '../diagnostics.js';
import { $, esc, toast, confirmDialog, registerActions, registerChanges, fmtDateTime, icon, plural, setList, setRow } from '../ui.js';

let ctx;
const svc = () => ctx.backend.service;
const SHOWN = 8; // so viele Sicherungen stehen gleich da, der Rest hinter „Alle zeigen“
let showAll = false;

export function initBackups(context) { ctx = context; }

export async function backupBlock() {
  const { backend } = ctx;
  const note = (text) => setList('Automatische Sicherung', setRow('Macht der gemeinsame Server', text));
  if (backend.kind !== 'server') return note('Ohne Server bitte regelmäßig unten „Sicherung speichern“ nutzen.');
  if (ctx.user()?.role !== 'admin') return note('Der Server sichert die Daten regelmäßig. Einstellen und wiederherstellen können Admins.');
  let st;
  try { st = await svc().backupStatus(); } catch (err) {
    return note(`<strong class="warn">Der Server kennt noch keine automatischen Sicherungen (${esc(err.message)}). Bitte den Server aktualisieren.</strong>`);
  }
  const s = st.settings;
  const last = st.backups[0];
  const list = showAll ? st.backups : st.backups.slice(0, SHOWN);
  const field = (html) => html.replace('<select', '<select form="backup-form"').replace('<input', '<input form="backup-form"');
  const state = [
    s.enabled ? `${esc(backupSettingsText(s))}.` : 'Es werden keine automatischen Sicherungen angelegt.',
    last ? `Letzte Sicherung: ${esc(fmtDateTime(last.createdAt))}.` : 'Noch keine Sicherung vorhanden.',
    s.enabled && st.nextAt ? `Nächste ${new Date(st.nextAt) <= new Date() ? 'in Kürze' : `frühestens ${esc(fmtDateTime(st.nextAt))}`}.` : '',
  ].filter(Boolean).join(' ');
  return `
    <form id="backup-form" data-backup-form></form>
    <div id="automatische-sicherung">${setList('Automatische Sicherung', `
      ${setRow('Automatisch sichern', `${state}${st.lastError ? ` <strong class="warn">Die letzte automatische Sicherung ist fehlgeschlagen (${esc(fmtDateTime(st.lastError.at))}): ${esc(st.lastError.message)}</strong>` : ''}`,
    field(`<input type="checkbox" class="onoff" name="enabled" aria-label="Automatisch sichern" ${s.enabled ? 'checked' : ''} data-change="backup-form">`), { keep: true })}
      ${setRow('Wie oft?', 'War der Rechner zur geplanten Zeit aus, holt er die Sicherung beim nächsten Start nach. Ohne Änderungen wird keine neue angelegt.', `
        ${field(`<select name="frequency" aria-label="Wie oft?" data-change="backup-form">${BACKUP_FREQUENCIES.map((f) => `<option value="${f.id}" ${f.id === s.frequency ? 'selected' : ''}>${esc(f.label)}</option>`).join('')}</select>`)}
        ${s.frequency === 'weekly' ? field(`<select name="weekday" aria-label="Wochentag" data-change="backup-form">
          ${WEEKDAYS.map((d, i) => ({ d, i })).slice(1).concat({ d: WEEKDAYS[0], i: 0 }).map(({ d, i }) => `<option value="${i}" ${i === s.weekday ? 'selected' : ''}>${d}</option>`).join('')}
        </select>`) : field(`<input type="hidden" name="weekday" value="${s.weekday}">`)}
        ${field(['daily', 'weekly'].includes(s.frequency) ? `<input type="time" name="time" aria-label="Uhrzeit" value="${esc(s.time)}" required data-change="backup-form">` : `<input type="hidden" name="time" value="${esc(s.time)}">`)}`)}
      ${setRow('Aufheben', 'Ältere Sicherungen löscht der Server von selbst.', field(`<select name="keep" aria-label="Wie viele aufheben?" data-change="backup-form">
        ${[...new Set([...BACKUP_KEEP_CHOICES, s.keep])].sort((a, b) => a - b).map((n) => `<option value="${n}" ${n === s.keep ? 'selected' : ''}>die letzten ${n}</option>`).join('')}
      </select>`))}
      ${setRow('Jetzt sichern', 'Alles auf einmal: Daten, Benutzer, Verlauf, Papierkorb, Fotos und Datei-Anhänge.', `<button class="btn primary" data-action="backup-now">${icon('archive')} Jetzt sichern</button>`)}`,
  `Ordner auf dem Server: <code class="backup-dir">${esc(st.dir)}</code>. Kopiere ihn ab und zu auf einen USB-Stick oder in die Schul-Cloud. Fällt die Festplatte aus, sind sonst auch die Sicherungen weg.`)}</div>
    ${st.backups.length ? `
    <section class="set-list">
      <h2>Vorhandene Sicherungen <span class="count">${st.backups.length}</span></h2>
      <ul class="rows backup-list">${list.map(backupRow).join('')}</ul>
      ${st.backups.length > SHOWN ? `<p><button class="btn small" data-action="backup-show-all">${showAll ? 'Weniger zeigen' : `Alle ${st.backups.length} zeigen`}</button></p>` : ''}
    </section>` : ''}`;
}

function backupRow(b) {
  const parts = [plural(b.items, 'Gerät', 'Geräte'), plural(b.events, 'Veranstaltung', 'Veranstaltungen')];
  if (b.files) parts.push(plural(b.files, 'Datei', 'Dateien'));
  return `
    <li class="backup-entry">
      <div class="row-main">
        <strong>${esc(fmtDateTime(b.createdAt))}</strong>
        <span class="sub">${esc(BACKUP_REASON_LABEL[b.reason] ?? b.reason)}${b.by ? ` (${esc(b.by.name)})` : ''}: ${parts.join(', ')}, ${esc(bytesText(b.bytes))}</span>
      </div>
      <div class="row-side">
        <a class="btn small" href="${esc(svc().backupDownloadUrl(b.name))}" download title="Nur die Daten als JSON-Datei, ohne Fotos und Anhänge">Herunterladen</a>
        <button class="btn small" data-action="backup-restore" data-name="${esc(b.name)}" data-when="${esc(fmtDateTime(b.createdAt))}">Wiederherstellen</button>
        <button class="btn small danger icon-only" data-action="backup-delete" data-name="${esc(b.name)}" data-when="${esc(fmtDateTime(b.createdAt))}" aria-label="Sicherung vom ${esc(fmtDateTime(b.createdAt))} löschen">${icon('trash')}</button>
      </div>
    </li>`;
}

registerChanges({
  'backup-form': async (el) => {
    const f = el.form ?? $('[data-backup-form]');
    if (f.elements.time && !f.elements.time.checkValidity()) return;
    try {
      const st = await svc().setBackupSettings({
        enabled: f.elements.enabled.checked,
        frequency: f.elements.frequency.value,
        weekday: Number(f.elements.weekday.value),
        time: f.elements.time.value,
        keep: Number(f.elements.keep.value),
      });
      toast(st.settings.enabled ? `Automatische Sicherung: ${backupSettingsText(st.settings)}.` : 'Automatische Sicherung ist aus.');
    } catch (err) { ctx.handleError(err); }
    ctx.render();
  },
});

registerActions({
  'backup-now': async (el) => {
    el.disabled = true;
    try {
      const b = await svc().createBackup();
      toast(`Sicherung angelegt (${bytesText(b.bytes)}).`);
    } finally { el.disabled = false; }
    ctx.render();
  },
  'backup-show-all': () => { showAll = !showAll; ctx.render(); },
  'backup-restore': async (el) => {
    const ok = await confirmDialog(`Den Stand vom ${el.dataset.when} wiederherstellen? Alles, was seitdem geändert wurde, wird ersetzt. Vorher legt der Server automatisch eine Sicherung des jetzigen Stands an, du kannst also zurück.`, 'Wiederherstellen', true);
    if (!ok) return;
    const res = await svc().restoreBackup(el.dataset.name);
    toast(`Stand vom ${el.dataset.when} wiederhergestellt (${plural(res.items, 'Gerät', 'Geräte')}, ${plural(res.events, 'Veranstaltung', 'Veranstaltungen')}).`);
    await ctx.backend.refreshSession();
    ctx.render();
  },
  'backup-delete': async (el) => {
    if (!(await confirmDialog(`Sicherung vom ${el.dataset.when} löschen?`, 'Löschen', true))) return;
    await svc().deleteBackup(el.dataset.name);
    toast('Sicherung gelöscht.');
    ctx.render();
  },
});
