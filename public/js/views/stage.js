// Bühnenplan: Orte (#/orte, #/orte/<id>) und der Reiter „Bühne“ einer
// Veranstaltung. Datenmodell und Prüfungen: shared/stage.js.
//
// Beide benutzen denselben Editor („Board“): eine SVG-Zeichnung in Metern,
// daneben die Bausteine bzw. die Eigenschaften des gewählten Elements.
//
// Bedienung
//   - Baustein antippen → liegt in der Mitte der Ansicht.
//   - Element ziehen = verschieben, runder Griff = drehen, eckiger Griff =
//     Größe. Umschalt + Klick wählt mehrere (z. B. eine ganze Formation).
//   - Leere Fläche ziehen = Ansicht verschieben; Mausrad / zwei Finger = Zoom.
//   - Tastatur: Pfeile (mit Umschalt: 50 cm), R / Umschalt+R drehen,
//     Entf löschen, Strg/⌘+D duplizieren, Esc Auswahl aufheben.
//   - „Ebenen“ blenden Bereiche aus (z. B. nur Licht drucken).
//
// Gespeichert wird beim Loslassen – nur die geänderten Felder, damit
// mehrere Leute gleichzeitig am selben Plan arbeiten können. Während man
// zieht, wird nicht neu gezeichnet (renderGate in ui.js).

import {
  SHAPES, SHAPE_LABEL, LINE_SHAPES, VENUE_LAYER, VENUE_PRESETS, MAX_SIZE,
  stagePlans, planBase, planSize, stageItemIds, venueUsage, elementTitle, elementBounds, channelText,
  typesByCategory, elementContent,
} from '../../shared/stage.js';
import { patchDevices, channelRows } from '../../shared/patch.js';
import {
  $, $$, esc, toast, confirmDialog, textDialog, registerActions, registerChanges, loginHint, plural, fmtDate, icon, renderGate, areaHead, pageHead, AREA_TABS, trashToast,
} from '../ui.js';

let ctx;
const svc = () => ctx.backend.service;

const state = {
  planByEvent: {},          // eventId → gewählter Plan
  selected: { key: null, ids: [] },
  openCats: null,           // aufgeklappte Bausteine-Bereiche
  views: {},                // Board → Ausschnitt { x, y, w, h } in Metern
  hidden: new Set(),        // ausgeblendete Ebenen (Bereiche)
  snap: true,
  addCount: 0,              // versetzt nacheinander eingefügte Bausteine
  typeFilter: '',
};

/** Was gerade gezeichnet ist – für Ziehen, Tastatur und Aktionen. */
const boards = new Map();
let itemByLabel = new Map();

const DIALOGS = `
  <dialog id="stage-plan-dialog">
    <form id="stage-plan-form">
      <h2>Bühnenplan</h2>
      <label>Name *<input name="name" required maxlength="60" placeholder="z. B. Band, Theater Akt 1, Tanz – Formation 2"></label>
      <label class="stage-copy-row">Inhalt
        <select name="copy"></select>
      </label>
      <label class="stage-venue-row">Ort
        <select name="venueId"></select>
      </label>
      <div class="row stage-size-row">
        <label>Breite (m)<input name="width" type="number" min="1" max="${MAX_SIZE}" step="0.5" inputmode="decimal" required></label>
        <label>Tiefe (m)<input name="depth" type="number" min="1" max="${MAX_SIZE}" step="0.5" inputmode="decimal" required></label>
      </div>
      <label>Hinweise<textarea name="notes" rows="2" maxlength="2000" placeholder="z. B. Umbau nach dem 3. Lied, Podeste vom Hausmeister"></textarea></label>
      <p class="muted small">Orte (Aula, Forum …) mit Bühne, Steckdosen und Anschlüssen legt ihr einmal unter <a href="#/orte">Orte</a> an.</p>
      <div class="dialog-actions">
        <button type="button" class="btn danger" data-action="stage-delete-plan" id="stage-plan-delete">Löschen</button>
        <span class="spacer"></span>
        <button type="button" class="btn" data-close>Abbrechen</button>
        <button type="submit" class="btn primary">Speichern</button>
      </div>
    </form>
  </dialog>
  <dialog id="stage-venue-dialog">
    <form id="stage-venue-form">
      <h2>Ort</h2>
      <label>Name *<input name="name" required maxlength="80" placeholder="z. B. Aula, Forum, Schulhof, Turnhalle"></label>
      <div class="row">
        <label>Breite (m)<input name="width" type="number" min="1" max="${MAX_SIZE}" step="0.5" inputmode="decimal" required></label>
        <label>Tiefe (m)<input name="depth" type="number" min="1" max="${MAX_SIZE}" step="0.5" inputmode="decimal" required></label>
      </div>
      <label class="stage-preset-row">Vorlage
        <select name="preset">${Object.entries(VENUE_PRESETS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select>
      </label>
      <label>Hinweise<textarea name="notes" rows="3" maxlength="2000" placeholder="z. B. Schlüssel beim Hausmeister, Starkstrom 32 A rechts hinter der Bühne, Notausgänge freihalten"></textarea></label>
      <p class="muted small" id="stage-venue-hint">Breite = von links nach rechts, Tiefe = von hinten (oben im Plan) nach vorne zum Publikum.</p>
      <div class="dialog-actions">
        <button type="button" class="btn danger" data-action="stage-delete-venue" id="stage-venue-delete">Löschen</button>
        <span class="spacer"></span>
        <button type="button" class="btn" data-close>Abbrechen</button>
        <button type="submit" class="btn primary">Speichern</button>
      </div>
    </form>
  </dialog>`;

export function initStage(context) {
  ctx = context;
  $('#confirm').insertAdjacentHTML('beforebegin', DIALOGS);
  $('#stage-plan-form').addEventListener('submit', savePlan);
  $('#stage-venue-form').addEventListener('submit', saveVenue);
  $('#stage-plan-form').addEventListener('change', (e) => { if (['copy', 'venueId'].includes(e.target.name)) syncPlanDialog(); });
  document.addEventListener('pointerdown', onPointerDown);
  document.addEventListener('pointermove', onPointerMove);
  document.addEventListener('pointerup', onPointerUp);
  document.addEventListener('pointercancel', onPointerUp);
  document.addEventListener('wheel', onWheel, { passive: false });
  document.addEventListener('keydown', onKey);
  document.addEventListener('dblclick', (e) => {
    if (e.target.closest?.('.stage-svg .st-el')) $('[data-focus-key="st:label"]')?.focus();
  });
  // Beim Drucken (auch Strg+P) immer den ganzen Plan zeigen.
  window.addEventListener('beforeprint', () => { for (const svg of $$('.stage-svg')) svg.setAttribute('viewBox', vbText(fullView(boards.get(svg.dataset.board)))); });
  window.addEventListener('afterprint', () => { for (const svg of $$('.stage-svg')) applyView(svg); });
}

// ======================================================================
// Zeichnen
// ======================================================================

const r2 = (n) => Math.round(n * 100) / 100;
const num = (n) => String(r2(n));

/** Dunklere Variante einer Farbe (für Umrisse). */
function shade(hex, f = 0.7) {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v * f));
  return `rgb(${c.join(',')})`;
}

/** Textgröße für Beschriftungen, passend zur Größe des Plans. */
const labelSize = (board) => Math.min(0.5, Math.max(0.16, Math.max(board.width, board.depth) / 70));

/** Form eines Elements, um die Mitte, noch nicht gedreht. */
function shapeSvg(el, { fs = 0.2, iconMode = false } = {}) {
  const { w, h, color } = el;
  const hw = w / 2; const hh = h / 2;
  const stroke = shade(color);
  const sw = iconMode ? Math.max(w, h) / 14 : Math.min(0.03, Math.max(0.012, Math.min(w, h) / 12));
  const common = `fill="${color}" stroke="${stroke}" stroke-width="${num(sw)}"`;
  let out = '';
  switch (el.shape) {
    case 'round': out = `<ellipse rx="${num(hw)}" ry="${num(hh)}" ${common}/>`; break;
    case 'wedge': out = `<polygon points="${num(-hw * 0.7)},${num(-hh)} ${num(hw * 0.7)},${num(-hh)} ${num(hw)},${num(hh)} ${num(-hw)},${num(hh)}" ${common}/>`; break;
    case 'triangle': out = `<polygon points="${num(-hw)},${num(-hh)} ${num(hw)},${num(-hh)} 0,${num(hh)}" ${common}/>`; break;
    case 'person': {
      const rr = Math.min(hw, hh);
      out = `<polygon points="${num(-rr * 0.45)},${num(rr * 0.75)} ${num(rr * 0.45)},${num(rr * 0.75)} 0,${num(rr * 1.35)}" fill="${stroke}"/>
        <circle r="${num(rr)}" ${common}/>`;
      break;
    }
    case 'line': out = `<rect x="${num(-hw)}" y="${num(-hh)}" width="${num(w)}" height="${num(h)}" fill="${color}"/>`; break;
    case 'dashed': {
      const t = Math.max(h, iconMode ? w / 10 : 0.03);
      out = `<line x1="${num(-hw)}" y1="0" x2="${num(hw)}" y2="0" stroke="${color}" stroke-width="${num(t)}" stroke-dasharray="${num(t * 3)} ${num(t * 2)}" stroke-linecap="round"/>`;
      break;
    }
    case 'area': out = `<rect x="${num(-hw)}" y="${num(-hh)}" width="${num(w)}" height="${num(h)}" fill="${color}" fill-opacity=".16" stroke="${color}" stroke-width="${num(iconMode ? sw : Math.max(0.02, fs / 8))}" stroke-dasharray="${iconMode ? '' : num(fs)}"/>`; break;
    case 'mark': {
      const t = Math.max(0.03, Math.min(w, h) / 6);
      out = `<path d="M${num(-hw)} ${num(-hh)}L${num(hw)} ${num(hh)}M${num(hw)} ${num(-hh)}L${num(-hw)} ${num(hh)}" stroke="${color}" stroke-width="${num(t)}" stroke-linecap="round"/>`;
      break;
    }
    case 'text': out = iconMode ? `<text class="st-symbol" font-size="${num(h * 1.6)}" fill="${color}">T</text>` : ''; break;
    default: out = `<rect x="${num(-hw)}" y="${num(-hh)}" width="${num(w)}" height="${num(h)}" rx="${num(Math.min(w, h) * 0.12)}" ${common}/>`;
  }
  return out;
}

