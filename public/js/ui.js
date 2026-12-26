// Kleine Hilfsfunktionen für die Oberfläche, die alle Ansichten nutzen.

import { amountText, stockStatus } from '../shared/inventory.js';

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

export function toast(message, kind = 'info', { action } = {}) {
  const el = Object.assign(document.createElement('div'), { className: `toast toast-${kind}`, textContent: message });
  // Optional ein Knopf in der Meldung, z. B. „Rückgängig“ nach dem Löschen.
  if (action) {
    el.classList.add('toast-with-action');
    const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'toast-action', textContent: action.label });
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try { await action.run(); el.remove(); } catch (err) { btn.disabled = false; toast(err.message ?? String(err), 'error'); }
    });
    el.append(btn);
  }
  // Höchstens zwei Meldungen gleichzeitig, sonst wird der Bildschirm zugestellt.
  const box = $('#toasts');
  while (box.children.length >= 2) box.firstChild.remove();
  box.append(el);
  setTimeout(() => el.remove(), kind === 'error' ? 6000 : action ? 8000 : 3000);
}

/**
 * Nach dem Löschen: „„X“ liegt im Papierkorb · Rückgängig“. `id` ist die id
 * des Papierkorb-Eintrags oder des gelöschten Datensatzes.
 */
export function trashToast(service, name, id, { onRestore } = {}) {
  toast(name ? `„${name}“ liegt jetzt im Papierkorb.` : 'In den Papierkorb gelegt.', 'info', {
    action: {
      label: 'Rückgängig',
      run: async () => {
        const res = await service.restoreTrash(id);
        toast('Wiederhergestellt.');
        onRestore?.(res);
      },
    },
  });
}

