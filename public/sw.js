// Service Worker: speichert die App-Dateien zwischen, damit die App auch
// ohne Internet startet (z. B. in der Aula ohne WLAN).
// Bei jeder Änderung an den Dateien VERSION hochzählen.
const VERSION = 'v10';
const CACHE = `technik-inventar-${VERSION}`;
const FILES = [
  './', 'index.html', 'style.css', 'manifest.webmanifest',
  'js/app.js', 'js/backend.js', 'js/ui.js', 'js/theme.js', 'js/images.js', 'js/attachments.js', 'js/markdown.js',
  'js/views/home.js', 'js/views/search.js', 'js/views/inventory.js', 'js/views/storage.js', 'js/views/events.js',
  'js/views/knowledge.js', 'js/views/settings.js', 'js/views/script.js', 'js/views/live.js',
  'js/storage/local-store.js', 'js/storage/remote-service.js', 'js/storage/file-sync.js',
  'shared/inventory.js', 'shared/script.js', 'shared/guide.js', 'shared/auth.js', 'shared/xlsx.js', 'shared/excel-export.js',
  'js/views/patch.js', 'shared/patch.js',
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