/** Kürzel in der Form – nicht mitgedreht, damit man es lesen kann. */
function symbolSvg(el, board) {
  if (!el.symbol || LINE_SHAPES.includes(el.shape) || ['area', 'mark', 'text'].includes(el.shape)) return '';
  const size = Math.min(el.h * 0.5, (el.w * 1.5) / Math.max(1.6, el.symbol.length), labelSize(board) * 2.2);
  return `<text class="st-symbol" font-size="${num(size)}" transform="rotate(${-el.rot})" dy=".35em">${esc(el.symbol)}</text>`;
}

/** Ein Element als <g>, mit Beschriftung darunter. */
function elementSvg(el, board, { base = false } = {}) {
  const fs = labelSize(board);
  const b = elementBounds(el);
  const title = el.label || (el.channel && board.channelLabel?.(el.channel)) || '';
  const sub = el.channel ? channelText(el.channel, board.devices) : '';
  const hit = Math.max(fs * 1.4, 0.25);
  const isLine = LINE_SHAPES.includes(el.shape);
  let label = '';
  if (el.shape === 'text') {
    label = `<text class="st-text" font-size="${num(el.h * 0.8)}" fill="${el.color}" transform="translate(${num(el.x)} ${num(el.y)}) rotate(${el.rot})" dy=".35em">${esc(el.label || el.kind)}</text>`;
  } else if (el.shape === 'area') {
    label = title ? `<text class="st-label st-area-label" font-size="${num(fs * 1.15)}" stroke-width="${num(fs * 0.25)}" x="${num(el.x)}" y="${num(b.y1 + fs * 1.5)}">${esc(title)}</text>` : '';
  } else if (title || sub) {
    const y = b.y2 + fs * 1.1;
    label = `<text class="st-label" font-size="${num(fs)}" stroke-width="${num(fs * 0.25)}" x="${num(el.x)}" y="${num(y)}">${esc(title)}${sub ? `<tspan class="st-sub" x="${num(el.x)}" dy="${num(title ? fs * 1.05 : 0)}" font-size="${num(fs * 0.8)}">${esc(sub)}</tspan>` : ''}</text>`;
  }
  return `
    <g class="st-el ${base ? 'st-base' : ''} shape-${el.shape}" data-id="${esc(el.id)}" data-cat="${esc(el.category || '')}">
      <g transform="translate(${num(el.x)} ${num(el.y)}) rotate(${el.rot})">
        <rect class="st-hit" x="${num(-Math.max(el.w, hit) / 2)}" y="${num(-Math.max(isLine ? 0 : el.h, hit) / 2)}" width="${num(Math.max(el.w, hit))}" height="${num(Math.max(isLine ? 0 : el.h, hit))}"/>
        ${shapeSvg(el, { fs })}
        ${symbolSvg(el, board)}
      </g>
      ${label}
    </g>`;
}

/** Kleines Bild eines Bausteins für die Seitenleiste. */
function typeIcon(t) {
  const el = { ...t, rot: 0, w: t.w, h: LINE_SHAPES.includes(t.shape) ? Math.max(t.h, t.w / 8) : t.h };
  if (t.shape === 'text') { el.w = 1; el.h = 0.6; }
  const s = Math.max(el.w, el.h) * 1.15;
  return `<svg class="st-icon" viewBox="${num(-s / 2)} ${num(-s / 2)} ${num(s)} ${num(s)}" aria-hidden="true">${shapeSvg(el, { iconMode: true })}${t.symbol && !['area', 'mark', 'text', ...LINE_SHAPES].includes(t.shape) ? `<text class="st-symbol" font-size="${num(Math.min(el.h * 0.55, (el.w * 1.5) / Math.max(1.6, t.symbol.length)))}" dy=".35em">${esc(t.symbol)}</text>` : ''}</svg>`;
}

/** Raster (1 m), Lineal und Außenkante. */
function backgroundSvg(board) {
  const { width: W, depth: D } = board;
  const fs = labelSize(board) * 0.8;
  const step = W <= 24 && D <= 24 ? 1 : W <= 60 && D <= 60 ? 2 : 5;
  const sw = Math.max(W, D) / 900;
  const lines = [];
  for (let x = 0; x <= W + 1e-9; x += 1) lines.push(`M${num(x)} 0V${num(D)}`);
  for (let y = 0; y <= D + 1e-9; y += 1) lines.push(`M0 ${num(y)}H${num(W)}`);
  const ticks = [];
  for (let x = 0; x <= W + 1e-9; x += step) ticks.push(`<text class="st-ruler" font-size="${num(fs)}" x="${num(x)}" y="${num(-fs * 0.6)}" text-anchor="middle">${num(x)}</text>`);
  for (let y = step; y <= D + 1e-9; y += step) ticks.push(`<text class="st-ruler" font-size="${num(fs)}" x="${num(-fs * 0.4)}" y="${num(y)}" dy=".35em" text-anchor="end">${num(y)}</text>`);
  return `
    <rect class="st-floor" x="0" y="0" width="${num(W)}" height="${num(D)}"/>
    <path class="st-grid" d="${lines.join('')}" stroke-width="${num(sw)}"/>
    <rect class="st-edge" x="0" y="0" width="${num(W)}" height="${num(D)}" stroke-width="${num(sw * 3)}"/>
    ${ticks.join('')}
    <text class="st-ruler" font-size="${num(fs)}" x="${num(W)}" y="${num(D + fs * 1.6)}" text-anchor="end">${num(W)} × ${num(D)} m, Raster 1 m</text>`;
}

/** Auswahlrahmen mit Griffen zum Drehen und für die Größe. */
function selectionSvg(board) {
  const ids = selectedIds(board.key);
  if (!ids.length || !board.edit) return '';
  const vb = currentView(board);
  const hs = Math.max(0.08, vb.w / 70);
  return ids.map((id) => board.elements.find((e) => e.id === id)).filter(Boolean).map((el) => {
    const isLine = LINE_SHAPES.includes(el.shape);
    const hw = el.w / 2; const hh = isLine ? Math.max(el.h / 2, hs / 2) : el.h / 2;
    const pad = hs / 2;
    const single = ids.length === 1;
    return `
      <g class="st-sel" transform="translate(${num(el.x)} ${num(el.y)}) rotate(${el.rot})">
        <rect x="${num(-hw - pad)}" y="${num(-hh - pad)}" width="${num(el.w + pad * 2)}" height="${num(hh * 2 + pad * 2)}" stroke-width="${num(hs / 6)}" stroke-dasharray="${num(hs / 2)} ${num(hs / 3)}"/>
        ${single ? `
        <line x1="0" y1="${num(-hh - pad)}" x2="0" y2="${num(-hh - pad - hs * 2)}" stroke-width="${num(hs / 6)}"/>
        <circle class="st-handle" data-handle="rotate" cx="0" cy="${num(-hh - pad - hs * 2.4)}" r="${num(hs * 0.75)}" stroke-width="${num(hs / 5)}"><title>Drehen</title></circle>
        <rect class="st-handle" data-handle="resize" x="${num(hw + pad - hs * 0.7)}" y="${num((isLine ? 0 : hh + pad) - hs * 0.7)}" width="${num(hs * 1.4)}" height="${num(hs * 1.4)}" stroke-width="${num(hs / 5)}"><title>Größe ändern</title></rect>` : ''}
      </g>`;
  }).join('');
}

/** Das ganze SVG eines Boards. */
function svgHtml(board) {
  const visible = (el) => !state.hidden.has(el.category || '');
  const ordered = (list) => [...list.filter((e) => e.shape === 'area'), ...list.filter((e) => e.shape !== 'area')];
  const baseVisible = !state.hidden.has(VENUE_LAYER);
  return `
    <svg class="stage-svg ${board.edit ? 'editable' : ''}" data-board="${esc(board.key)}" viewBox="${vbText(currentView(board))}"
      preserveAspectRatio="xMidYMid meet" role="img" aria-label="${esc(`Bühnenplan ${board.title}`)}" xmlns="http://www.w3.org/2000/svg">
      ${backgroundSvg(board)}
      ${baseVisible ? `<g class="st-layer-base">${ordered(board.base).map((el) => elementSvg(el, board, { base: true })).join('')}</g>` : ''}
      <g class="st-layer">${ordered(board.elements.filter(visible)).map((el) => elementSvg(el, board)).join('')}</g>
      <g class="st-overlay">${selectionSvg(board)}</g>
    </svg>`;
}

// ---------- Ansicht (Zoom / Ausschnitt) ----------

function fullView(board) {
  const m = Math.max(0.6, labelSize(board) * 3);
  return { x: -m, y: -m, w: board.width + m * 2, h: board.depth + m * 2 };
}
const currentView = (board) => state.views[board.key] ?? fullView(board);
const vbText = (v) => `${num(v.x)} ${num(v.y)} ${num(v.w)} ${num(v.h)}`;
function applyView(svg) {
  const board = boards.get(svg.dataset.board);
  if (board) svg.setAttribute('viewBox', vbText(currentView(board)));
}

