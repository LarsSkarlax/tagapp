// Dunkel/Hell und Kontrast sofort setzen, damit nichts aufblitzt (Details: js/theme.js).
// Bewusst eine eigene Datei statt <script> im HTML: Die Sicherheitsregeln des
// Servers (Content-Security-Policy) erlauben nur Skripte aus Dateien der App.
try {
  var t = localStorage.getItem('technik-inventar:theme'); if (t === 'dark' || t === 'light') document.documentElement.dataset.theme = t;
  if (localStorage.getItem('technik-inventar:contrast') === 'high') document.documentElement.dataset.contrast = 'high';
} catch (e) { /* kein localStorage – Standard bleibt */ }
