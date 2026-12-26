// Service Worker: speichert die App-Dateien zwischen, damit die App auch
// ohne Internet startet (z. B. in der Aula ohne WLAN), und zeigt
// Push-Benachrichtigungen an (z. B. „Neue Veranstaltung – Licht gesucht“).
// Bei jeder Änderung an den Dateien VERSION hochzählen.
const VERSION = 'v31';
const CACHE = `technik-inventar-${VERSION}`;
const FILES = [
  './', 'index.html', 'style.css', 'manifest.webmanifest',
  'js/app.js', 'js/backend.js', 'js/push.js', 'js/ui.js', 'js/theme.js', 'js/images.js', 'js/attachments.js', 'js/markdown.js',
  'js/views/home.js', 'js/views/search.js', 'js/views/inventory.js', 'js/views/storage.js', 'js/views/events.js',
  'js/views/knowledge.js', 'js/views/settings.js', 'js/views/script.js', 'js/views/live.js',
  'js/storage/local-store.js', 'js/storage/remote-service.js', 'js/storage/file-sync.js',
  'shared/inventory.js', 'shared/script.js', 'shared/shifts.js', 'shared/guide.js', 'shared/auth.js', 'shared/xlsx.js', 'shared/excel-export.js',
  'js/views/patch.js', 'shared/patch.js', 'js/views/stage.js', 'shared/stage.js', 'js/views/palette.js',
  'js/views/team.js', 'js/views/templates.js', 'js/views/sessions.js', 'shared/sessions.js', 'shared/ablauf.js', 'ablauf-schema.json',
  'js/screensaver.js', 'shared/clock.js', 'js/fullscreen.js', 'js/views/mappe.js', 'js/views/mics.js', 'shared/mics.js',
  'shared/releases.js', 'js/whatsnew.js', 'js/diagnostics.js', 'js/views/status.js',
  'js/boot.js', 'shared/trash.js', 'shared/backup.js', 'js/views/trash.js', 'js/views/backups.js',
  'js/drafts.js', 'js/views/files.js', 'js/views/cue-drag.js', 'js/views/runs.js', 'shared/runs.js', 'js/views/server-update.js',
  'js/nav.js', 'js/views/prep.js', 'fonts/geist.woff2',
  'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // API-Aufrufe nie aus dem Zwischenspeicher beantworten.
  if (event.request.method !== 'GET' || url.pathname.includes('/api/')) return;
  // Erst Netz (immer aktuell), bei fehlendem Netz der Zwischenspeicher.
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res.ok && url.origin === location.origin) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(event.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(event.request).then((r) => r ?? caches.match('index.html'))),
  );
});

// ---------- Push-Benachrichtigungen ----------
// Der Server schickt { title, body, url, tag }. `url` ist eine Adresse in der
// App (z. B. „#/veranstaltungen/<id>/team“).

self.addEventListener('push', (event) => {
  let msg = {};
  try { msg = event.data?.json() ?? {}; } catch { msg = { body: event.data?.text() ?? '' }; }
  event.waitUntil(self.registration.showNotification(msg.title || 'Technik AG', {
    body: msg.body || '',
    tag: msg.tag || undefined,
    renotify: Boolean(msg.tag),
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    data: { url: typeof msg.url === 'string' && msg.url.startsWith('#/') ? msg.url : '#/start' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const hash = event.notification.data?.url ?? '#/start';
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = windows.find((w) => new URL(w.url).origin === location.origin);
    if (win) {
      await win.focus();
      win.postMessage({ type: 'open', hash });
      return;
    }
    await self.clients.openWindow(new URL(`./${hash}`, self.registration.scope).href);
  })());
});