function zoom(board, factor, center) {
  const v = currentView(board);
  const full = fullView(board);
  const w = Math.min(full.w * 3, Math.max(0.5, v.w / factor));
  const h = (v.h / v.w) * w;
  const c = center ?? { x: v.x + v.w / 2, y: v.y + v.h / 2 };
  state.views[board.key] = { x: c.x - ((c.x - v.x) / v.w) * w, y: c.y - ((c.y - v.y) / v.h) * h, w, h };
  const svg = svgOf(board.key);
  if (svg) { applyView(svg); redrawOverlay(board); }
}

const svgOf = (key) => $$('.stage-svg').find((s) => s.dataset.board === key);

/** Bildschirm → Meter. */
function toBoard(svg, e) {
  const p = svg.createSVGPoint();
  p.x = e.clientX; p.y = e.clientY;
  return p.matrixTransform(svg.getScreenCTM().inverse());
}

// ---------- Auswahl ----------

const selectedIds = (key) => (state.selected.key === key ? state.selected.ids : []);
function select(key, ids) { state.selected = { key, ids }; }

function redrawOverlay(board) {
  const svg = svgOf(board.key);
  const g = svg && $('.st-overlay', svg);
  if (g) g.innerHTML = selectionSvg(board);
}

function redrawElement(board, el) {
  const svg = svgOf(board.key);
  const g = svg && $$('.st-layer .st-el', svg).find((x) => x.dataset.id === el.id);
  if (!g) return;
  const tmp = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  tmp.innerHTML = elementSvg(el, board);
  g.replaceWith(tmp.firstElementChild);
}

// ======================================================================
// Board (Plan + Seitenleiste + Legende)
// ======================================================================

/**
 * board = { key, where, title, width, depth, base, elements, edit,
 *           devices (Kanalbelegung), items, event?, venue? }
 */
async function boardHtml(board) {
  boards.set(board.key, board);
  const types = await svc().getStageTypes();
  board.types = types;
  // Inzwischen gelöschte Elemente (z. B. von jemand anderem) aus der Auswahl nehmen.
  if (state.selected.key === board.key) select(board.key, state.selected.ids.filter((id) => board.elements.some((e) => e.id === id)));
  const categories = [...new Set([...(board.base.length ? [VENUE_LAYER] : []), ...board.elements.map((e) => e.category || '')])];
  return `
    <div class="stage-board ${board.edit ? 'with-lib' : ''}" data-board="${esc(board.key)}">
      ${board.edit ? `<aside class="stage-lib">${libraryHtml(board)}</aside>` : ''}
      <div class="stage-main">
        <div class="stage-tools">
          ${categories.length > 1 || state.hidden.size ? `<div class="stage-layers" role="group" aria-label="Ebenen">
            <span class="muted">Ebenen</span>
            ${categories.map((c) => `<button class="layer ${state.hidden.has(c) ? '' : 'on'}" data-action="stage-layer" data-cat="${esc(c)}" aria-pressed="${!state.hidden.has(c)}">${esc(c || 'Ohne Bereich')}</button>`).join('')}
          </div>` : '<span></span>'}
          <div class="stage-zoom">
            ${board.edit ? `<label class="toggle" title="Beim Verschieben auf 10 cm und beim Drehen auf 15° einrasten"><input type="checkbox" data-change="stage-snap" ${state.snap ? 'checked' : ''}> Einrasten</label>` : ''}
            <div class="switch">
              <button type="button" data-action="stage-zoom" data-f="0.8" title="Verkleinern" aria-label="Verkleinern">−</button>
              <button type="button" data-action="stage-fit" title="Ganzen Plan zeigen">Ganz</button>
              <button type="button" data-action="stage-zoom" data-f="1.25" title="Vergrößern" aria-label="Vergrößern">+</button>
            </div>
          </div>
        </div>
        <div class="stage-canvas" style="aspect-ratio: ${num(fullView(board).w)} / ${num(fullView(board).h)}">${svgHtml(board)}</div>
      </div>
      <aside class="stage-side panel filled">${sideHtml(board)}</aside>
      ${legendHtml(board)}
    </div>`;
}

/** Bausteine zum Antippen, nach Bereich gruppiert. */
function libraryHtml(board) {
  const q = state.typeFilter.trim().toLowerCase();
  const types = board.types.filter((t) => !q || `${t.name} ${t.category} ${t.symbol}`.toLowerCase().includes(q));
  const groups = typesByCategory(types);
  return `
    <h2>Bausteine</h2>
    <div class="search-field">${icon('search')}<input type="search" class="stage-type-filter" data-input="stage-type-filter" data-focus-key="st:type-filter" value="${esc(state.typeFilter)}" placeholder="Suchen" aria-label="Baustein suchen"></div>
    <div class="stage-palette">
      ${[...groups].map(([cat, list], i) => `
        <details ${q || (state.openCats ? state.openCats.has(cat) : i === 1) ? 'open' : ''} data-cat="${esc(cat)}">
          <summary data-action="stage-cat" data-cat="${esc(cat)}"><span>${esc(cat)}</span><span class="muted">${list.length}</span></summary>
          <div class="stage-types">${list.map((t) => `<button class="stage-type" data-action="stage-add" data-type="${esc(t.id)}" title="${esc(`${t.name} (${r2(t.w)} × ${r2(t.h)} m)`)}">${typeIcon(t)}<span>${esc(t.name)}</span></button>`).join('')}</div>
        </details>`).join('') || '<p class="muted">Kein Baustein gefunden.</p>'}
    </div>
    <p class="muted small">Antippen legt den Baustein in die Mitte der Ansicht. Eigene Bausteine unter <a href="#/vorlagen">Vorlagen</a>.</p>`;
}

/** Rechts: Eigenschaften des ausgewählten Elements. */
function sideHtml(board) {
  const ids = selectedIds(board.key);
  const els = ids.map((id) => board.elements.find((e) => e.id === id)).filter(Boolean);
  if (els.length === 1) return inspectorHtml(board, els[0]);
  if (els.length > 1) {
    return `
      <h3>${plural(els.length, 'Element', 'Elemente')} ausgewählt</h3>
      <p class="muted small">Zusammen verschieben: eines davon ziehen oder Pfeiltasten. Umschalt + Klick nimmt Elemente dazu oder heraus.</p>
      ${board.edit ? `<div class="stage-actions">
        <button class="btn small" data-action="stage-duplicate">Duplizieren</button>
        <button class="btn small danger" data-action="stage-delete">Löschen</button>
      </div>` : ''}
      <button class="btn small" data-action="stage-deselect">Auswahl aufheben</button>`;
  }
  if (!board.edit) {
    return `<h3>Bühnenplan</h3><p class="muted small">Tippe auf ein Element für Details. Ziehen verschiebt die Ansicht, zwei Finger oder Mausrad zoomen.</p>${loginHint('Zum Bearbeiten')}`;
  }
  return `<h3>Eigenschaften</h3><p class="muted small">Tippe auf ein Element im Plan, um es zu beschriften, zu drehen oder mit Gerät und Kanal zu verknüpfen. Ziehen verschiebt es, zwei Finger oder Mausrad zoomen.</p>`;
}

function itemOptions(board) {
  if (!board.items) return '';
  return `<datalist id="stage-items">${board.items.map((i) => `<option value="${esc(itemLabel(i))}"></option>`).join('')}</datalist>`;
}
const itemLabel = (i) => (i.inventoryNumber ? `${i.name} (${i.inventoryNumber})` : i.name);

function channelOptions(board, el) {
  const value = el.channel ? `${el.channel.deviceId}|${el.channel.dir}|${el.channel.n}` : '';
  const groups = board.devices.flatMap((d) => ['in', 'out'].map((dir) => {
    const rows = channelRows(d, dir);
    if (!rows.length) return '';
    return `<optgroup label="${esc(`${d.name}, ${dir === 'in' ? 'Eingänge' : 'Ausgänge'}`)}">${rows.map((r) => {
      const v = `${d.id}|${dir}|${r.n}`;
      return `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(`${dir === 'in' ? 'Ein' : 'Aus'} ${r.port.name}${r.label ? `: ${r.label}` : ''}${r.device ? ` (${r.device})` : ''}`)}</option>`;
    }).join('')}</optgroup>`;
  })).join('');
  return `<option value="">Kein Kanal</option>${groups}`;
}

