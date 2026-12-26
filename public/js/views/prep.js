// Stand der Vorbereitung: Was ist bei einer Veranstaltung fertig, was fehlt noch?
//
// Eine Quelle für drei Stellen, damit überall dasselbe steht:
//   - Menü links: Zahl hinter jedem Abschnitt (`badge`)
//   - Übersicht einer Veranstaltung: „Stand der Vorbereitung“ (text, done, button)
//   - Startseite: „Noch offen“ (openPoints)
//
// Neuer Abschnitt? Hier einen Eintrag in STATE ergänzen (id wie in events.js).

import { summarizeReturnCheck } from '../../shared/inventory.js';
import { shiftSummary } from '../../shared/shifts.js';
import { micSummary, micRows, micAssigned } from '../../shared/mics.js';
import { patchDevices, deviceSummary, patchUsedCount } from '../../shared/patch.js';
import { stagePlans, stageElementCount } from '../../shared/stage.js';
import { cueNumbers, isSection, totalMinutes } from '../../shared/script.js';
import { lastDate } from '../../shared/sessions.js';
import { plural, today } from '../ui.js';

/** Bausteine, bei denen noch gar nichts steht (Pausen, Einlass und Ende brauchen nichts). */
const NEEDS_NOTHING = ['pause', 'einlass', 'ende', 'umbau'];
export const emptyCues = (event) => (event.cues ?? []).filter((c) => !isSection(c) && !NEEDS_NOTHING.includes(c.type)
  && !c.notes && !c.blocks.length && !c.lines.length);

const STATE = {
  team(event) {
    const t = shiftSummary(event);
    if (!t.needed) return { text: 'Noch keine Rollen festgelegt', button: 'Festlegen', action: 'edit-event' };
    return {
      done: !t.open, badge: `${t.filled}/${t.needed}`, tone: t.open ? 'open' : '',
      text: t.open ? `${t.open} von ${plural(t.needed, 'Platz', 'Plätzen')} frei` : `Alle ${t.needed} Plätze besetzt`,
      button: t.open ? 'Eintragen' : 'Ansehen',
    };
  },
  geraete(event) {
    const n = event.items.length;
    if (!n) return { text: 'Noch nichts eingeplant', button: 'Auswählen' };
    // Verbrauchsmaterial zählt nicht als „Teile“ (sonst wären 40 Batterien 40 Teile).
    const pieces = event.items.reduce((sum, e) => sum + (e.kind === 'verbrauch' ? 0 : e.quantity), 0);
    return { done: true, badge: String(n), text: `${plural(n, 'Eintrag', 'Einträge')}, ${plural(pieces, 'Teil', 'Teile')}`, button: 'Ändern' };
  },
  buehne(event) {
    const n = stagePlans(event).length;
    if (!n) return { text: 'Noch kein Plan', button: 'Anlegen' };
    const elements = stageElementCount(event);
    return {
      done: elements > 0, badge: String(n), text: `${plural(n, 'Plan', 'Pläne')}, ${elements ? plural(elements, 'Element', 'Elemente') : 'noch ohne Elemente'}`,
      button: elements ? 'Ansehen' : 'Zeichnen',
    };
  },
  kanaele(event) {
    const n = patchUsedCount(event);
    if (!n) return { text: 'Noch nichts belegt', button: 'Belegen' };
    const names = patchDevices(event).filter((d) => { const s = deviceSummary(d); return s.usedIn + s.usedOut > 0; }).map((d) => d.name);
    return { done: true, badge: String(n), text: `${plural(n, 'Kanal', 'Kanäle')}${names.length && names.length < 4 ? ` auf ${names.join(', ').replace(/, ([^,]*)$/, ' und $1')}` : ''}`, button: 'Ändern' };
  },
  mikrofone(event) {
    const s = micSummary(event);
    if (!s.mics) return { text: 'Noch keine Mikrofone eingetragen', button: 'Eintragen' };
    return {
      done: !s.free, badge: `${s.assigned}/${s.mics}`, tone: s.free ? 'open' : '',
      text: s.free ? `${plural(s.free, 'Mikrofon', 'Mikrofone')} ohne Person` : `Alle ${s.mics} vergeben`, button: s.free ? 'Zuordnen' : 'Ansehen',
    };
  },
  ablauf(event) {
    const n = (event.cues ?? []).filter((c) => !isSection(c)).length;
    if (!n) return { text: 'Noch kein Ablauf', button: 'Planen' };
    const empty = emptyCues(event).length;
    const min = totalMinutes(event.cues);
    return {
      done: !empty, badge: String(n),
      text: `${plural(n, 'Baustein', 'Bausteine')}${empty ? `, ${empty} noch leer` : min ? `, ca. ${min} Minuten` : ''}`, button: 'Bearbeiten',
    };
  },
  dateien(event) {
    const n = event.attachments?.length ?? 0;
    if (!n) return { optional: true, text: 'Noch keine Dateien', button: 'Hinzufügen' };
    return { done: true, optional: true, badge: String(n), text: plural(n, 'Datei', 'Dateien'), button: 'Ansehen' };
  },
  rueckkontrolle(event) {
    const s = summarizeReturnCheck(event);
    if (!s.total) return { text: 'Keine Geräte eingeplant', button: 'Ansehen' };
    const checked = s.total - s.offen;
    if (event.returnCheck.completedAt) {
      const missing = [s.fehlt ? `${s.fehlt} fehlt` : '', s.beschaedigt ? `${s.beschaedigt} beschädigt` : ''].filter(Boolean).join(', ');
      return { done: true, badge: `${s.total}/${s.total}`, text: missing || 'Alles zurück', button: 'Ansehen' };
    }
    const over = Boolean(event.date) && lastDate(event) < today();
    return { badge: `${checked}/${s.total}`, tone: over ? 'open' : '', text: `${over || checked ? '' : 'nach der Veranstaltung, '}${checked} von ${s.total} geprüft`, button: 'Prüfen' };
  },
};

