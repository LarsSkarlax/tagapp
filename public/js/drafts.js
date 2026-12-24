// Eingaben gehen nicht verloren.
//
// 1. Schutz: Hat jemand in einem Dialog etwas geändert, fragen Esc, „Abbrechen“,
//    die Zurück-Geste am Handy und das Schließen des Tabs erst nach.
//    Gilt von selbst für jeden Dialog mit Formular, außer UNGUARDED.
// 2. Entwurf: Dialoge mit langen Texten (Baustein, Anleitung, Notizen) legen das
//    Geschriebene laufend auf dem Gerät ab. Stürzt der Browser ab, ist der Akku leer
//    oder hat jemand anderes denselben Baustein geändert, bietet der Dialog den
//    Entwurf beim nächsten Öffnen an. Weg ist er nach dem Speichern oder Verwerfen.
//    Neuer Dialog: vor showModal() offerDraft(...) aufrufen, nach dem Speichern clearDraft(dlg).

import { $, $$, esc, confirmDialog } from './ui.js';

/** Nichts zu verlieren (Auswahl, Anzeige) oder nichts für den Speicher (Passwort). */
const UNGUARDED = ['cmdk', 'photo-dialog', 'attachment-dialog', 'login-dialog', 'user-menu', 'whatsnew-dialog', 'confirm', 'text-dialog', 'copy-script-dialog', 'stock-dialog'];
const PREFIX = 'technik-inventar:entwurf:';
const MAX_AGE_MS = 14 * 86400000;

const guards = new Map(); // offener Dialog -> { before, touched }
const drafts = new Map(); // Dialog -> { key, read }
let userId = () => '';
let asking = false;

/** Alle Eingaben eines Dialogs als Text, zum Vergleichen. */
function fingerprint(dlg) {
  return JSON.stringify($$('input, select, textarea', dlg)
    // Filterfelder und der Export sind keine Eingaben, die man verlieren könnte.
    .filter((el) => el.type !== 'search' && !(dlg.id === 'ablauf-dialog' && (el.tagName !== 'TEXTAREA' || el.readOnly)))
    .map((el) => (el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.type === 'file' ? [...el.files].map((f) => f.name) : el.value)));
}

export const isDirty = (dlg) => {
  const g = guards.get(dlg);
  return Boolean(g?.touched) && fingerprint(dlg) !== g.before;
};

/** Der oberste offene Dialog, falls er geschützt ist. */
function topGuarded() {
  const open = $$('dialog[open]');
  if (open.some((d) => UNGUARDED.includes(d.id))) return null; // z. B. steht schon eine Frage davor
  return open.filter((d) => guards.has(d)).at(-1) ?? null;
}

/** Schließt den Dialog, fragt aber vorher, wenn etwas noch nicht gespeichert ist. */
export async function requestClose(dlg) {
  if (!isDirty(dlg)) { dlg.close(); return; }
  if (asking) return;
  asking = true;
  try {
    if (!(await confirmDialog('Deine Eingaben sind noch nicht gespeichert. Verwerfen?', 'Verwerfen', true, 'Weiter bearbeiten'))) return;
    clearDraft(dlg);
    dlg.close();
  } finally { asking = false; }
}