function inspectorHtml(board, el) {
  const edit = board.edit;
  const item = el.itemId ? board.items?.find((i) => i.id === el.itemId) : null;
  const f = (name, labelText, input) => `<label class="st-field st-${name}">${labelText}${input}</label>`;
  const val = (name, attrs = '') => `<input data-field="${name}" data-change="stage-field" data-focus-key="st:${name}" value="${esc(el[name] ?? '')}" ${attrs} ${edit ? '' : 'disabled'}>`;
  const numIn = (name, step, min = '') => `<input type="number" data-field="${name}" data-change="stage-field" data-focus-key="st:${name}" value="${r2(el[name])}" step="${step}" ${min !== '' ? `min="${min}"` : ''} inputmode="decimal" ${edit ? '' : 'disabled'}>`;
  const categories = [...new Set([...board.types.map((t) => t.category), ...board.elements.map((e) => e.category)].filter(Boolean))];
  const chan = el.channel ? channelText(el.channel, board.devices) : '';
  const chanLabel = el.channel && board.channelLabel?.(el.channel);
  if (!edit) {
    return `
      <h3>${esc(elementTitle(el))}</h3>
      <dl class="details small">
        <dt>Art</dt><dd>${esc(el.kind)}${el.category ? `, <span class="muted">${esc(el.category)}</span>` : ''}</dd>
        <dt>Position</dt><dd>${r2(el.x)} m / ${r2(el.y)} m, ${r2(el.rot)}°</dd>
        <dt>Größe</dt><dd>${r2(el.w)} × ${r2(el.h)} m</dd>
        ${el.itemId ? `<dt>Gerät</dt><dd>${item ? `<a href="#/inventar/${esc(item.id)}">${esc(itemLabel(item))}</a>` : 'nicht mehr im Inventar'}</dd>` : ''}
        ${chan ? `<dt>Kanal</dt><dd>${esc(chan)}${chanLabel ? `: ${esc(chanLabel)}` : ''}</dd>` : ''}
        ${el.note ? `<dt>Notiz</dt><dd>${esc(el.note)}</dd>` : ''}
      </dl>
      <button class="btn small" data-action="stage-deselect">Schließen</button>`;
  }
  return `
    <div class="st-inspector-head">
      <h3>${typeIcon(el)} ${esc(el.kind)}</h3>
      <button class="seg ghost" data-action="stage-deselect" title="Auswahl aufheben" aria-label="Auswahl aufheben">${icon('x')}</button>
    </div>
    <div class="st-form">
      ${f('label', 'Beschriftung', val('label', `maxlength="80" placeholder="${esc(el.shape === 'text' ? 'Text' : chanLabel || 'z. B. Gesang Lead, Anna, Spot 3')}"`))}
      <div class="st-grid2">
        ${f('x', 'X (m)', numIn('x', 0.1))}
        ${f('y', 'Y (m)', numIn('y', 0.1))}
        ${f('w', LINE_SHAPES.includes(el.shape) ? 'Länge (m)' : 'Breite (m)', numIn('w', 0.05, 0.05))}
        ${f('h', LINE_SHAPES.includes(el.shape) ? 'Stärke (m)' : el.shape === 'text' ? 'Schriftgröße (m)' : 'Tiefe (m)', numIn('h', 0.05, 0.05))}
      </div>
      <div class="st-rot">
        ${f('rot', 'Drehung (°)', numIn('rot', 15))}
        <button class="seg" data-action="stage-rotate" data-by="-90" title="90° nach links">${icon('rotate')} 90°</button>
        <button class="seg" data-action="stage-rotate" data-by="90" title="90° nach rechts">${icon('rotate', 'flip')} 90°</button>
      </div>
      ${board.items ? `
        <label class="st-field">Gerät aus dem Inventar
          <span class="st-item-wrap">
            <input data-field="item" data-change="stage-field" data-focus-key="st:item" list="stage-items" autocomplete="off" value="${esc(item ? itemLabel(item) : '')}" placeholder="${el.itemId && !item ? 'nicht mehr im Inventar' : 'z. B. Shure SM58'}">
            ${item ? `<a class="patch-link" href="#/inventar/${esc(item.id)}" title="Im Inventar öffnen" aria-label="Im Inventar öffnen">${icon('chevron')}</a>` : ''}
          </span>
        </label>` : ''}
      ${board.devices.length ? `
        <label class="st-field">Kanal (Kanalbelegung)
          <select data-field="channel" data-change="stage-field" data-focus-key="st:channel">${channelOptions(board, el)}</select>
        </label>` : board.event ? `<p class="muted small">Kanal verknüpfen: zuerst eine <a href="#/veranstaltungen/${esc(board.event.id)}/kanaele">Kanalbelegung</a> anlegen.</p>` : ''}
      ${f('note', 'Notiz', `<textarea data-field="note" data-change="stage-field" data-focus-key="st:note" rows="2" maxlength="300" placeholder="z. B. auf Podest, Kabel unter dem Teppich">${esc(el.note)}</textarea>`)}
      <details class="st-more">
        <summary>Form, Farbe und Kürzel ${icon('down')}</summary>
        <div class="st-grid2">
          ${f('kind', 'Art', val('kind', 'maxlength="40"'))}
          ${f('category', 'Ebene / Bereich', `${val('category', 'maxlength="30" list="stage-categories"')}<datalist id="stage-categories">${categories.map((c) => `<option value="${esc(c)}"></option>`).join('')}</datalist>`)}
          ${f('shape', 'Form', `<select data-field="shape" data-change="stage-field" data-focus-key="st:shape">${SHAPES.map((s) => `<option value="${s}" ${s === el.shape ? 'selected' : ''}>${esc(SHAPE_LABEL[s])}</option>`).join('')}</select>`)}
          ${f('symbol', 'Kürzel', val('symbol', 'maxlength="6" placeholder="z. B. M, Mon"'))}
          ${f('color', 'Farbe', `<input type="color" data-field="color" data-change="stage-field" data-focus-key="st:color" value="${esc(el.color)}">`)}
        </div>
        <button class="btn small" data-action="stage-save-type" title="Dieses Element mit Form, Größe und Farbe als neuen Baustein in die Seitenleiste legen">Als Baustein speichern</button>
      </details>
    </div>
    <div class="stage-actions">
      <button class="btn small" data-action="stage-duplicate" title="Strg/⌘ + D">Duplizieren</button>
      <button class="btn small" data-action="stage-arrange" data-to="front">Nach vorne</button>
      <button class="btn small" data-action="stage-arrange" data-to="back">Nach hinten</button>
      <button class="btn small danger" data-action="stage-delete" title="Entf">Löschen</button>
    </div>
    ${itemOptions(board)}
    ${el.updatedBy ? `<p class="muted small">Zuletzt: ${esc(el.updatedBy.name)}</p>` : ''}`;
}

/** Liste aller Elemente – zum Nachschlagen und für den Ausdruck. */
function legendHtml(board, { print = false } = {}) {
  const els = board.elements.filter((e) => (print || !state.hidden.has(e.category || '')) && e.shape !== 'text');
  if (print && !els.length) return '';
  if (!els.length) {
    return board.edit && !board.base.length ? '' : board.base.length && !board.elements.length
      ? '<p class="muted small stage-empty-hint">Noch nichts auf dem Plan. Bausteine aus der Seitenleiste antippen.</p>' : '';
  }
  const groups = new Map();
  for (const el of els) {
    const k = el.category || 'Ohne Bereich';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(el);
  }
  const sel = new Set(print ? [] : selectedIds(board.key));
  return `
    <section class="panel stage-legend">
      <h3>Legende <span class="muted small">${plural(els.length, 'Element', 'Elemente')}</span></h3>
      <div class="stage-legend-cols">
      ${[...groups].map(([cat, list]) => `
        <table class="stage-legend-table">
          <caption>${esc(cat)}</caption>
          <tbody>${list.map((el) => {
            const item = el.itemId ? board.items?.find((i) => i.id === el.itemId) : null;
            const chan = el.channel ? channelText(el.channel, board.devices) : '';
            return `<tr ${print ? '' : `data-action="stage-pick" data-id="${esc(el.id)}"`} class="${sel.has(el.id) ? 'on' : ''}">
              <td class="st-l-icon">${typeIcon(el)}</td>
              <td><strong>${esc(el.label || (el.channel && board.channelLabel?.(el.channel)) || '')}</strong> <span class="muted">${esc(el.kind)}</span>
                ${item ? `<br><span class="small">${esc(itemLabel(item))}</span>` : ''}
                ${el.note ? `<br><span class="small muted">${esc(el.note)}</span>` : ''}</td>
              <td class="st-l-chan small">${esc(chan)}</td>
            </tr>`;
          }).join('')}</tbody>
        </table>`).join('')}
      </div>
    </section>`;
}

// ======================================================================
// Reiter „Bühne“ einer Veranstaltung
// ======================================================================

export async function sectionStage(event) {
  const plans = stagePlans(event);
  if (!plans.length) return stageEmpty(event);
  let planId = state.planByEvent[event.id];
  if (!plans.some((p) => p.id === planId)) planId = plans[0].id;
  state.planByEvent[event.id] = planId;
  const plan = plans.find((p) => p.id === planId);
  const edit = ctx.canEdit();
  const [venues, items] = await Promise.all([svc().listVenues(), svc().listItems()]);
  const { venue, elements: base } = planBase(plan, venues);
  const size = planSize(plan, venues);
  const devices = patchDevices(event);
  const planned = new Set(event.items.map((e) => e.itemId));
  const choices = items.filter((i) => i.kind !== 'verbrauch' && (i.condition !== 'ausgemustert' || planned.has(i.id)))
    .sort((a, b) => (planned.has(b.id) - planned.has(a.id)) || a.name.localeCompare(b.name, 'de', { numeric: true }));
  itemByLabel = new Map(choices.map((i) => [itemLabel(i).toLowerCase(), i]));
  const byId = new Map(items.map((i) => [i.id, i]));
  const missing = stageItemIds(event).filter((id) => byId.has(id) && !planned.has(id));
  const closed = Boolean(event.returnCheck.completedAt);

  const board = {
    key: `plan:${plan.id}`, where: { eventId: event.id, planId: plan.id }, title: `${event.title}, ${plan.name}`,
    ...size, base, elements: plan.elements, edit, devices, items: choices, event, plan,
    channelLabel: (c) => devices.find((d) => d.id === c.deviceId)?.channels.find((x) => x.dir === c.dir && x.n === c.n)?.label ?? '',
  };
  return `
    <div class="tools-row">
      <div class="switch wrap stage-plans" role="tablist" aria-label="Bühnenpläne">
        ${plans.map((p) => `<button type="button" class="${p.id === plan.id ? 'on' : ''}" role="tab" aria-selected="${p.id === plan.id}" data-action="stage-plan" data-plan="${esc(p.id)}">${esc(p.name)} <span class="muted">${p.elements.length}</span></button>`).join('')}
      </div>
      ${edit ? `<button class="btn soft" data-action="stage-new-plan" title="Weiterer Plan, z. B. für einen Umbau, einen anderen Akt oder eine Formation">${icon('plus')} Plan</button>` : ''}
      <span class="muted stage-sub">${venue ? `<a href="#/orte/${esc(venue.id)}">${esc(venue.name)}</a>, ` : plan.base ? 'Ort (Kopie, Original gelöscht), ' : 'Freie Fläche, '}${num(size.width)} × ${num(size.depth)} m${plan.notes ? `, ${esc(plan.notes)}` : ''}</span>
      <span class="spacer"></span>
      ${edit ? `<button class="btn" data-action="stage-edit-plan">${icon('pencil')} Plan bearbeiten</button>` : ''}
      <button class="btn" data-action="stage-print">${icon('printer')} Drucken</button>
    </div>
    ${edit ? '' : loginHint('Zum Bearbeiten')}
    ${missing.length && edit && !closed ? `
      <p class="patch-missing warn-notice">${plural(missing.length, 'verknüpftes Gerät steht', 'verknüpfte Geräte stehen')} noch nicht auf der Geräteliste: ${missing.map((id) => esc(byId.get(id).name)).join(', ')}.
        <button class="btn small" data-action="stage-add-items">Zur Geräteliste hinzufügen</button></p>` : ''}
    <div class="stage-print-head">
      <strong>Bühnenplan, ${esc(event.title)}, ${esc(plan.name)}</strong>
      <span>${esc([event.date ? fmtDate(event.date) : '', venue?.name ?? event.location].filter(Boolean).join(', '))}</span>
    </div>
    ${await boardHtml(board)}`;
}

