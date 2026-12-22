// Einstellungen › Daten & Sicherung › „Automatische Sicherung“ (nur mit Server,
// nur Admins). Der Server legt die Sicherungen nach Zeitplan in einem Ordner
// neben den Daten ab (src/backup/BackupService.js, Zeitplan in shared/backup.js).

import {
  BACKUP_FREQUENCIES, WEEKDAYS, BACKUP_KEEP_CHOICES, BACKUP_REASON_LABEL, backupSettingsText,
} from '../../shared/backup.js';
import { bytesText } from '../diagnostics.js';
import { $, esc, toast, confirmDialog, registerActions, registerChanges, fmtDateTime, icon, plural } from '../ui.js';

let ctx;
const svc = () => ctx.backend.service;
const SHOWN = 8; // so viele Sicherungen stehen gleich da, der Rest hinter „Alle zeigen“
let showAll = false;

export function initBackups(context) { ctx = context; }

export async function backupBlock() {
  const { backend } = ctx;
  if (backend.kind !== 'server') {
    return `
      <section class="card pad">
        <h2>Automatische Sicherung</h2>
        <p class="muted small">Automatische Sicherungen macht der gemeinsame Server. Ohne Server bitte regelmäßig unten „Sicherung speichern“ nutzen.</p>
      </section>`;
  }
  if (ctx.user()?.role !== 'admin') {
    return `
      <section class="card pad">
        <h2>Automatische Sicherung</h2>
        <p class="muted small">Der Server sichert die Daten regelmäßig. Einstellen und wiederherstellen können Admins.</p>
      </section>`;
  }
  let st;
  try { st = await svc().backupStatus(); } catch (err) {
    return `<section class="card pad"><h2>Automatische Sicherung</h2><p class="warn">Der Server kennt noch keine automatischen Sicherungen (${esc(err.message)}). Bitte den Server aktualisieren.</p></section>`;
  }
  const s = st.settings;
  const last = st.backups[0];
  const list = showAll ? st.backups : st.backups.slice(0, SHOWN);
  return `
    <section class="card pad backup-card" id="automatische-sicherung">
      <h2>Automatische Sicherung</h2>
      <p class="muted small">Der Server speichert regelmäßig <strong>alles</strong>: Daten, Benutzer, Verlauf, Papierkorb, Fotos und Datei-Anhänge. War der Rechner zur geplanten Zeit aus, holt er die Sicherung beim nächsten Start nach. Hat sich seit der letzten Sicherung nichts geändert, wird keine neue angelegt.</p>
      <p class="backup-state ${s.enabled ? '' : 'warn'}">
        ${s.enabled ? `<strong>An:</strong> ${esc(backupSettingsText(s))}.` : '<strong>Aus.</strong> Es werden keine automatischen Sicherungen angelegt.'}
        ${last ? `<br>Letzte Sicherung: ${esc(fmtDateTime(last.createdAt))}.` : '<br>Noch keine Sicherung vorhanden.'}
        ${s.enabled && st.nextAt ? ` Nächste ${new Date(st.nextAt) <= new Date() ? 'in Kürze' : `frühestens ${esc(fmtDateTime(st.nextAt))}`}.` : ''}
      </p>
      ${st.lastError ? `<p class="warn small">Die letzte automatische Sicherung ist fehlgeschlagen (${esc(fmtDateTime(st.lastError.at))}): ${esc(st.lastError.message)}</p>` : ''}
      <form class="backup-form" data-backup-form>
        <label class="check-option"><input type="checkbox" name="enabled" ${s.enabled ? 'checked' : ''} data-change="backup-form"> Automatisch sichern</label>
        <div class="row backup-row">
          <label>Wie oft?<select name="frequency" data-change="backup-form">
            ${BACKUP_FREQUENCIES.map((f) => `<option value="${f.id}" ${f.id === s.frequency ? 'selected' : ''}>${esc(f.label)}</option>`).join('')}
          </select></label>
          ${s.frequency === 'weekly' ? `<label>Wochentag<select name="weekday" data-change="backup-form">
            ${WEEKDAYS.map((d, i) => ({ d, i })).slice(1).concat({ d: WEEKDAYS[0], i: 0 }).map(({ d, i }) => `<option value="${i}" ${i === s.weekday ? 'selected' : ''}>${d}</option>`).join('')}
          </select></label>` : `<input type="hidden" name="weekday" value="${s.weekday}">`}
          ${['daily', 'weekly'].includes(s.frequency) ? `<label>Uhrzeit<input type="time" name="time" value="${esc(s.time)}" required data-change="backup-form"></label>` : `<input type="hidden" name="time" value="${esc(s.time)}">`}
          <label>Aufheben<select name="keep" data-change="backup-form">
            ${[...new Set([...BACKUP_KEEP_CHOICES, s.keep])].sort((a, b) => a - b).map((n) => `<option value="${n}" ${n === s.keep ? 'selected' : ''}>die letzten ${n}</option>`).join('')}
          </select></label>
        </div>
      </form>
      <p class="muted small">Ordner auf dem Server: <code class="backup-dir">${esc(st.dir)}</code><br>Tipp: Diesen Ordner zusätzlich ab und zu auf einen USB-Stick oder in die Schul-Cloud kopieren. Fällt die Festplatte aus, sind sonst auch die Sicherungen weg.</p>
      <button class="btn primary" data-action="backup-now">${icon('archive')} Jetzt sichern</button>
      ${st.backups.length ? `
        <h3>Vorhandene Sicherungen (${st.backups.length})</h3>
        <ul class="list backup-list">${list.map(backupRow).join('')}</ul>
        ${st.backups.length > SHOWN ? `<button class="btn small" data-action="backup-show-all">${showAll ? 'Weniger zeigen' : `Alle ${st.backups.length} zeigen`}</button>` : ''}` : ''}
    </section>`;
}

function backupRow(b) {
  const parts = [plural(b.items, 'Gerät', 'Geräte'), plural(b.events, 'Veranstaltung', 'Veranstaltungen')];
  if (b.files) parts.push(plural(b.files, 'Datei', 'Dateien'));
  return `
    <li class="card item backup-entry">
      <div class="item-main">
        <strong>${esc(fmtDateTime(b.createdAt))}</strong>
        <span class="muted small">${esc(BACKUP_REASON_LABEL[b.reason] ?? b.reason)}${b.by ? ` (${esc(b.by.name)})` : ''} · ${parts.join(', ')} · ${esc(bytesText(b.bytes))}</span>
      </div>
      <div class="item-side">
        <a class="btn small" href="${esc(svc().backupDownloadUrl(b.name))}" download title="Nur die Daten als JSON-Datei, ohne Fotos und Anhänge">Herunterladen</a>
        <button class="btn small" data-action="backup-restore" data-name="${esc(b.name)}" data-when="${esc(fmtDateTime(b.createdAt))}">Wiederherstellen</button>
        <button class="btn small danger" data-action="backup-delete" data-name="${esc(b.name)}" data-when="${esc(fmtDateTime(b.createdAt))}" aria-label="Sicherung vom ${esc(fmtDateTime(b.createdAt))} löschen">${icon('trash')}</button>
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