export function initDrafts({ user }) {
  userId = () => user()?.id ?? '';
  removeOldDrafts();
  new MutationObserver((list) => {
    for (const { target } of list) {
      if (target.tagName !== 'DIALOG' || UNGUARDED.includes(target.id) || !$('form', target)) continue;
      if (!target.open) { guards.delete(target); drafts.delete(target); $('.draft-offer', target)?.remove(); }
      else if (!guards.has(target)) guards.set(target, { before: fingerprint(target), touched: false });
    }
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });

  // Ein Dialog füllt manches erst nach dem Öffnen. Verglichen wird darum mit dem
  // Stand direkt vor der ersten eigenen Eingabe.
  const beforeFirst = (e) => {
    const dlg = e.target.closest?.('dialog');
    const g = guards.get(dlg);
    if (!g || g.touched) return;
    g.before = fingerprint(dlg);
    g.touched = true;
  };
  document.addEventListener('pointerdown', beforeFirst, true);
  document.addEventListener('keydown', beforeFirst, true);
  document.addEventListener('beforeinput', beforeFirst, true);

  const changed = (e) => {
    const dlg = e.target.closest?.('dialog');
    const g = guards.get(dlg);
    if (!g) return;
    g.touched = true;
    saveSoon(dlg);
  };
  // Klappt das Speichern nicht, soll der letzte Stand im Entwurf stehen.
  document.addEventListener('submit', (e) => { const dlg = e.target.closest?.('dialog'); if (guards.has(dlg)) saveNow(dlg); }, true);
  document.addEventListener('input', changed);
  document.addEventListener('change', changed);
  // Auch „+ Licht“ oder „Anweisung entfernen“ ändert etwas.
  document.addEventListener('click', changed);

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const dlg = topGuarded();
    if (!dlg || !isDirty(dlg)) return;
    e.preventDefault();
    requestClose(dlg);
  });
  // Zurück-Geste (Android) und alles andere, womit der Browser Dialoge schließt.
  document.addEventListener('cancel', (e) => {
    if (!guards.has(e.target) || !isDirty(e.target)) return;
    e.preventDefault();
    requestClose(e.target);
  }, true);
  window.addEventListener('beforeunload', (e) => {
    const dirty = [...guards.keys()].filter(isDirty);
    for (const dlg of dirty) saveNow(dlg);
    if (dirty.length) e.preventDefault();
  });
  // Am Handy wird eine Seite im Hintergrund oft ohne weitere Meldung beendet.
  document.addEventListener('visibilitychange', () => { if (document.hidden) for (const dlg of guards.keys()) saveNow(dlg); });
}

// ---------- Entwürfe ----------

const get = (key) => { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; } };
const drop = (key) => { try { localStorage.removeItem(key); } catch { /* egal */ } };

function removeOldDrafts() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(PREFIX) && !(Date.now() - (get(key)?.at ?? 0) < MAX_AGE_MS)) drop(key);
    }
  } catch { /* kein Speicher */ }
}

let timer = null;
function saveSoon(dlg) {
  if (!drafts.has(dlg)) return;
  clearTimeout(timer);
  timer = setTimeout(() => saveNow(dlg), 400);
}
function saveNow(dlg) {
  const d = drafts.get(dlg);
  if (!d || !dlg.open || !guards.get(dlg)?.touched) return;
  // Alles wieder wie vorher? Dann braucht es keinen Entwurf. Einen alten, noch nicht beantworteten behalten.
  if (!isDirty(dlg)) { if (!$('.draft-offer', dlg)) drop(d.key); return; }
  $('.draft-offer', dlg)?.remove();
  try { localStorage.setItem(d.key, JSON.stringify({ at: Date.now(), values: d.read() })); } catch { /* Speicher voll */ }
}

/** Jemand anderes war schneller: Was hier stand, liegt als Entwurf bereit. */
export const DRAFT_KEPT = 'Deine Eingaben sind als Entwurf aufgehoben. Öffne es noch einmal, dann kannst du sie einsetzen.';

/** Nach dem Speichern: Der Entwurf wird nicht mehr gebraucht. */
export function clearDraft(dlg) {
  clearTimeout(timer);
  const d = drafts.get(dlg);
  if (d) drop(d.key);
  drafts.delete(dlg);
}

/**
 * Vor showModal() aufrufen, wenn der Dialog gefüllt ist.
 *   id     wofür der Entwurf ist, z. B. die id des Bausteins
 *   read   liefert die Eingaben als Objekt, write(values) trägt sie wieder ein
 */
export function offerDraft(dlg, { id, read, write }) {
  $('.draft-offer', dlg)?.remove();
  const key = `${PREFIX}${userId()}:${dlg.id}:${id}`;
  drafts.set(dlg, { key, read });
  const old = get(key);
  if (!old?.values || JSON.stringify(old.values) === JSON.stringify(read())) return;
  const box = document.createElement('div');
  box.className = 'notice draft-offer';
  const when = new Date(old.at).toLocaleString('de-DE', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  box.innerHTML = `<span>Hier liegt noch ein nicht gespeicherter Entwurf vom ${esc(when)} Uhr.</span>
    <span class="draft-actions"><button type="button" class="btn small primary" data-draft="use">Entwurf einsetzen</button>
    <button type="button" class="btn small" data-draft="drop">Verwerfen</button></span>`;
  box.addEventListener('click', (e) => {
    const what = e.target.closest('[data-draft]')?.dataset.draft;
    if (!what) return;
    box.remove();
    if (what === 'use') write(old.values);
    else drop(key);
  });
  $('h2', dlg).after(box);
}