/**
 * Ein Bühnenplan als fertiges Blatt (für die PDF-Mappe, views/mappe.js):
 * ganzer Plan mit allen Ebenen, ohne Bedienelemente, dazu die Legende.
 */
export function planSheetHtml(event, plan, { venues = [], items = [] } = {}) {
  const { venue, elements: base } = planBase(plan, venues);
  const size = planSize(plan, venues);
  const devices = patchDevices(event);
  const board = {
    key: `print:${plan.id}`, title: `${event.title}, ${plan.name}`, ...size, base, elements: plan.elements, edit: false, devices, items,
    channelLabel: (c) => devices.find((d) => d.id === c.deviceId)?.channels.find((x) => x.dir === c.dir && x.n === c.n)?.label ?? '',
  };
  const v = fullView(board);
  const ordered = (list) => [...list.filter((e) => e.shape === 'area'), ...list.filter((e) => e.shape !== 'area')];
  return `
    <p class="muted small">${esc([venue ? `Ort: ${venue.name}` : plan.base ? 'Ort (Kopie)' : 'Freie Fläche', `${num(size.width)} × ${num(size.depth)} m`, plan.notes].filter(Boolean).join(', '))}</p>
    <div class="mp-plan" style="aspect-ratio: ${num(v.w)} / ${num(v.h)}">
      <svg class="stage-svg-print" viewBox="${vbText(v)}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${esc(`Bühnenplan ${board.title}`)}" xmlns="http://www.w3.org/2000/svg">
        ${backgroundSvg(board)}
        <g class="st-layer-base">${ordered(base).map((el) => elementSvg(el, board, { base: true })).join('')}</g>
        <g class="st-layer">${ordered(plan.elements).map((el) => elementSvg(el, board)).join('')}</g>
      </svg>
    </div>
    ${legendHtml(board, { print: true })}`;
}

async function stageEmpty(event) {
  if (!ctx.canEdit()) return `<p class="empty">Für diese Veranstaltung gibt es noch keinen Bühnenplan.</p>${loginHint('Um einen anzulegen,')}`;
  const [venues, events] = await Promise.all([svc().listVenues(), svc().listEvents()]);
  const loc = (event.location || '').toLowerCase();
  const guess = venues.find((v) => loc && (loc.includes(v.name.toLowerCase()) || v.name.toLowerCase().includes(loc)));
  const others = events.filter((e) => e.id !== event.id && stagePlans(e).length);
  return `
    <section class="panel start-box">
      <h2>Bühnenplan anlegen</h2>
      <p class="muted">Zeichnet auf, wo was steht: Mikrofone, Monitore, Scheinwerfer, Instrumente, Podeste, Positionen von Schauspieler:innen oder Tänzer:innen, Requisiten, Kabelwege. Alles lässt sich frei verschieben, drehen und beschriften und mit dem Inventar und der Kanalbelegung verknüpfen.</p>
      <div class="row stage-start-row">
        <label>Ort
          <select id="stage-start-venue">
            ${venues.map((v) => `<option value="${esc(v.id)}" ${v === guess ? 'selected' : ''}>${esc(v.name)} (${num(v.width)} × ${num(v.depth)} m)</option>`).join('')}
            <option value="" ${venues.length ? '' : 'selected'}>Freie Fläche (ohne Ort)</option>
          </select>
        </label>
        <button class="btn primary" data-action="stage-create">Plan anlegen</button>
      </div>
      <p class="muted small">${venues.length ? '' : 'Noch keine Orte angelegt. '}Orte wie Aula oder Forum mit Bühne, Steckdosen und Anschlüssen einmal anlegen und immer wieder benutzen: <a href="#/orte">Orte verwalten</a>.</p>
      ${others.length ? `
        <hr>
        <h3>Oder von einer anderen Veranstaltung übernehmen</h3>
        <div class="row patch-copy">
          <select id="stage-copy-from" aria-label="Bühnenplan">
            ${others.map((e) => `<optgroup label="${esc(`${e.title}${e.date ? `, ${fmtDate(e.date)}` : ''}`)}">${stagePlans(e).map((p) => `<option value="${esc(`${e.id}|${p.id}`)}">${esc(p.name)} (${plural(p.elements.length, 'Element', 'Elemente')})</option>`).join('')}</optgroup>`).join('')}
          </select>
          <button class="btn" data-action="stage-copy">Übernehmen</button>
        </div>` : ''}
    </section>`;
}


// ======================================================================
// Orte
// ======================================================================

export async function viewVenues(id) {
  if (id) return viewVenue(id);
  const [venues, events] = await Promise.all([svc().listVenues(), svc().listEvents()]);
  const edit = ctx.canEdit();
  return `
    ${areaHead('Veranstaltungen', AREA_TABS.veranstaltungen, 'orte', edit ? `<button class="btn primary" data-action="stage-new-venue">${icon('plus')} Ort</button>` : '')}
    <p class="lead">Orte sind die Grundlage für Bühnenpläne: Größe des Raums, Bühne, Publikum, Wände, Steckdosen, Stagebox-Anschlüsse, Traversen, Notausgänge. Jede Veranstaltung legt ihre Pläne darauf. Ändert ihr hier etwas (z. B. eine neue Steckdose), sehen es alle Pläne.</p>
    ${edit ? '' : loginHint('Zum Anlegen')}
    ${venues.length ? `<div class="stage-venues">${venues.map((v) => {
      const used = venueUsage(v.id, events);
      const board = { key: `preview:${v.id}`, width: v.width, depth: v.depth, base: [], elements: v.elements, edit: false, devices: [], title: v.name };
      return `
        <a class="stage-venue-card" href="#/orte/${esc(v.id)}">
          <div class="stage-preview">${previewSvg(board)}</div>
          <div class="pad">
            <strong>${esc(v.name)}</strong>
            <span class="muted small">${num(v.width)} × ${num(v.depth)} m, ${plural(v.elements.length, 'Element', 'Elemente')}, ${used.length ? `in ${plural(used.length, 'Plan', 'Plänen')}` : 'noch nicht benutzt'}</span>
          </div>
        </a>`;
    }).join('')}</div>` : '<p class="empty">Noch keine Orte angelegt.</p>'}`;
}

/** Kleine Vorschau ohne Bedienung. */
function previewSvg(board) {
  const v = fullView(board);
  return `<svg class="stage-svg-preview" viewBox="${vbText(v)}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <rect class="st-floor" x="0" y="0" width="${num(board.width)}" height="${num(board.depth)}"/>
    <rect class="st-edge" x="0" y="0" width="${num(board.width)}" height="${num(board.depth)}" stroke-width="${num(Math.max(board.width, board.depth) / 200)}"/>
    ${[...board.elements.filter((e) => e.shape === 'area'), ...board.elements.filter((e) => e.shape !== 'area')].map((el) => elementSvg(el, board)).join('')}
  </svg>`;
}

async function viewVenue(id) {
  const [venue, events] = await Promise.all([svc().getVenue(id), svc().listEvents()]);
  const edit = ctx.canEdit();
  const used = venueUsage(venue.id, events);
  const board = {
    key: `venue:${venue.id}`, where: { venueId: venue.id }, title: venue.name,
    width: venue.width, depth: venue.depth, base: [], elements: venue.elements, edit, devices: [], items: null, venue,
  };
  return `
    ${pageHead({
    title: venue.name, back: { href: '#/orte', label: 'Orte', always: true },
    sub: `${num(venue.width)} × ${num(venue.depth)} m${venue.notes ? `, ${esc(venue.notes)}` : ''}`,
    actions: `
      <button class="btn" data-action="stage-print">${icon('printer')} Drucken</button>
      ${edit ? `<button class="btn" data-action="stage-copy-venue" data-venue="${esc(venue.id)}">${icon('copy')} Kopieren</button>
      <button class="btn primary" data-action="stage-edit-venue" data-venue="${esc(venue.id)}">${icon('pencil')} Bearbeiten</button>` : ''}`,
  })}
    <p class="lead">Hier gehört hin, was an diesem Ort <strong>immer</strong> so ist: Bühne, Publikum, Wände, Steckdosen, Anschlüsse, Traversen, Notausgänge. Was nur für eine Veranstaltung gilt, kommt in deren Bühnenplan.</p>
    <div class="stage-print-head"><strong>Ort, ${esc(venue.name)}</strong><span>${num(venue.width)} × ${num(venue.depth)} m</span></div>
    ${await boardHtml(board)}
    ${used.length ? `
      <section class="panel stage-used">
        <div class="panel-head"><h2>Benutzt in</h2></div>
        <ul class="rows">${used.map(({ event, plan }) => `<li><a class="row-link" href="#/veranstaltungen/${esc(event.id)}/buehne" data-action="stage-goto-plan" data-event="${esc(event.id)}" data-plan="${esc(plan.id)}"><span class="row-main"><strong>${esc(event.title)}</strong><span class="sub">${esc([plan.name, event.date ? fmtDate(event.date) : ''].filter(Boolean).join(', '))}</span></span></a></li>`).join('')}</ul>
      </section>` : ''}`;
}

