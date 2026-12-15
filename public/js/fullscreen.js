// Echtes Vollbild des Browsers (Fullscreen API) – für die Studio-Uhr und die
// Live-Ansicht. Muss aus einem Klick/Tipp heraus aufgerufen werden.
//
// Nicht jedes Gerät kann das: Safari auf dem iPhone hat kein Vollbild für
// Webseiten, und eine zum Home-Bildschirm hinzugefügte App läuft ohnehin schon
// ohne Browserleiste. Dann passiert hier einfach nichts – die Ansichten füllen
// trotzdem das ganze Fenster.

const doc = document;
const root = () => doc.documentElement;

export const fullscreenSupported = () => Boolean(root().requestFullscreen || root().webkitRequestFullscreen);
export const isFullscreen = () => Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);

/** Versucht ins Vollbild zu gehen. Ergebnis: true, wenn es geklappt hat. */
export async function enterFullscreen() {
  if (isFullscreen()) return true;
  const el = root();
  try {
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
    else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
    else return false;
  } catch { return false; }
  return isFullscreen();
}

export async function exitFullscreen() {
  if (!isFullscreen()) return;
  try {
    if (doc.exitFullscreen) await doc.exitFullscreen();
    else doc.webkitExitFullscreen?.();
  } catch { /* egal */ }
}

/** `cb(isFullscreen)` bei jedem Wechsel, auch wenn man mit Esc rausgeht. */
export function onFullscreenChange(cb) {
  const fire = () => cb(isFullscreen());
  doc.addEventListener('fullscreenchange', fire);
  doc.addEventListener('webkitfullscreenchange', fire);
}
