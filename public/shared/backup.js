// Automatische Sicherung auf dem Server: Einstellungen und Zeitplan.
//
// Die Einstellungen stehen in `data.backupSettings` (ändern dürfen nur Admins):
//   { enabled, frequency: 'daily' | 'weekly' | '12h' | '6h', time: 'HH:MM',
//     weekday: 0–6 (0 = Sonntag), keep: Anzahl, die aufgehoben wird }
//
// Der Server (src/backup/BackupService.js) prüft jede Minute, ob eine
// Sicherung fällig ist. War der Rechner zur geplanten Zeit aus, wird die
// Sicherung beim nächsten Start nachgeholt. Hat sich seit der letzten
// Sicherung nichts geändert, wird keine neue angelegt.

export const BACKUP_FREQUENCIES = [
  { id: 'daily', label: 'Täglich' },
  { id: 'weekly', label: 'Wöchentlich' },
  { id: '12h', label: 'Alle 12 Stunden' },
  { id: '6h', label: 'Alle 6 Stunden' },
];
export const WEEKDAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
export const BACKUP_KEEP_CHOICES = [7, 14, 30, 60, 90];

export const DEFAULT_BACKUP_SETTINGS = Object.freeze({ enabled: true, frequency: 'daily', time: '18:00', weekday: 5, keep: 30 });

const err = (message) => Object.assign(new Error(message), { status: 400, name: 'ValidationError' });

/** Gespeicherte Einstellungen mit Standardwerten auffüllen. */
export function backupSettings(stored) {
  return { ...DEFAULT_BACKUP_SETTINGS, ...(stored ?? {}) };
}

export function sanitizeBackupSettings(input = {}) {
  const s = backupSettings(input);
  const frequency = BACKUP_FREQUENCIES.some((f) => f.id === s.frequency) ? s.frequency : null;
  if (!frequency) throw err('Unbekannte Häufigkeit für die Sicherung.');
  const time = String(s.time ?? '');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw err('Die Uhrzeit für die Sicherung muss HH:MM sein.');
  const weekday = Number(s.weekday);
  if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) throw err('Unbekannter Wochentag.');
  const keep = Number(s.keep);
  if (!Number.isInteger(keep) || keep < 1 || keep > 365) throw err('Aufheben: 1 bis 365 Sicherungen.');
  return { enabled: Boolean(s.enabled), frequency, time, weekday, keep };
}

/** „täglich um 18:00, die letzten 30 aufheben“ */
export function backupSettingsText(s) {
  if (!s.enabled) return 'aus';
  const when = s.frequency === 'daily' ? `täglich um ${s.time} Uhr`
    : s.frequency === 'weekly' ? `jeden ${WEEKDAYS[s.weekday]} um ${s.time} Uhr`
      : s.frequency === '12h' ? 'alle 12 Stunden' : 'alle 6 Stunden';
  return `${when}, die letzten ${s.keep} aufheben`;
}

/**
 * Wann ist die nächste Sicherung fällig? `lastAt` = Zeitpunkt der letzten
 * (automatischen) Sicherung oder Prüfung, null = noch nie (dann sofort).
 * Rechnet in der Zeitzone dieses Rechners. -> Date
 */
export function nextBackupAt(settings, lastAt) {
  const s = backupSettings(settings);
  if (!lastAt) return new Date(0);
  const last = new Date(lastAt);
  if (s.frequency === '12h' || s.frequency === '6h') {
    return new Date(last.getTime() + (s.frequency === '12h' ? 12 : 6) * 3600000);
  }
  const [h, m] = s.time.split(':').map(Number);
  const next = new Date(last);
  next.setHours(h, m, 0, 0);
  if (s.frequency === 'daily') {
    if (next <= last) next.setDate(next.getDate() + 1);
    return next;
  }
  // wöchentlich: der nächste passende Wochentag nach der letzten Sicherung
  let add = (s.weekday - next.getDay() + 7) % 7;
  if (add === 0 && next <= last) add = 7;
  next.setDate(next.getDate() + add);
  return next;
}

/** Ist eine automatische Sicherung jetzt fällig? */
export function backupDue(settings, lastAt, now = new Date()) {
  const s = backupSettings(settings);
  return s.enabled && nextBackupAt(s, lastAt) <= now;
}

/** „Automatisch“, „Von Hand“ … für die Liste der Sicherungen. */
export const BACKUP_REASON_LABEL = {
  auto: 'Automatisch',
  manual: 'Von Hand',
  'vor-einlesen': 'Vor dem Einlesen einer Sicherung',
  'vor-wiederherstellen': 'Vor dem Wiederherstellen',
  'vor-update': 'Vor einem Update des Servers',
};
