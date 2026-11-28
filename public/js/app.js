import { CONDITIONS, summarizeCheck } from '../shared/inventory.js';
import { createBackend, getStorageMode, setStorageMode } from './backend.js';
import { LinkedFile, canLinkFile, downloadJson, pickJsonFile } from './storage/file-sync.js';

// ---------- Hilfsfunktionen ----------

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const CONDITION_LABEL = { ok: 'In Ordnung', defekt: 'Defekt', reparatur: 'In Reparatur', ausgemustert: 'Ausgemustert' };
const STATUS_LABEL = { offen: 'Offen', vorhanden: 'Vorhanden', fehlt: 'Fehlt', beschaedigt: 'Beschädigt' };

const fmtDate = (iso) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('de-DE') : '');
const today = () => new Date().toISOString().slice(0, 10);

function toast(message, kind = 'info') {
  const el = Object.assign(document.createElement('div'), { className: `toast toast-${kind}`, textContent: message });
  // Höchstens zwei Meldungen gleichzeitig, sonst wird der Bildschirm zugestellt.
  const box = $('#toasts');
  while (box.children.length >= 2) box.firstChild.remove();
  box.append(el);
  setTimeout(() => el.remove(), kind === 'error' ? 6000 : 3000);
}

function handleError(err) {
  console.error(err);
  toast(err.message ?? String(err), 'error');
  if (err.status === 409) render();
}

function confirmDialog(message, okLabel = 'OK', danger = false) {
  return new Promise((resolve) => {
    const dlg = $('#confirm');
    $('#confirm-text', dlg).textContent = message;
    const ok = $('#confirm-ok', dlg);
    ok.textContent = okLabel;
    ok.className = danger ? 'btn danger' : 'btn primary';
    dlg.onclose = () => resolve(dlg.returnValue === 'ok');
    dlg.showModal();
  });
}

// ---------- Zustand ----------

let backend;
const linkedFile = new LinkedFile();
const ui = { search: '', category: '', onlyOpen: false };

// ---------- Ansichten ----------

async function render() {
  const [, page, id] = (location.hash || '#/inventar').split('/');
  for (const a of document.querySelectorAll('nav a')) a.classList.toggle('active', a.dataset.page === page);
  const main = $('main');
  try {
    if (page === 'kontrollen' && id) main.innerHTML = await viewCheck(id);
    else if (page === 'kontrollen') main.innerHTML = await viewChecks();
    else if (page === 'einstellungen') main.innerHTML = await viewSettings();
    else main.innerHTML = await viewInventory();
  } catch (err) {
    main.innerHTML = `<p class="empty">${esc(err.message)}</p><p><a href="#/kontrollen">Zurück</a></p>`;
  }
  renderStatus();
}

function renderStatus() {
  const el = $('#storage-status');
  if (backend.kind === 'server') {
    el.textContent = 'Gemeinsamer Server';
    el.className = 'badge badge-server';
  } else if (linkedFile.status === 'linked') {
    el.textContent = `Datei: ${linkedFile.name}`;
    el.className = 'badge badge-file';
  } else if (linkedFile.status === 'needs-permission') {
    el.textContent = 'Datei getrennt – tippen';
    el.className = 'badge badge-warn';
  } else {
    el.textContent = 'Nur dieses Gerät';
    el.className = 'badge';
  }
}

// --- Inventar ---