// ======================================================================
// Einstellungen: Bausteine
// ======================================================================

export async function stageTypesCard() {
  const types = await svc().getStageTypes();
  const edit = ctx.canEdit();
  const dis = edit ? '' : 'disabled';
  const row = (t) => `
    <tr class="stage-type-row" data-id="${esc(t.id ?? '')}">
      <td class="st-t-icon">${typeIcon(t)}</td>
      <td><input name="name" value="${esc(t.name)}" maxlength="40" required aria-label="Name" ${dis}></td>
      <td><input name="category" value="${esc(t.category)}" maxlength="30" list="stage-type-cats" aria-label="Bereich" ${dis}></td>
      <td><select name="shape" aria-label="Form" ${dis}>${SHAPES.map((s) => `<option value="${s}" ${s === t.shape ? 'selected' : ''}>${esc(SHAPE_LABEL[s])}</option>`).join('')}</select></td>
      <td><input name="w" type="number" min="0.05" max="${MAX_SIZE}" step="0.05" value="${r2(t.w)}" aria-label="Breite in m" inputmode="decimal" ${dis}></td>
      <td><input name="h" type="number" min="0.05" max="${MAX_SIZE}" step="0.05" value="${r2(t.h)}" aria-label="Tiefe in m" inputmode="decimal" ${dis}></td>
      <td><input name="color" type="color" value="${esc(t.color)}" aria-label="Farbe" ${dis}></td>
      <td><input name="symbol" value="${esc(t.symbol)}" maxlength="6" aria-label="Kürzel" ${dis}></td>
      ${edit ? `<td><button type="button" class="seg ghost" data-action="stage-type-remove" title="Entfernen" aria-label="Entfernen">${icon('x')}</button></td>` : ''}
    </tr>`;
  return `
    <section class="panel" id="stage-types">
      <h2>Bühnenplan-Bausteine</h2>
      <p class="muted small">Die Bausteine in der Seitenleiste des Bühnenplans. Ergänzt, was ihr braucht (z. B. Nebelmaschine, In-Ear-Sender, Beamer), und gruppiert sie mit „Bereich“. Der Bereich ist gleichzeitig die Ebene, die man im Plan ein- und ausblenden kann. Größen in Metern. Bestehende Pläne ändern sich dadurch nicht. Räume mit Grundriss stehen unter <a href="#/orte">Orte</a>.</p>
      <details>
        <summary>${plural(types.length, 'Baustein', 'Bausteine')} bearbeiten</summary>
        <form id="stage-types-form">
          <div class="table-scroll">
            <table class="stage-types-table">
              <thead><tr><th></th><th>Name</th><th>Bereich</th><th>Form</th><th>Breite</th><th>Tiefe</th><th>Farbe</th><th>Kürzel</th>${edit ? '<th></th>' : ''}</tr></thead>
              <tbody id="stage-type-rows">${types.map(row).join('')}</tbody>
            </table>
          </div>
          <datalist id="stage-type-cats">${[...new Set(types.map((t) => t.category))].map((c) => `<option value="${esc(c)}"></option>`).join('')}</datalist>
          ${edit ? `<div class="dialog-actions">
            <button type="button" class="btn" data-action="stage-type-add">${icon('plus')} Baustein</button>
            <button type="button" class="btn" data-action="stage-type-reset">Standard wiederherstellen</button>
            <span class="spacer"></span>
            <button type="button" class="btn primary" data-action="stage-types-save">Speichern</button>
          </div>` : loginHint('Zum Ändern')}
        </form>
      </details>
    </section>`;
}

function readTypes() {
  return $$('#stage-type-rows .stage-type-row').map((r) => ({
    id: r.dataset.id || undefined,
    ...Object.fromEntries($$('input, select', r).map((i) => [i.name, ['w', 'h'].includes(i.name) ? Number(i.value) : i.value])),
  }));
}

// ======================================================================
// Ziehen, Drehen, Größe, Zoom
// ======================================================================

let drag = null;          // laufende Bewegung
const pointers = new Map(); // Finger auf dem Plan (für Zoom mit zwei Fingern)

const snapTo = (v, step) => (state.snap ? Math.round(v / step) * step : v);

function onPointerDown(e) {
  const svg = e.target.closest?.('.stage-svg');
  if (!svg || (e.button && e.button !== 0)) return;
  const board = boards.get(svg.dataset.board);
  if (!board) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  svg.setPointerCapture?.(e.pointerId);
  e.preventDefault();
  if (pointers.size === 2) {
    // Zweiter Finger: aus Ziehen wird Zoomen.
    const [a, b] = [...pointers.values()];
    drag = { mode: 'pinch', board, svg, dist: Math.hypot(a.x - b.x, a.y - b.y), view: { ...currentView(board) } };
    renderGate.held = true;
    return;
  }
  const p = toBoard(svg, e);
  const handle = e.target.closest('[data-handle]');
  const g = e.target.closest('.st-el:not(.st-base)');
  const el = g && board.elements.find((x) => x.id === g.dataset.id);
  renderGate.held = true;
  if (handle && board.edit) {
    const target = board.elements.find((x) => x.id === selectedIds(board.key)[0]);
    if (target) { drag = { mode: handle.dataset.handle, board, svg, el: target, start: p, orig: { ...target } }; return; }
  }
  if (el) {
    let ids = selectedIds(board.key);
    let picked = false;
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      ids = ids.includes(el.id) ? ids.filter((x) => x !== el.id) : [...ids, el.id];
      picked = true;
    } else if (!ids.includes(el.id)) { ids = [el.id]; picked = true; }
    select(board.key, ids);
    redrawOverlay(board);
    const moving = board.edit ? ids.map((id) => board.elements.find((x) => x.id === id)).filter(Boolean) : [];
    drag = { mode: 'move', board, svg, start: p, picked, els: moving.map((x) => ({ el: x, x: x.x, y: x.y })), moved: false };
    return;
  }
  drag = { mode: 'pan', board, svg, startClient: { x: e.clientX, y: e.clientY }, view: { ...currentView(board) }, moved: false };
}

function onPointerMove(e) {
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!drag) return;
  const { board, svg } = drag;
  if (drag.mode === 'pinch') {
    if (pointers.size < 2) return;
    const [a, b] = [...pointers.values()];
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    state.views[board.key] = drag.view;
    const mid = toBoard(svg, { clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
    zoom(board, dist / drag.dist, mid);
    drag.view = { ...currentView(board) };
    drag.dist = dist;
    return;
  }
  if (drag.mode === 'pan') {
    const rect = svg.getBoundingClientRect();
    const v = drag.view;
    // Pixel → Meter (bei „meet“ zählt die knappere Richtung)
    const scale = Math.max(v.w / rect.width, v.h / rect.height);
    const dx = (e.clientX - drag.startClient.x) * scale;
    const dy = (e.clientY - drag.startClient.y) * scale;
    if (Math.abs(dx) + Math.abs(dy) > scale * 4) drag.moved = true;
    state.views[board.key] = { ...v, x: v.x - dx, y: v.y - dy };
    applyView(svg);
    return;
  }
  const p = toBoard(svg, e);
  if (drag.mode === 'move') {
    if (!drag.els.length) return;
    const dx = p.x - drag.start.x; const dy = p.y - drag.start.y;
    if (!drag.moved && Math.hypot(dx, dy) < currentView(board).w / 200) return;
    drag.moved = true;
    for (const m of drag.els) {
      m.el.x = r2(snapTo(m.x + dx, 0.1));
      m.el.y = r2(snapTo(m.y + dy, 0.1));
      redrawElement(board, m.el);
    }
    redrawOverlay(board);
    return;
  }
  const el = drag.el;
  if (drag.mode === 'rotate') {
    const deg = (Math.atan2(p.y - el.y, p.x - el.x) * 180) / Math.PI + 90;
    el.rot = r2((((e.shiftKey || !state.snap ? deg : Math.round(deg / 15) * 15) % 360) + 360) % 360);
  } else if (drag.mode === 'resize') {
    const a = (-el.rot * Math.PI) / 180;
    const lx = (p.x - el.x) * Math.cos(a) - (p.y - el.y) * Math.sin(a);
    const ly = (p.x - el.x) * Math.sin(a) + (p.y - el.y) * Math.cos(a);
    el.w = r2(Math.max(0.05, snapTo(Math.abs(lx) * 2, 0.05)));
    if (!LINE_SHAPES.includes(el.shape)) el.h = r2(Math.max(0.05, snapTo(Math.abs(ly) * 2, 0.05)));
  }
  drag.moved = true;
  redrawElement(board, el);
  redrawOverlay(board);
}

async function onPointerUp(e) {
  pointers.delete(e.pointerId);
  if (!drag) return;
  const d = drag;
  if (d.mode === 'pinch') {
    if (pointers.size) return; // noch ein Finger drauf
    drag = null;
    releaseGate();
    return;
  }
  drag = null;
  try {
    if (d.mode === 'pan') {
      if (!d.moved && selectedIds(d.board.key).length) { select(null, []); releaseGate(true); return; }
      releaseGate();
      return;
    }
    if (d.mode === 'move') {
      if (!d.moved) { releaseGate(d.picked); return; }
      renderGate.held = false;
      renderGate.pending = false;
      const changes = d.els.map((m) => ({ id: m.el.id, x: m.el.x, y: m.el.y }));
      if (changes.length === 1) await svc().updateStageElement(d.board.where, changes[0].id, { x: changes[0].x, y: changes[0].y });
      else await svc().updateStageElements(d.board.where, changes);
      return;
    }
    renderGate.held = false;
    renderGate.pending = false;
    if (!d.moved) { ctx.render(); return; }
    const { el, orig } = d;
    const input = d.mode === 'rotate' ? { rot: el.rot } : { w: el.w, h: el.h };
    if (JSON.stringify(input) !== JSON.stringify(d.mode === 'rotate' ? { rot: orig.rot } : { w: orig.w, h: orig.h })) {
      await svc().updateStageElement(d.board.where, el.id, input);
    }
  } catch (err) {
    renderGate.held = false;
    ctx.handleError(err);
    ctx.render();
  }
}

/** Ziehen vorbei: jetzt darf wieder neu gezeichnet werden. */
function releaseGate(force = false) {
  const pending = renderGate.pending;
  renderGate.held = false;
  renderGate.pending = false;
  if (pending || force) ctx.render();
}

function onWheel(e) {
  const svg = e.target.closest?.('.stage-svg');
  if (!svg) return;
  const board = boards.get(svg.dataset.board);
  if (!board) return;
  e.preventDefault();
  // Trackpad-Pinch kommt als Wheel mit ctrlKey und kleinen Werten.
  const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
  zoom(board, factor, toBoard(svg, e));
}

function activeBoard() {
  const key = state.selected.key;
  return key && svgOf(key) ? boards.get(key) : null;
}

async function onKey(e) {
  const board = activeBoard();
  if (!board || !board.edit || !selectedIds(board.key).length) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable]') || $('dialog[open]')) return;
  const els = selectedIds(board.key).map((id) => board.elements.find((x) => x.id === id)).filter(Boolean);
  if (!els.length) return;
  const step = e.shiftKey ? 0.5 : 0.1;
  const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  try {
    if (moves[e.key]) {
      e.preventDefault();
      const [dx, dy] = moves[e.key];
      await svc().updateStageElements(board.where, els.map((el) => ({ id: el.id, x: r2(el.x + dx), y: r2(el.y + dy) })));
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      await deleteSelected(board);
    } else if ((e.key === 'r' || e.key === 'R') && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      const by = e.shiftKey ? -15 : 15;
      await svc().updateStageElements(board.where, els.map((el) => ({ id: el.id, rot: el.rot + by })));
    } else if (e.key === 'd' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      await duplicateSelected(board);
    } else if (e.key === 'Escape') {
      select(null, []);
      ctx.render();
    }
  } catch (err) { ctx.handleError(err); }
}

