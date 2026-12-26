// Läuft vor allem anderen: Dunkel/Hell und Kontrast sofort setzen (damit nichts aufblitzt,
// Details: js/theme.js) und crypto.randomUUID für http:// nachrüsten. Bewusst eine
// eigene Datei statt <script> im HTML: Die Sicherheitsregeln des Servers
// (Content-Security-Policy) erlauben nur Skripte aus Dateien der App.
try {
  // data-theme steht immer da (hell oder dunkel). „Automatisch“ = so wie das Gerät eingestellt ist.
  var t = localStorage.getItem('technik-inventar:theme');
  if (t !== 'dark' && t !== 'light') t = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = t;
  if (localStorage.getItem('technik-inventar:contrast') === 'high') document.documentElement.dataset.contrast = 'high';
} catch (e) { /* kein localStorage – Standard bleibt */ }

// crypto.randomUUID gibt es nur über https oder localhost. Im Schul-WLAN läuft der
// Server (z. B. die Windows-EXE) aber unter http://192.168…, deshalb hier nachrüsten.
if (window.crypto && !crypto.randomUUID) crypto.randomUUID = function () {
  var b = crypto.getRandomValues(new Uint8Array(16)), h = [];
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  for (var i = 0; i < 16; i++) h.push((b[i] + 256).toString(16).slice(1));
  return h.slice(0, 4).join('') + '-' + h.slice(4, 6).join('') + '-' + h.slice(6, 8).join('') + '-' + h.slice(8, 10).join('') + '-' + h.slice(10).join('');
};