/** Stand eines Abschnitts: { done, text, button, action?, badge, tone, optional? }. */
export const sectionState = (event, id) => ({ done: false, badge: '', tone: '', ...(STATE[id]?.(event) ?? {}) });

/**
 * Was bei einer anstehenden Veranstaltung noch zu tun ist (Startseite).
 * Nur Dinge, die man schon begonnen hat und die noch Lücken haben – eine
 * Veranstaltung ohne Bühnenplan ist kein Mangel.
 */
export function openPoints(event) {
  const out = [];
  const add = (section, icon, title, sub, button) => out.push({ section, icon, title, sub, button });
  const team = shiftSummary(event);
  if (team.open) add('team', 'users', team.open === 1 ? `1 von ${team.needed} Plätzen im Team ist frei` : `${team.open} von ${team.needed} Plätzen im Team sind frei`, '', 'Eintragen');
  const empty = emptyCues(event);
  if (empty.length === 1) add('ablauf', 'list', `${empty[0].title} ist noch leer`, `Ablauf, Baustein ${cueNumbers(event.cues).get(empty[0].id)}`, 'Nachtragen');
  else if (empty.length) add('ablauf', 'list', `${empty.length} Bausteine sind noch leer`, 'Ablauf, ohne Hinweis, Anweisung oder Text', 'Nachtragen');
  if (event.mics?.enabled) {
    const free = micRows(event).length ? micSummary(event).free : 0;
    if (free) add('mikrofone', 'mic', free === 1 ? '1 Mikrofon hat noch keine Person' : `${free} Mikrofone haben noch keine Person`, micRows(event).filter((r) => !micAssigned(r) && r.mic).slice(0, 3).map((r) => r.mic).join(', ') || 'Mikrofone', 'Zuordnen');
  }
  if (stagePlans(event).length && !stageElementCount(event)) add('buehne', 'stage', 'Der Bühnenplan ist noch leer', 'Bühne', 'Zeichnen');
  return out;
}
