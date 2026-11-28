// Kleine Hilfsfunktionen für die Oberfläche, die alle Ansichten nutzen.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const fmtDate = (iso) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('de-DE') : '');
/** Heutiges Datum als JJJJ-MM-TT in der Zeitzone des Geräts. */
export const today = () => new Date().toLocaleDateString('sv-SE');

export function groupBy(list, keyFn) {
  const map = new Map();
  for (const x of list) {
    const k = keyFn(x);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(x);
  }
  return map;
}

export function toast(message, kind = 'info') {
  const el = Object.assign(document.createElement('div'), { className: `toast toast-${kind}`, textContent: message });
  // Höchstens zwei Meldungen gleichzeitig, sonst wird der Bildschirm zugestellt.
  const box = $('#toasts');
  while (box.children.length >= 2) box.firstChild.remove();
  box.append(el);
  setTimeout(() => el.remove(), kind === 'error' ? 6000 : 3000);
}

export function confirmDialog(message, okLabel = 'OK', danger = false) {
  return new Promise((resolve) => {
    const dlg = $('#confirm');
    $('#confirm-text', dlg).textContent = message;
    const ok = $('#confirm-ok', dlg);
    ok.textContent = okLabel;
    ok.className = danger ? 'btn danger' : 'btn primary';
    dlg.returnValue = '';
    dlg.onclose = () => resolve(dlg.returnValue === 'ok');
    dlg.showModal();
  });
}

/** Fragt einen kurzen Text ab (statt prompt(), das auf dem iPad hässlich ist). */
export function textDialog(title, value = '', placeholder = '') {
  return new Promise((resolve) => {
    const dlg = $('#text-dialog');
    $('h2', dlg).textContent = title;
    const input = $('input', dlg);
    input.value = value;
    input.placeholder = placeholder;
    dlg.returnValue = '';
    dlg.onclose = () => resolve(dlg.returnValue === 'ok' ? input.value : null);
    dlg.showModal();
    input.focus();
  });
}

// ---- Aktionen: Ansichten melden hier an, was ein Klick/eine Eingabe tun soll ----
// <button data-action="name">  -> actions.name(element, event)
// <input data-change="name">   -> changes.name(element, event)

export const actions = {};
export const changes = {};
export function registerActions(obj) { Object.assign(actions, obj); }
export function registerChanges(obj) { Object.assign(changes, obj); }