// ======================================================================
// Aktionen
// ======================================================================

const boardOf = (el) => boards.get(el.closest('[data-board]')?.dataset.board) ?? activeBoard();
const resultBoard = (board, result) => (board.where.venueId ? result : stagePlans(result).find((p) => p.id === board.where.planId));

async function deleteSelected(board) {
  const ids = selectedIds(board.key);
  if (!ids.length) return;
  if (ids.length > 3 && !(await confirmDialog(`${ids.length} Elemente löschen?`, 'Löschen', true))) return;
  select(null, []);
  await svc().deleteStageElements(board.where, ids);
}

async function duplicateSelected(board) {
  const els = selectedIds(board.key).map((id) => board.elements.find((x) => x.id === id)).filter(Boolean);
  if (!els.length) return;
  const off = state.snap ? 0.5 : 0.4;
  const result = await svc().addStageElements(board.where, els.map((el) => ({ ...elementContent(el), x: r2(el.x + off), y: r2(el.y + off) })));
  const list = resultBoard(board, result).elements;
  select(board.key, list.slice(-els.length).map((x) => x.id));
  await ctx.render();
}

/** Ein Inventar-Eintrag aus dem Textfeld („Shure SM58 (T-012)“). */
function itemFromInput(value) {
  return itemByLabel.get(String(value).trim().toLowerCase()) ?? null;
}

async function openPlanDialog(planId) {
  const eventId = $('#event-view').dataset.event;
  const [event, venues, events] = await Promise.all([svc().getEvent(eventId), svc().listVenues(), svc().listEvents()]);
  const plan = planId ? stagePlans(event).find((p) => p.id === planId) : null;
  const dlg = $('#stage-plan-dialog');
  const form = $('form', dlg);
  form.reset();
  $('h2', dlg).textContent = plan ? 'Bühnenplan bearbeiten' : 'Neuer Bühnenplan';
  const current = plan ? stagePlans(event).find((p) => p.id === plan.id) : stagePlans(event).find((p) => p.id === state.planByEvent[event.id]);
  form.elements.venueId.innerHTML = `${venues.map((v) => `<option value="${esc(v.id)}">${esc(v.name)} (${num(v.width)} × ${num(v.depth)} m)</option>`).join('')}<option value="">Freie Fläche (ohne Ort)</option>`;
  form.elements.venueId.value = (plan ?? current)?.venueId ?? '';
  const copies = [
    ...stagePlans(event).map((p) => ({ v: `${event.id}|${p.id}`, l: `Kopie von „${p.name}“` })),
    ...events.filter((e) => e.id !== event.id).flatMap((e) => stagePlans(e).map((p) => ({ v: `${e.id}|${p.id}`, l: `Kopie von „${p.name}“ (${e.title})` }))),
  ];
  form.elements.copy.innerHTML = `<option value="">Leer</option>${copies.map((c) => `<option value="${esc(c.v)}">${esc(c.l)}</option>`).join('')}`;
  form.elements.copy.value = !plan && current ? `${event.id}|${current.id}` : '';
  $('.stage-copy-row', dlg).hidden = Boolean(plan);
  form.elements.name.value = plan?.name ?? '';
  form.elements.width.value = plan?.width ?? current?.width ?? 10;
  form.elements.depth.value = plan?.depth ?? current?.depth ?? 8;
  form.elements.notes.value = plan?.notes ?? '';
  $('#stage-plan-delete', dlg).hidden = !plan;
  dlg.dataset.plan = plan?.id ?? '';
  dlg.dataset.version = plan?.version ?? '';
  dlg.dataset.event = event.id;
  syncPlanDialog();
  dlg.showModal();
  form.elements.name.focus();
}

function syncPlanDialog() {
  const form = $('#stage-plan-form');
  const copying = Boolean(form.elements.copy.value) && !$('.stage-copy-row').hidden;
  $('.stage-venue-row', form).hidden = copying;
  $('.stage-size-row', form).hidden = copying || Boolean(form.elements.venueId.value);
  for (const n of ['width', 'depth']) form.elements[n].required = !$('.stage-size-row', form).hidden;
}

async function savePlan(e) {
  e.preventDefault();
  const dlg = $('#stage-plan-dialog');
  const f = e.target.elements;
  const input = { name: f.name.value, notes: f.notes.value };
  try {
    if (dlg.dataset.plan) {
      Object.assign(input, { venueId: f.venueId.value || null, width: Number(f.width.value), depth: Number(f.depth.value) });
      await svc().updateStagePlan(dlg.dataset.event, dlg.dataset.plan, input, Number(dlg.dataset.version));
    } else {
      if (f.copy.value) {
        const [fromEventId, fromPlanId] = f.copy.value.split('|');
        Object.assign(input, { fromEventId, fromPlanId });
      } else Object.assign(input, { venueId: f.venueId.value || null, width: Number(f.width.value), depth: Number(f.depth.value) });
      const event = await svc().createStagePlan(dlg.dataset.event, input);
      state.planByEvent[event.id] = stagePlans(event).at(-1).id;
    }
    dlg.close();
    ctx.render();
  } catch (err) {
    if (err.status === 409) dlg.close();
    ctx.handleError(err);
  }
}

async function openVenueDialog(venueId) {
  const venue = venueId ? await svc().getVenue(venueId) : null;
  const dlg = $('#stage-venue-dialog');
  const form = $('form', dlg);
  form.reset();
  $('h2', dlg).textContent = venue ? 'Ort bearbeiten' : 'Neuer Ort';
  form.elements.name.value = venue?.name ?? '';
  form.elements.width.value = venue?.width ?? 16;
  form.elements.depth.value = venue?.depth ?? 12;
  form.elements.notes.value = venue?.notes ?? '';
  form.elements.preset.value = 'buehne';
  $('.stage-preset-row', dlg).hidden = Boolean(venue);
  $('#stage-venue-delete', dlg).hidden = !venue;
  dlg.dataset.venue = venue?.id ?? '';
  dlg.dataset.version = venue?.version ?? '';
  dlg.showModal();
  form.elements.name.focus();
}

async function saveVenue(e) {
  e.preventDefault();
  const dlg = $('#stage-venue-dialog');
  const f = e.target.elements;
  const input = { name: f.name.value, width: Number(f.width.value), depth: Number(f.depth.value), notes: f.notes.value };
  try {
    if (dlg.dataset.venue) {
      await svc().updateVenue(dlg.dataset.venue, input, Number(dlg.dataset.version));
      delete state.views[`venue:${dlg.dataset.venue}`];
      dlg.close();
    } else {
      const venue = await svc().createVenue({ ...input, preset: f.preset.value });
      dlg.close();
      location.hash = `#/orte/${venue.id}`;
    }
  } catch (err) {
    if (err.status === 409) dlg.close();
    ctx.handleError(err);
  }
}

function addPosition(board, type) {
  const v = currentView(board);
  const full = { x1: 0, y1: 0, x2: board.width, y2: board.depth };
  const off = (state.addCount++ % 6) * 0.4;
  let x = Math.min(full.x2, Math.max(full.x1, v.x + v.w / 2 + off - 0.8));
  let y = Math.min(full.y2, Math.max(full.y1, v.y + v.h / 2 + off - 0.8));
  if (type.shape === 'area') { x = Math.min(x, board.width - type.w / 2); y = Math.min(y, board.depth - type.h / 2); }
  return { x: r2(snapTo(Math.max(0, x), 0.1)), y: r2(snapTo(Math.max(0, y), 0.1)) };
}

