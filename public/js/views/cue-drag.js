// Bausteine im Ablauf ziehen – mit dem Finger, dem Stift oder der Maus.
//
// Gezogen wird am Griff (.cue-grip), der Rest der Zeile bleibt zum Antippen und
// Scrollen frei. Ein Strich zeigt, wohin der Baustein kommt; am Rand des
// Bildschirms scrollt die Seite mit. Esc oder ein Anruf bricht ab.
// Ein Akt nimmt alle seine Bausteine mit und kann nur zwischen andere Akte.
// Währenddessen wird nicht neu gezeichnet (renderGate in ui.js).

import { $, $$, esc, renderGate } from '../ui.js';

const START_PX = 4; // so weit bewegen, bis es als Ziehen gilt
const EDGE_PX = 90; // so nah am Rand scrollt die Seite mit

const isSectionRow = (li) => li.dataset.section !== undefined;

/** Eine Zeile und, bei einem Akt, alles bis zum nächsten Akt (auch Zugeklapptes). */
function blockOf(li) {
  const rows = [li];
  if (isSectionRow(li)) for (let n = li.nextElementSibling; n && !isSectionRow(n); n = n.nextElementSibling) rows.push(n);
  return rows;
}

/**
 * onMove({ cueId, beforeId, withSection, into }) speichert die neue Stelle
 * (beforeId null = ans Ende, into = Akt, in dem der Baustein landet);
 * refresh() zeichnet nach, was in der Zwischenzeit liegen blieb.
 */
export function initCueDrag({ onMove, refresh }) {
  let drag = null;

  /** Vor welche Zeile käme der Baustein gerade? { before, y } (before null = ans Ende) */
  function slot(y) {
    const { list, rows, section } = drag;
    const shown = $$(':scope > li', list).filter((li) => !li.hidden);
    const end = shown.at(-1).getBoundingClientRect().bottom;
    const stops = shown.filter((li) => (section ? isSectionRow(li) : true));
    const tops = stops.map((li) => li.getBoundingClientRect().top);
    // Beim Akt zählt die Mitte des ganzen Akts, sonst die der Zeile.
    const bottoms = stops.map((li, i) => (section ? tops[i + 1] ?? end : li.getBoundingClientRect().bottom));
    const i = stops.findIndex((_, n) => y < (tops[n] + bottoms[n]) / 2);
    const before = i < 0 ? null : stops[i];
    const last = rows.at(-1).nextElementSibling; // die Zeile hinter dem, was gezogen wird
    const same = before ? rows.includes(before) || before === last : !last;
    return { before, same, y: before ? tops[i] : end };
  }

  function draw() {
    const { ghost, line, list, y } = drag;
    const box = list.getBoundingClientRect();
    const to = slot(y);
    drag.to = to;
    ghost.style.transform = `translate(${Math.round(box.left)}px, ${Math.round(y - 24)}px)`;
    line.hidden = to.same;
    line.style.width = `${Math.round(box.width)}px`;
    line.style.transform = `translate(${Math.round(box.left)}px, ${Math.round(to.y - 1)}px)`;
  }

  function lift() {
    const { rows, li, list } = drag;
    drag.active = true;
    const more = rows.length - 1;
    const add = (cls, html = '') => {
      const el = Object.assign(document.createElement('div'), { className: cls, innerHTML: html });
      el.setAttribute('aria-hidden', 'true');
      document.body.append(el);
      return el;
    };
    drag.ghost = add('cue-ghost', `<strong>${esc($('.cue-title', li).textContent)}</strong>${more ? `<span class="muted">mit ${more} ${more === 1 ? 'Baustein' : 'Bausteinen'}</span>` : ''}`);
    drag.ghost.style.maxWidth = `${Math.round(list.getBoundingClientRect().width)}px`;
    drag.line = add('cue-drop');
    for (const row of rows) row.classList.add('is-dragged');
    document.body.classList.add('dragging-cue');
    const step = () => {
      if (!drag?.active) return;
      const { y } = drag;
      const top = EDGE_PX + (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--head-h')) || 0);
      const over = y < top ? y - top : y > innerHeight - EDGE_PX ? y - (innerHeight - EDGE_PX) : 0;
      if (over) window.scrollBy({ top: Math.max(-22, Math.min(22, over / 4)), behavior: 'instant' });
      draw();
      drag.frame = requestAnimationFrame(step);
    };
    step();
  }

  function finish(drop) {
    if (!drag) return;
    const { active, ghost, line, rows, li, list, frame, to, grip, pointerId, section } = drag;
    drag = null;
    cancelAnimationFrame(frame);
    ghost?.remove();
    line?.remove();
    for (const row of rows) row.classList.remove('is-dragged');
    document.body.classList.remove('dragging-cue');
    if (grip.hasPointerCapture?.(pointerId)) grip.releasePointerCapture(pointerId);
    const { pending } = renderGate;
    Object.assign(renderGate, { held: false, pending: false });
    if (!drop || !active || !to || to.same || !li.isConnected) { if (pending) refresh(); return; }
    // Gleich an die neue Stelle setzen, damit nichts zurückspringt, bis gespeichert ist.
    for (const row of rows) list.insertBefore(row, to.before);
    let into = null;
    if (!section) for (let n = li.previousElementSibling; n && !into; n = n.previousElementSibling) if (isSectionRow(n)) into = n.dataset.cue;
    onMove({ cueId: li.dataset.cue, beforeId: to.before?.dataset.cue ?? null, withSection: section, into });
  }

  document.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest?.('.cue-grip');
    if (!grip || e.button || drag) return;
    e.preventDefault(); // kein Text markieren
    const li = grip.closest('li');
    drag = { grip, li, list: li.parentElement, rows: blockOf(li), section: isSectionRow(li), pointerId: e.pointerId, startY: e.clientY, y: e.clientY };
    renderGate.held = true;
    grip.setPointerCapture(e.pointerId);
  });
  document.addEventListener('pointermove', (e) => {
    if (e.pointerId !== drag?.pointerId) return;
    drag.y = e.clientY;
    if (!drag.active && Math.abs(e.clientY - drag.startY) >= START_PX) lift();
  });
  document.addEventListener('pointerup', (e) => {
    if (e.pointerId !== drag?.pointerId) return;
    if (drag.active) { drag.y = e.clientY; draw(); }
    finish(true);
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    document.addEventListener(type, (e) => { if (e.pointerId === drag?.pointerId) finish(false); });
  }
  window.addEventListener('hashchange', () => finish(false));
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !drag) return;
    e.preventDefault();
    e.stopPropagation();
    finish(false);
  }, true);
}