async function viewInventory() {
  const items = await backend.service.listItems();
  const categories = [...new Set(items.map((i) => i.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
  const q = ui.search.toLowerCase();
  const shown = items.filter((i) =>
    (!ui.category || i.category === ui.category) &&
    (!q || [i.name, i.category, i.location, i.inventoryNumber, i.notes].some((f) => f?.toLowerCase().includes(q))));

  const totalPieces = items.reduce((s, i) => s + i.quantity, 0);
  const rows = shown.map((i) => `
    <li class="card item" data-edit="${esc(i.id)}" tabindex="0">
      <div class="item-main">
        <strong>${esc(i.name)}</strong>
        <span class="muted">${esc([i.category, i.location].filter(Boolean).join(' · '))}</span>
      </div>
      <div class="item-side">
        ${i.inventoryNumber ? `<span class="muted mono">${esc(i.inventoryNumber)}</span>` : ''}
        ${i.condition !== 'ok' ? `<span class="pill pill-${esc(i.condition)}">${esc(CONDITION_LABEL[i.condition])}</span>` : ''}
        <span class="qty">${i.quantity}×</span>
      </div>
    </li>`).join('');

  return `
    <div class="toolbar">
      <h1>Inventar</h1>
      <button class="btn primary" data-action="new-item">+ Gerät</button>
    </div>
    <div class="filters">
      <input type="search" id="search" placeholder="Suchen (Name, Ort, Nummer …)" value="${esc(ui.search)}">
      <select id="category-filter">
        <option value="">Alle Kategorien</option>
        ${categories.map((c) => `<option ${c === ui.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}
      </select>
    </div>
    <p class="muted small">${items.length} Einträge, ${totalPieces} Teile insgesamt${shown.length !== items.length ? ` · ${shown.length} angezeigt` : ''}</p>
    ${items.length === 0
      ? '<p class="empty">Noch keine Geräte erfasst. Leg mit „+ Gerät“ das erste an.</p>'
      : `<ul class="list">${rows || '<p class="empty">Nichts gefunden.</p>'}</ul>`}
    <datalist id="categories">${categories.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>`;
}

async function openItemDialog(id) {
  const item = id ? await backend.service.getItem(id) : { quantity: 1, condition: 'ok' };
  const dlg = $('#item-dialog');
  const form = $('form', dlg);
  form.reset();
  $('h2', dlg).textContent = id ? 'Gerät bearbeiten' : 'Neues Gerät';
  $('#item-delete', dlg).hidden = !id;
  $('[name=condition]', form).innerHTML = CONDITIONS.map((c) => `<option value="${c}">${CONDITION_LABEL[c]}</option>`).join('');
  for (const field of ['name', 'category', 'quantity', 'location', 'inventoryNumber', 'condition', 'notes']) {
    form.elements[field].value = item[field] ?? '';
  }
  dlg.dataset.id = id ?? '';
  dlg.dataset.version = item.version ?? '';
  dlg.showModal();
  form.elements.name.focus();
}

async function saveItem(event) {
  event.preventDefault();
  const dlg = $('#item-dialog');
  const input = Object.fromEntries(new FormData(event.target));
  input.quantity = Number(input.quantity);
  try {
    if (dlg.dataset.id) await backend.service.updateItem(dlg.dataset.id, input, Number(dlg.dataset.version));
    else await backend.service.createItem(input);
    dlg.close();
    toast('Gespeichert.');
  } catch (err) {
    if (err.status === 409) dlg.close();
    handleError(err);
  }
}

async function deleteItem() {
  const dlg = $('#item-dialog');
  if (!(await confirmDialog('Dieses Gerät wirklich löschen? Alte Kontrollen behalten ihren Eintrag.', 'Löschen', true))) return;
  try {
    await backend.service.deleteItem(dlg.dataset.id, Number(dlg.dataset.version));
    dlg.close();
    toast('Gelöscht.');
  } catch (err) { dlg.close(); handleError(err); }
}

// --- Kontrollen ---

async function viewChecks() {
  const checks = await backend.service.listChecks();
  const rows = checks.map((c) => {
    const s = summarizeCheck(c);
    const done = s.total - s.offen;
    return `
      <li><a class="card check" href="#/kontrollen/${esc(c.id)}">
        <div class="item-main">
          <strong>${esc(c.title)}</strong>
          <span class="muted">${esc(fmtDate(c.eventDate || c.createdAt))} · ${c.status === 'abgeschlossen' ? 'Abgeschlossen' : `${done} von ${s.total} geprüft`}</span>
        </div>
        <div class="item-side">
          ${s.fehlt ? `<span class="pill pill-fehlt">${s.fehlt} fehlt</span>` : ''}
          ${s.beschaedigt ? `<span class="pill pill-beschaedigt">${s.beschaedigt} beschädigt</span>` : ''}
          ${c.status === 'abgeschlossen' && !s.fehlt && !s.beschaedigt ? '<span class="pill pill-ok">Alles da</span>' : ''}
        </div>
      </a></li>`;
  }).join('');
  return `
    <div class="toolbar">
      <h1>Kontrollen</h1>
      <button class="btn primary" data-action="new-check">+ Kontrolle</button>
    </div>
    <p class="muted small">Nach einer Veranstaltung: Kontrolle anlegen und jedes Gerät abhaken, wenn es wieder da ist.</p>
    ${checks.length ? `<ul class="list">${rows}</ul>` : '<p class="empty">Noch keine Kontrollen.</p>'}`;
}

async function openCheckDialog() {
  const items = (await backend.service.listItems()).filter((i) => i.condition !== 'ausgemustert');
  if (!items.length) return toast('Erst Geräte im Inventar anlegen.', 'error');
  const dlg = $('#check-dialog');
  const form = $('form', dlg);
  form.reset();
  form.elements.eventDate.value = today();
  const groups = Map.groupBy ? Map.groupBy(items, (i) => i.category || 'Ohne Kategorie')
    : items.reduce((m, i) => m.set(i.category || 'Ohne Kategorie', [...(m.get(i.category || 'Ohne Kategorie') ?? []), i]), new Map());
  $('#check-items', dlg).innerHTML = [...groups].map(([cat, list]) => `
    <fieldset>
      <legend><label><input type="checkbox" data-group checked> ${esc(cat)}</label></legend>
      ${list.map((i) => `<label class="check-option"><input type="checkbox" name="itemIds" value="${esc(i.id)}" checked> ${esc(i.name)} <span class="muted">${i.quantity}×</span></label>`).join('')}
    </fieldset>`).join('');
  dlg.showModal();
  form.elements.title.focus();
}

async function saveCheck(event) {
  event.preventDefault();
  const fd = new FormData(event.target);
  const itemIds = fd.getAll('itemIds');
  if (!itemIds.length) return toast('Bitte mindestens ein Gerät auswählen.', 'error');
  try {
    const check = await backend.service.createCheck({ title: fd.get('title'), eventDate: fd.get('eventDate'), itemIds });
    $('#check-dialog').close();
    location.hash = `#/kontrollen/${check.id}`;
  } catch (err) { handleError(err); }
}

async function viewCheck(id) {
  const check = await backend.service.getCheck(id);
  const s = summarizeCheck(check);
  const closed = check.status === 'abgeschlossen';
  const pct = Math.round(((s.total - s.offen) / s.total) * 100);
  const entries = check.entries.filter((e) => !ui.onlyOpen || e.status === 'offen');

  const groups = new Map();
  for (const e of entries) {
    const k = e.category || 'Ohne Kategorie';
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }

  const entryHtml = (e) => `
    <li class="card entry status-${e.status}" data-item="${esc(e.itemId)}">
      <div class="item-main">
        <strong>${esc(e.name)}</strong>
        <span class="muted">${e.expected}× erwartet${e.inventoryNumber ? ` · <span class="mono">${esc(e.inventoryNumber)}</span>` : ''}</span>
        ${e.note ? `<span class="note">${esc(e.note)}</span>` : ''}
      </div>
      ${closed ? `<span class="pill pill-${e.status}">${STATUS_LABEL[e.status]}${e.returned !== null && e.returned !== e.expected ? ` (${e.returned}/${e.expected})` : ''}</span>` : `
      <div class="entry-actions">
        ${e.expected > 1 ? `<label class="returned">zurück <input type="number" min="0" inputmode="numeric" value="${e.returned ?? ''}" placeholder="${e.expected}" data-returned></label>` : ''}
        <button class="seg ${e.status === 'vorhanden' ? 'on' : ''}" data-status="vorhanden" title="Vorhanden">✓</button>
        <button class="seg ${e.status === 'fehlt' ? 'on' : ''}" data-status="fehlt" title="Fehlt">✗</button>
        <button class="seg ${e.status === 'beschaedigt' ? 'on' : ''}" data-status="beschaedigt" title="Beschädigt">!</button>
        <button class="seg ghost" data-note title="Notiz">✎</button>
      </div>`}
    </li>`;

  return `
    <p><a href="#/kontrollen">← Alle Kontrollen</a></p>
    <div class="toolbar">
      <div>
        <h1>${esc(check.title)}</h1>
        <p class="muted small">${esc(fmtDate(check.eventDate || check.createdAt))}${closed ? ` · abgeschlossen am ${esc(fmtDate(check.completedAt))}` : ''}</p>
      </div>
      ${closed ? `<button class="btn" data-action="delete-check" data-id="${esc(check.id)}">Löschen</button>`
        : `<button class="btn primary" data-action="complete-check" data-id="${esc(check.id)}">Abschließen</button>`}
    </div>
    <div class="progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><div style="width:${pct}%"></div></div>
    <p class="summary">
      <span class="pill pill-vorhanden">${s.vorhanden} vorhanden</span>
      <span class="pill pill-fehlt">${s.fehlt} fehlt</span>
      <span class="pill pill-beschaedigt">${s.beschaedigt} beschädigt</span>
      <span class="pill">${s.offen} offen</span>
    </p>
    ${closed ? '' : `<label class="toggle"><input type="checkbox" id="only-open" ${ui.onlyOpen ? 'checked' : ''}> Nur offene zeigen</label>`}
    <div id="check-view" data-check="${esc(check.id)}">
      ${[...groups].map(([cat, list]) => `<h3>${esc(cat)}</h3><ul class="list">${list.map(entryHtml).join('')}</ul>`).join('')
        || '<p class="empty">Alles abgehakt. 🎉</p>'}
    </div>`;
}

async function updateEntry(target, patch) {
  const checkId = $('#check-view').dataset.check;
  const itemId = target.closest('[data-item]').dataset.item;
  try { await backend.service.updateCheckEntry(checkId, itemId, patch); } catch (err) { handleError(err); }
}

async function completeCheck(id) {
  const check = await backend.service.getCheck(id);
  const s = summarizeCheck(check);
  const dlg = $('#complete-dialog');
  const form = $('form', dlg);
  form.reset();
  $('#complete-open', dlg).hidden = s.offen === 0;
  $('#complete-open-count', dlg).textContent = s.offen;
  form.elements.markOpenAsMissing.checked = true;
  $('#complete-damaged', dlg).hidden = s.beschaedigt === 0;
  form.elements.markDamagedAsDefect.checked = s.beschaedigt > 0;
  dlg.dataset.id = id;
  dlg.showModal();
}

async function submitComplete(event) {
  event.preventDefault();
  const dlg = $('#complete-dialog');
  const form = event.target;
  try {
    await backend.service.completeCheck(dlg.dataset.id, {
      markOpenAsMissing: form.elements.markOpenAsMissing.checked,
      markDamagedAsDefect: form.elements.markDamagedAsDefect.checked,
    });
    dlg.close();
    toast('Kontrolle abgeschlossen.');
  } catch (err) { handleError(err); }
}

// --- Einstellungen / Speicherort ---

async function viewSettings() {
  const mode = getStorageMode();
  const fileBlock = backend.kind !== 'local' ? '' : canLinkFile() ? `
    <section class="card pad">
      <h2>Mit Datei arbeiten</h2>
      <p class="muted small">Chrome und Edge können direkt in eine Datei speichern (z. B. in einem OneDrive- oder Schul-Ordner). Jede Änderung wird sofort hineingeschrieben.</p>
      ${linkedFile.status === 'linked' ? `<p>Verbunden mit <strong>${esc(linkedFile.name)}</strong>${linkedFile.lastSaved ? `, zuletzt gespeichert ${linkedFile.lastSaved.toLocaleTimeString('de-DE')}` : ''}.</p>
        <button class="btn" data-action="unlink-file">Trennen</button>`
      : linkedFile.status === 'needs-permission' ? `<p>Die Datei <strong>${esc(linkedFile.name)}</strong> braucht erneut deine Erlaubnis.</p>
        <button class="btn primary" data-action="regain-file">Wieder verbinden</button> <button class="btn" data-action="unlink-file">Trennen</button>`
      : `<button class="btn primary" data-action="open-file">Datei öffnen …</button> <button class="btn" data-action="new-file">Neue Datei anlegen …</button>`}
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
      <label class="radio"><input type="radio" name="mode" value="auto" ${mode === 'auto' ? 'checked' : ''}> Automatisch (Server, wenn vorhanden)</label>
      <label class="radio"><input type="radio" name="mode" value="local" ${mode === 'local' ? 'checked' : ''}> Immer nur auf diesem Gerät</label>
    </section>
    ${fileBlock}
    <section class="card pad">
      <h2>Sicherung</h2>
      <p class="muted small">Speichert alles (Inventar und Kontrollen) als JSON-Datei bzw. stellt eine Sicherung wieder her. Beim Einlesen wird der aktuelle Stand ersetzt.</p>
      <button class="btn" data-action="export">Sicherung speichern</button>
      <button class="btn" data-action="import">Sicherung einlesen …</button>
    </section>
    <section class="card pad">
      <h2>Als App installieren</h2>
      <p class="muted small"><strong>iPad/iPhone:</strong> In Safari auf „Teilen“ → „Zum Home-Bildschirm“. <strong>Android:</strong> In Chrome im Menü „App installieren“. <strong>Windows/Mac:</strong> In Chrome/Edge rechts in der Adressleiste auf das Installieren-Symbol.</p>
    </section>`;
}

async function syncFile() {
  if (backend.kind !== 'local' || linkedFile.status !== 'linked') return;
  const ok = await linkedFile.write(await backend.service.exportData());
  if (!ok) toast('Konnte nicht in die Datei speichern. Unter Einstellungen wieder verbinden.', 'error');
  renderStatus();
}

const actions = {
  'new-item': () => openItemDialog(),
  'new-check': () => openCheckDialog(),
  'complete-check': (el) => completeCheck(el.dataset.id),
  'delete-check': async (el) => {
    if (!(await confirmDialog('Diese Kontrolle löschen?', 'Löschen', true))) return;
    await backend.service.deleteCheck(el.dataset.id);
    location.hash = '#/kontrollen';
  },
  export: async () => downloadJson(await backend.service.exportData(), `inventar-${today()}.json`),
  import: async () => {
    const data = await pickJsonFile();
    if (!data) return;
    if (!(await confirmDialog(`Sicherung mit ${data.items?.length ?? 0} Geräten und ${data.checks?.length ?? 0} Kontrollen einlesen? Der aktuelle Stand wird ersetzt.`, 'Einlesen', true))) return;
    await backend.service.importData(data);
    toast('Sicherung eingelesen.');
  },
  'open-file': async () => {
    const data = await linkedFile.openExisting();
    await backend.service.importData(data);
    toast(`Datei ${linkedFile.name} geöffnet.`);
  },
  'new-file': async () => {
    await linkedFile.createNew(await backend.service.exportData());
    toast(`Gespeichert in ${linkedFile.name}.`);
    render();
  },
  'regain-file': async () => {
    if (await linkedFile.regainPermission()) { await syncFile(); toast('Datei wieder verbunden.'); }
    render();
  },
  'unlink-file': async () => { await linkedFile.unlink(); render(); },
};

// ---------- Ereignisse ----------

function wireEvents() {
  window.addEventListener('hashchange', render);

  document.addEventListener('click', async (event) => {
    const el = event.target.closest('[data-action],[data-edit],[data-status],[data-note],#storage-status');
    if (!el) return;
    try {
      if (el.id === 'storage-status') {
        if (linkedFile.status === 'needs-permission') await actions['regain-file']();
        else location.hash = '#/einstellungen';
      } else if (el.dataset.action) await actions[el.dataset.action](el);
      else if (el.dataset.edit) await openItemDialog(el.dataset.edit);
      else if (el.dataset.status) {
        const current = el.classList.contains('on');
        await updateEntry(el, { status: current ? 'offen' : el.dataset.status });
      } else if (el.dataset.note !== undefined) {
        const entry = el.closest('[data-item]');
        const existing = $('.note', entry)?.textContent ?? '';
        const note = prompt('Notiz zu diesem Gerät (z. B. „Kabel fehlt“):', existing);
        if (note !== null) await updateEntry(el, { note });
      }
    } catch (err) {
      if (err.name !== 'AbortError') handleError(err);
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target.dataset?.edit) openItemDialog(event.target.dataset.edit);
  });

  document.addEventListener('input', (event) => {
    if (event.target.id === 'search') {
      ui.search = event.target.value;
      const pos = event.target.selectionStart;
      render().then(() => { const s = $('#search'); s.focus(); s.setSelectionRange(pos, pos); });
    }
  });

  document.addEventListener('change', async (event) => {
    const t = event.target;
    if (t.id === 'category-filter') { ui.category = t.value; render(); }
    if (t.id === 'only-open') { ui.onlyOpen = t.checked; render(); }
    if (t.name === 'mode') { setStorageMode(t.value); location.reload(); }
    if (t.dataset.returned !== undefined) await updateEntry(t, { returned: t.value === '' ? null : Number(t.value) });
    if (t.dataset.group !== undefined) {
      for (const cb of t.closest('fieldset').querySelectorAll('[name=itemIds]')) cb.checked = t.checked;
    }
  });

  $('#item-form').addEventListener('submit', saveItem);
  $('#item-delete').addEventListener('click', deleteItem);
  $('#check-form').addEventListener('submit', saveCheck);
  $('#complete-form').addEventListener('submit', submitComplete);
  for (const btn of document.querySelectorAll('[data-close]')) btn.addEventListener('click', () => btn.closest('dialog').close());
}

// Änderungen (eigene, aus anderen Tabs oder von anderen Geräten) -> neu zeichnen.
// Ist gerade ein Dialog offen, wird damit gewartet, damit nichts verloren geht.
let pendingRender = false;
function onDataChanged(source) {
  if (source === 'self') syncFile();
  if (document.querySelector('dialog[open]')) { pendingRender = true; return; }
  render();
}
for (const dlg of document.querySelectorAll('dialog')) {
  dlg.addEventListener('close', () => { if (pendingRender) { pendingRender = false; render(); } });
}

async function start() {
  backend = await createBackend();
  if (backend.kind === 'local') {
    await linkedFile.restore();
    // Speicher dauerhaft machen, damit der Browser die Daten nicht aufräumt.
    navigator.storage?.persist?.();
  }
  backend.onChange(onDataChanged);
  wireEvents();
  await render();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

start();
