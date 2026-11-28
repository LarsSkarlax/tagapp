// Einstieg der Web-App: Navigation, Speicher auswählen, Ereignisse verteilen.
//
// Bereiche (Reiter oben):
//   Inventar          -> views/inventory.js
//   Veranstaltungen   -> views/events.js  (mit eigenen Unter-Reitern)
//   Einstellungen     -> views/settings.js
// Ein neuer Bereich = neue Datei in views/ + Eintrag in PAGES + Link in index.html.

import { createBackend } from './backend.js';
import { $, $$, actions, changes, esc, toast } from './ui.js';
import { initInventory, viewInventory } from './views/inventory.js';
import { initEvents, viewEvents, viewEvent } from './views/events.js';
import { initSettings, viewSettings, linkedFile, syncFile } from './views/settings.js';

const PAGES = {
  inventar: () => viewInventory(),
  veranstaltungen: (id, section) => (id ? viewEvent(id, section) : viewEvents()),
  einstellungen: () => viewSettings(),
};

let backend;

function handleError(err) {
  console.error(err);
  toast(err.message ?? String(err), 'error');
  if (err.status === 409) render();
}

async function render() {
  const [, rawPage, id, section] = (location.hash || '#/inventar').split('/');
  const page = PAGES[rawPage] ? rawPage : 'inventar';
  for (const a of $$('header nav a')) a.classList.toggle('active', a.dataset.page === page);
  const main = $('main');
  try {
    main.innerHTML = await PAGES[page](id, section);
  } catch (err) {
    main.innerHTML = `<p class="empty">${esc(err.message)}</p><p><a href="#/${page}">Zurück</a></p>`;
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

async function run(fn, el, event) {
  try { await fn(el, event); } catch (err) { if (err.name !== 'AbortError') handleError(err); }
}

function wireEvents() {
  window.addEventListener('hashchange', render);

  document.addEventListener('click', (event) => {
    const el = event.target.closest('[data-action]');
    if (el && !el.disabled && actions[el.dataset.action]) run(actions[el.dataset.action], el, event);
  });
  document.addEventListener('keydown', (event) => {
    const el = event.target;
    if (event.key === 'Enter' && el.matches?.('li[data-action]')) run(actions[el.dataset.action], el, event);
  });
  document.addEventListener('input', (event) => {
    const el = event.target;
    if (el.dataset?.input && changes[el.dataset.input]) run(changes[el.dataset.input], el, event);
  });
  document.addEventListener('change', (event) => {
    const el = event.target;
    if (el.dataset?.change && changes[el.dataset.change]) run(changes[el.dataset.change], el, event);
  });

  for (const btn of $$('[data-close]')) btn.addEventListener('click', () => btn.closest('dialog').close());
}

// Änderungen (eigene, aus anderen Tabs oder von anderen Geräten) -> neu zeichnen.
// Ist gerade ein Dialog offen, wird damit gewartet, damit nichts verloren geht.
let pendingRender = false;
function onDataChanged(source) {
  if (source === 'self') syncFile();
  if ($('dialog[open]')) { pendingRender = true; return; }
  render();
}

async function start() {
  backend = await createBackend();
  const context = { backend, render, renderStatus, handleError };
  initInventory(context);
  initEvents(context);
  initSettings(context);
  if (backend.kind === 'local') {
    await linkedFile.restore();
    // Speicher dauerhaft machen, damit der Browser die Daten nicht aufräumt.
    navigator.storage?.persist?.();
  }
  for (const dlg of $$('dialog')) {
    dlg.addEventListener('close', () => { if (pendingRender) { pendingRender = false; render(); } });
  }
  backend.onChange(onDataChanged);
  wireEvents();
  await render();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

start();