export function confirmDialog(message, okLabel = 'OK', danger = false, cancelLabel = 'Abbrechen') {
  return new Promise((resolve) => {
    const dlg = $('#confirm');
    $('#confirm-text', dlg).textContent = message;
    const ok = $('#confirm-ok', dlg);
    ok.textContent = okLabel;
    $('#confirm-cancel', dlg).textContent = cancelLabel;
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

// ---- Bausteine, die mehrere Bereiche brauchen ----

export const fmtDateTime = (iso) => (iso
  ? new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  : '');

/** „zuletzt geändert von Lars am 28.11.2026, 11:42“ */
export const changedBy = (record) => (record?.updatedBy
  ? `Zuletzt geändert von ${esc(record.updatedBy.name)} am ${esc(fmtDateTime(record.updatedAt))}`
  : record?.updatedAt ? `Zuletzt geändert am ${esc(fmtDateTime(record.updatedAt))}` : '');

/** <option>-Liste aller Lagerorte, eingerückt nach Ebene. */
export function locationOptions(loc, selectedId, { exclude = new Set(), emptyLabel = 'kein Lagerort' } = {}) {
  return `<option value="">${esc(emptyLabel)}</option>` + loc.tree()
    .filter(({ location }) => !exclude.has(location.id))
    .map(({ location, depth }) => `<option value="${esc(location.id)}" ${location.id === selectedId ? 'selected' : ''}>${' '.repeat(depth)}${esc(location.name)}</option>`)
    .join('');
}

/** Lagerort als klickbarer Pfad: Kabelwagen 1 › Box 3 */
export function locationLinks(loc, id) {
  if (!id) return '<span class="muted">kein Lagerort</span>';
  const chain = loc.chain(id);
  if (!chain.length) return '<span class="muted">unbekannter Lagerort</span>';
  return chain.map((l) => `<a href="#/lager/${esc(l.id)}">${esc(l.name)}</a>`).join(' <span class="muted">›</span> ');
}

/** Wo gehört ein Eintrag hin – als Links, bei Set-Teilen mit dem Set: Technikraum › Funk-Case 1 */
export function placeLinks(place, item) {
  const set = place.setOf(item);
  const locationId = place.locationIdOf(item);
  const base = locationId ? locationLinks(place.loc, locationId) : '';
  if (!set) return base || '<span class="muted">kein Lagerort</span>';
  const setLink = `<a href="#/inventar/${esc(set.id)}">${esc(set.name)}</a>`;
  return base ? `${base} <span class="muted">›</span> ${setLink}` : setLink;
}

/** <option>-Liste für „Wo gehört es hin?“: Lagerorte (loc:…) und Sets (set:…). */
export function placeOptions(loc, sets, { locationId = null, setId = null } = {}) {
  const locs = loc.tree().map(({ location, depth }) =>
    `<option value="loc:${esc(location.id)}" ${!setId && location.id === locationId ? 'selected' : ''}>${'\u00a0\u00a0'.repeat(depth)}${esc(location.name)}</option>`).join('');
  const setOpts = sets.map((s) => `<option value="set:${esc(s.id)}" ${s.id === setId ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
  return `<option value="">– kein Lagerort –</option>
    ${locs ? `<optgroup label="Lagerorte">${locs}</optgroup>` : ''}
    ${setOpts ? `<optgroup label="In einem Set / Case">${setOpts}</optgroup>` : ''}`;
}

/** „4×“ bzw. „3 Rollen“ */
export const amount = (item, quantity = item.quantity) => esc(amountText(quantity, item));

/** Warnung bei Verbrauchsmaterial, sonst nichts. */
export function stockPill(item) {
  const st = stockStatus(item);
  if (st === 'leer') return '<span class="pill pill-fehlt">Leer</span>';
  if (st === 'niedrig') return '<span class="pill pill-beschaedigt">Nachkaufen</span>';
  return '';
}

/** Labels (z. B. Team-Bereiche) als kleine Pillen. */
export const labelPills = (list = []) => list.map((t) => `<span class="pill pill-label">${esc(t)}</span>`).join(' ');

const TYPE_LINK = { item: 'inventar', location: 'lager', event: 'veranstaltungen', article: 'wissen' };

/** Verlaufseinträge als Liste. `withEntity`: auch zeigen, worum es geht. */
export function historyHtml(entries, { withEntity = true } = {}) {
  if (!entries.length) return '<p class="muted small">Noch keine Einträge.</p>';
  return `<ul class="history">${entries.map((h) => `
    <li>
      <span>${withEntity && h.entityName ? `${TYPE_LINK[h.type] && h.action !== 'delete'
        ? `<a href="#/${TYPE_LINK[h.type]}/${esc(h.entityId)}">${esc(h.entityName)}</a>`
        : `<em>${esc(h.entityName)}</em>`}: ` : ''}${esc(h.text)}</span>
      <span class="history-meta">${esc(h.user?.name ?? 'unbekannt')}, ${esc(fmtDateTime(h.at))}</span>
    </li>`).join('')}</ul>`;
}

/** Hinweis für Leute, die nicht angemeldet sind. */
// Wer ist angemeldet? (setzt app.js) – Gäste sind angemeldet, dürfen aber nur lesen.
let hintUser = () => null;
export const setHintUser = (fn) => { hintUser = fn; };

export const loginHint = (what = 'Zum Bearbeiten') => (hintUser()?.role === 'gast'
  ? '<p class="login-hint">Mit deinem Gast-Konto kannst du alles ansehen, aber nichts ändern.</p>'
  : `<p class="login-hint">${esc(what)} bitte <button class="link" data-action="login">anmelden</button>.</p>`);

/** Symbol aus dem Satz in index.html, z. B. icon('calendar'). */
export const icon = (name, cls = '') => `<svg class="ico ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;

/** Unterseiten der Hauptbereiche (ein Ort für alle: Menü links und Reiter am Handy). */
export const AREA_TABS = {
  inventar: [
    { id: 'liste', label: 'Geräte und Material', short: 'Geräte', href: '#/inventar', icon: 'box' },
    { id: 'lager', label: 'Lagerorte', href: '#/lager', icon: 'shelf' },
    { id: 'nachkaufen', label: 'Nachkaufen', href: '#/nachkaufen', icon: 'alert' },
  ],
  veranstaltungen: [
    { id: 'termine', label: 'Termine', href: '#/veranstaltungen', icon: 'calendar' },
    { id: 'orte', label: 'Orte', href: '#/orte', icon: 'pin' },
    { id: 'vorlagen', label: 'Vorlagen', href: '#/vorlagen', icon: 'sliders' },
  ],
};

/**
 * Kopf jeder Seite: Titel, kleine Zeile darunter, Knöpfe rechts.
 *   title    – Text (wird escaped)     sub – HTML für die Zeile darunter
 *   actions  – HTML für die Knöpfe     back – { href, label }: Pfeil zurück
 *   lead     – HTML vor dem Titel      phoneTitle/phoneSub – anders am Handy
 *   visit    – Name für „Zuletzt geöffnet“ in der Schnellsuche (sonst der Titel)
 * Am Handy steht rechts zusätzlich die Lupe (am Computer: Strg+K).
 */
export function pageHead({ title, sub = '', actions: actionsHtml = '', back = null, lead = '', phoneTitle = '', phoneSub = '', visit = '', actionsClass = '' }) {
  const both = (big, small) => (small && small !== big ? `<span class="d-only">${big}</span><span class="m-only">${small}</span>` : big);
  return `
    <div class="page-top">
      ${back ? `<a class="page-back ${back.always ? '' : 'm-only'}" href="${esc(back.href)}" title="${esc(back.label)}" aria-label="Zurück: ${esc(back.label)}">${icon('arrow-left')}</a>` : ''}
      ${lead}
      <div class="page-title">
        <h1 data-title="${esc(visit || title)}">${both(esc(title), esc(phoneTitle))}</h1>
        ${sub || phoneSub ? `<p>${both(sub, phoneSub)}</p>` : ''}
      </div>
      <a class="live-link m-only" href="#/start" hidden><span class="live-dot"></span><span class="live-link-text">Live</span></a>
      <button class="icon-btn page-search m-only" type="button" data-action="open-palette" aria-label="Suchen">${icon('search')}</button>
      ${actionsHtml ? `<div class="page-actions ${actionsClass}">${actionsHtml}</div>` : ''}
    </div>`;
}

/**
 * Kopf eines Bereichs mit Unterseiten. Am Computer stehen die Unterseiten im
 * Menü links, am Handy hier als Reiter.
 *   tabs: [{ id, label, href, icon }]   actions: HTML für die Knöpfe rechts
 */
export function areaHead(title, tabs, activeId, actionsHtml = '', { sub = '', name = '' } = {}) {
  const active = tabs.find((t) => t.id === activeId);
  return `
    ${pageHead({ title: name || active?.label || title, sub, actions: actionsHtml })}
    <nav class="subnav area-tabs" aria-label="${esc(title)}">
      ${tabs.map((t) => `<a href="${t.href}" class="${t.id === activeId ? 'active' : ''}" ${t.id === activeId ? 'aria-current="page"' : ''}><span>${esc(t.short ?? t.label)}</span>${t.badge ?? ''}</a>`).join('')}
    </nav>`;
}

/** Aufklapp-Menü an einem Knopf. items: HTML aus .menu-item. Schließt beim Klick daneben (app.js). */
export const menuButton = (summary, items, { cls = '', label = '', button = 'btn' } = {}) => `
  <details class="menu ${cls}">
    <summary class="${button}" ${label ? `title="${esc(label)}" aria-label="${esc(label)}"` : ''}>${summary}</summary>
    <div class="menu-list">${items}</div>
  </details>`;

/** Kasten mit Überschrift und optionalem Link rechts. */
export const box = (title, body, { more = '', cls = '' } = {}) => `
  <section class="panel ${cls}">
    <div class="panel-head"><h2>${title}</h2>${more}</div>
    ${body}
  </section>`;

/** Einstellungen: Überschrift und Zeilen mit Text links und Bedienung rechts. */
export const setList = (title, rows, note = '') => `
  <section class="set-list"><h2>${title}</h2>${rows}${note ? `<p class="set-note">${note}</p>` : ''}</section>`;
/** Eine Zeile: Titel und Erklärung (HTML), rechts die Bedienung. keep = bleibt am Handy nebeneinander (Schalter). */
export const setRow = (title, text, control = '', { keep = false } = {}) => `
  <div class="set-row ${keep ? 'keep' : ''}">
    <div class="set-text"><strong>${title}</strong>${text ? `<span>${text}</span>` : ''}</div>
    ${control ? `<div class="set-ctl">${control}</div>` : ''}
  </div>`;
/** Auswahl nebeneinander: options = [[Wert, Text], …] */
export const segChoice = (name, change, value, options, label) => `
  <div class="switch" role="radiogroup" aria-label="${esc(label)}">${options.map(([v, text]) => `<label><input type="radio" name="${name}" value="${v}" data-change="${change}" ${value === v ? 'checked' : ''}> ${text}</label>`).join('')}</div>`;

/** Initialen für Platzhalter: „Lars Skarlax“ → „LS“, „Gaffa“ → „G“. */
export function initials(name = '') {
  const words = String(name).replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0][0]).toUpperCase();
}

/** Gleichbleibender Farbton (0–359) für einen Text, z. B. je Kategorie. */
export function hue(text = '') {
  let h = 0;
  for (const c of String(text).toLowerCase()) h = (h * 31 + c.codePointAt(0)) % 360;
  return h;
}

/** „1 Gerät“, „3 Geräte“ */
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const countText = (c) => `${plural(c.entries, 'Gerät', 'Geräte')}, ${plural(c.pieces, 'Teil', 'Teile')}`;

/**
 * Zeichnet `root` mit `fn` neu und setzt danach den Fokus wieder in das Feld
 * mit demselben data-focus-key. Hat die Person dort gerade etwas getippt,
 * das noch nicht gespeichert ist, bleibt ihr Text stehen.
 */
export function keepFocus(root, fn) {
  const el = document.activeElement;
  const key = root.contains(el) ? el.dataset?.focusKey : null;
  const typed = key && el.value !== undefined && el.type !== 'checkbox' && el.value !== el.defaultValue ? el.value : null;
  let sel = null;
  try { sel = key ? [el.selectionStart, el.selectionEnd] : null; } catch { /* z. B. Checkbox */ }
  fn();
  if (!key) return;
  const next = [...root.querySelectorAll('[data-focus-key]')].find((x) => x.dataset.focusKey === key);
  if (!next) return;
  if (typed !== null) next.value = typed;
  next.focus({ preventScroll: true });
  try { if (sel && sel[0] !== null) next.setSelectionRange(sel[0], sel[1]); } catch { /* egal */ }
}

/**
 * Solange `held` gesetzt ist (z. B. während man im Bühnenplan etwas zieht),
 * wird nicht neu gezeichnet – sonst wäre das gezogene Element plötzlich weg.
 * Änderungen in der Zwischenzeit merkt sich `pending`.
 */
export const renderGate = { held: false, pending: false };
