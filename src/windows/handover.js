// Übergabe an die neue EXE beim Update (siehe update/UpdateService.js):
// Anschluss freigeben, neuen Server in eigenem Fenster starten, warten, bis er
// antwortet, dann diesen Server beenden. Antwortet er nicht, läuft dieser weiter.

import fs from 'node:fs';
import { spawn } from 'node:child_process';

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Daran erkennt der neue Server, dass er durch ein Update gestartet wurde. */
export const UPDATE_ENV = 'TECHNIK_AG_UPDATE';

/** Startet die EXE unabhängig von diesem Prozess, unter Windows in einem eigenen Fenster. */
export function launch(exePath, pidFile) {
  const env = { ...process.env, [UPDATE_ENV]: pidFile, TECHNIK_AG_EXE: exePath };
  const options = { detached: true, stdio: 'ignore', env };
  // `start` öffnet ein neues Konsolenfenster. Der Pfad kommt über die Umgebung,
  // damit Leerzeichen und Sonderzeichen im Ordnernamen nichts kaputt machen.
  const child = process.platform === 'win32'
    ? spawn('cmd.exe', ['/d', '/s', '/c', '"start "Technik AG" "%TECHNIK_AG_EXE%""'], { ...options, windowsVerbatimArguments: true, windowsHide: true })
    : spawn(exePath, [], options);
  child.on('error', () => {});
  child.unref();
}

async function answers(url, version) {
  try {
    const res = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(2000) });
    return (await res.json()).version === version;
  } catch { return false; }
}

/**
 * pause()   dieser Server nimmt nichts mehr an und hat alles gespeichert
 * resume()  er macht doch weiter
 * finish()  er beendet sich
 */
export function createHandover({ exePath, pidFile, url, pause, resume, finish, start = launch, waitMs = 90000 }) {
  return async ({ version }) => {
    fs.rmSync(pidFile, { force: true });
    await sleep(1500); // die Geräte sollen noch „Neustart“ sehen
    await pause();
    start(exePath, pidFile);
    const until = Date.now() + waitMs;
    while (Date.now() < until) {
      if (await answers(url, version)) {
        fs.rmSync(pidFile, { force: true });
        finish();
        return true;
      }
      await sleep(500);
    }
    // Der neue hat sich gemeldet, antwortet aber nicht: beenden, bevor beide laufen.
    try { process.kill(Number(fs.readFileSync(pidFile, 'utf8'))); await sleep(1000); } catch { /* gar nicht erst gestartet */ }
    fs.rmSync(pidFile, { force: true });
    await resume();
    return false;
  };
}