registerActions({
  'stage-plan': (el) => {
    state.planByEvent[$('#event-view').dataset.event] = el.dataset.plan;
    ctx.render();
  },
  'stage-create': async () => {
    const eventId = $('#event-view').dataset.event;
    const venueId = $('#stage-start-venue').value || null;
    const event = await svc().createStagePlan(eventId, venueId ? { venueId } : { name: 'Bühnenplan', width: 10, depth: 8 });
    state.planByEvent[eventId] = stagePlans(event).at(-1).id;
    toast('Bühnenplan angelegt.');
    ctx.render();
  },
  'stage-copy': async () => {
    const eventId = $('#event-view').dataset.event;
    const [fromEventId, fromPlanId] = $('#stage-copy-from').value.split('|');
    const event = await svc().createStagePlan(eventId, { fromEventId, fromPlanId });
    state.planByEvent[eventId] = stagePlans(event).at(-1).id;
    toast('Bühnenplan übernommen.');
    ctx.render();
  },
  'stage-new-plan': () => openPlanDialog(null),
  'stage-edit-plan': () => openPlanDialog(state.planByEvent[$('#event-view').dataset.event]),
  'stage-delete-plan': async () => {
    const dlg = $('#stage-plan-dialog');
    const name = $('form', dlg).elements.name.value;
    dlg.close();
    if (!(await confirmDialog(`Bühnenplan „${name}“ mit allen Elementen löschen? Er liegt danach 30 Tage im Papierkorb.`, 'Löschen', true))) return;
    await svc().deleteStagePlan(dlg.dataset.event, dlg.dataset.plan);
    const planId = dlg.dataset.plan;
    trashToast(svc(), name, planId, { onRestore: (res) => { state.planByEvent[res.eventId] = planId; ctx.render(); } });
  },
  'stage-new-venue': () => openVenueDialog(null),
  'stage-edit-venue': (el) => openVenueDialog(el.dataset.venue),
  'stage-copy-venue': async (el) => {
    const venue = await svc().getVenue(el.dataset.venue);
    const name = await textDialog('Name des neuen Ortes', `${venue.name} (Kopie)`);
    if (!name) return;
    const copy = await svc().createVenue({ name, width: venue.width, depth: venue.depth, notes: venue.notes, fromVenueId: venue.id });
    location.hash = `#/orte/${copy.id}`;
  },
  'stage-delete-venue': async () => {
    const dlg = $('#stage-venue-dialog');
    const name = $('form', dlg).elements.name.value;
    dlg.close();
    const used = venueUsage(dlg.dataset.venue, await svc().listEvents()).length;
    const msg = `Ort „${name}“ löschen?${used ? ` ${plural(used, 'Bühnenplan behält', 'Bühnenpläne behalten')} eine Kopie davon.` : ''}`;
    if (!(await confirmDialog(msg, 'Löschen', true))) return;
    const res = await svc().deleteVenue(dlg.dataset.venue);
    trashToast(svc(), name, res.trashId ?? dlg.dataset.venue);
    location.hash = '#/orte';
  },
  'stage-goto-plan': (el) => { state.planByEvent[el.dataset.event] = el.dataset.plan; },
  'stage-print': () => window.print(),
  'stage-zoom': (el) => { const b = boardOf(el); if (b) zoom(b, Number(el.dataset.f)); },
  'stage-fit': (el) => {
    const b = boardOf(el);
    if (!b) return;
    delete state.views[b.key];
    const svg = svgOf(b.key);
    if (svg) { applyView(svg); redrawOverlay(b); }
  },
  // Aufklappen macht der Browser selbst; hier wird es nur für das nächste Zeichnen gemerkt.
  'stage-cat': (el) => {
    state.openCats ??= new Set($$('.stage-palette details[open]').map((d) => d.dataset.cat));
    const c = el.dataset.cat;
    if (el.parentElement.open) state.openCats.delete(c); else state.openCats.add(c);
  },
  'stage-layer': (el) => {
    const c = el.dataset.cat;
    if (state.hidden.has(c)) state.hidden.delete(c); else state.hidden.add(c);
    ctx.render();
  },
  'stage-add': async (el) => {
    const board = boardOf(el);
    const type = board.types.find((t) => t.id === el.dataset.type);
    if (!type) return;
    const result = await svc().addStageElement(board.where, { typeId: type.id, ...addPosition(board, type) });
    const added = resultBoard(board, result).elements.at(-1);
    state.hidden.delete(added.category || '');
    select(board.key, [added.id]);
    await ctx.render();
    // Auf schmalen Bildschirmen liegt die Seitenleiste unter dem Plan: zurück zum Plan.
    if (window.matchMedia('(max-width: 1000px)').matches) svgOf(board.key)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  },
  'stage-pick': (el) => {
    const board = boardOf(el);
    if (!board) return;
    select(board.key, [el.dataset.id]);
    ctx.render().then(() => svgOf(board.key)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  },
  'stage-deselect': () => { select(null, []); ctx.render(); },
  'stage-delete': async (el) => { const b = boardOf(el); if (b) await deleteSelected(b); },
  'stage-duplicate': async (el) => { const b = boardOf(el); if (b) await duplicateSelected(b); },
  'stage-arrange': async (el) => {
    const b = boardOf(el);
    const [id] = selectedIds(b.key);
    if (id) await svc().arrangeStageElement(b.where, id, el.dataset.to);
  },
  'stage-rotate': async (el) => {
    const b = boardOf(el);
    const target = b.elements.find((x) => x.id === selectedIds(b.key)[0]);
    if (target) await svc().updateStageElement(b.where, target.id, { rot: target.rot + Number(el.dataset.by) });
  },
  'stage-save-type': async (el) => {
    const b = boardOf(el);
    const target = b.elements.find((x) => x.id === selectedIds(b.key)[0]);
    if (!target) return;
    const name = await textDialog('Name des Bausteins', target.label || target.kind, 'z. B. Nebelmaschine');
    if (!name) return;
    const types = await svc().getStageTypes();
    await svc().setStageTypes([...types, { name, category: target.category || 'Eigene', shape: target.shape, w: target.w, h: target.h, color: target.color, symbol: target.symbol }]);
    toast(`„${name}“ liegt jetzt bei den Bausteinen.`);
  },
  'stage-add-items': async () => {
    const event = await svc().getEvent($('#event-view').dataset.event);
    const ids = [...new Set([...event.items.map((e) => e.itemId), ...stageItemIds(event)])];
    const known = new Set((await svc().listItems()).map((i) => i.id));
    await svc().setEventItems(event.id, ids.filter((id) => known.has(id)), event.version);
    toast('Zur Geräteliste hinzugefügt.');
  },
  'stage-type-add': () => {
    $('#stage-type-rows').insertAdjacentHTML('beforeend', `
      <tr class="stage-type-row" data-id="">
        <td class="st-t-icon"></td>
        <td><input name="name" value="Neuer Baustein" maxlength="40" required aria-label="Name"></td>
        <td><input name="category" value="Eigene" maxlength="30" list="stage-type-cats" aria-label="Bereich"></td>
        <td><select name="shape" aria-label="Form">${SHAPES.map((s) => `<option value="${s}">${esc(SHAPE_LABEL[s])}</option>`).join('')}</select></td>
        <td><input name="w" type="number" min="0.05" step="0.05" value="0.5" aria-label="Breite in m" inputmode="decimal"></td>
        <td><input name="h" type="number" min="0.05" step="0.05" value="0.5" aria-label="Tiefe in m" inputmode="decimal"></td>
        <td><input name="color" type="color" value="#0ea5e9" aria-label="Farbe"></td>
        <td><input name="symbol" value="" maxlength="6" aria-label="Kürzel"></td>
        <td><button type="button" class="seg ghost" data-action="stage-type-remove" title="Entfernen" aria-label="Entfernen">${icon('x')}</button></td>
      </tr>`);
    $('#stage-type-rows tr:last-child input').select();
  },
  'stage-type-remove': (el) => el.closest('tr').remove(),
  'stage-type-reset': async () => {
    if (!(await confirmDialog('Alle Bausteine auf die Standard-Auswahl zurücksetzen? Eigene Bausteine gehen verloren (bestehende Pläne bleiben, wie sie sind).', 'Zurücksetzen', true))) return;
    await svc().setStageTypes(null);
    toast('Bausteine zurückgesetzt.');
  },
  'stage-types-save': async () => {
    const form = $('#stage-types-form');
    if (!form.reportValidity()) return;
    await svc().setStageTypes(readTypes());
    toast('Bausteine gespeichert.');
  },
});

registerChanges({
  'stage-snap': (el) => { state.snap = el.checked; },
  'stage-type-filter': (el) => {
    state.typeFilter = el.value;
    ctx.render();
  },
  'stage-field': async (el) => {
    const board = boardOf(el);
    const id = selectedIds(board.key)[0];
    if (!id) return;
    const field = el.dataset.field;
    let input;
    if (field === 'item') {
      const item = itemFromInput(el.value);
      if (el.value.trim() && !item) { toast('Diesen Eintrag gibt es nicht im Inventar. Bitte aus der Liste wählen.', 'error'); return; }
      input = { itemId: item?.id ?? null };
    } else if (field === 'channel') {
      const [deviceId, dir, n] = el.value.split('|');
      input = { channel: el.value ? { deviceId, dir, n: Number(n) } : null };
    } else if (['x', 'y', 'w', 'h', 'rot'].includes(field)) {
      if (el.value === '') return;
      input = { [field]: Number(el.value) };
    } else input = { [field]: el.value };
    try {
      await svc().updateStageElement(board.where, id, input);
    } catch (err) { ctx.handleError(err); }
  },
});
