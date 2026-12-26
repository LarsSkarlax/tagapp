// „Mit Windows starten“: Eintrag in der Registrierung, wie ihn viele Programme
// benutzen. Gilt für das Windows-Konto, unter dem der Server läuft, und erst
// nach der Anmeldung an Windows. Admin-Rechte braucht es dafür nicht.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const NAME = 'TechnikAGServer';

export function createAutostart(exePath, { run = promisify(execFile) } = {}) {
  const reg = (...args) => run('reg.exe', args, { windowsHide: true });
  return {
    /** Nur „an“, wenn wirklich diese EXE eingetragen ist (und nicht eine an einem alten Ort). */
    async get() {
      try {
        const { stdout } = await reg('query', KEY, '/v', NAME);
        return stdout.toLowerCase().includes(`"${exePath.toLowerCase()}"`);
      } catch { return false; } // Eintrag gibt es nicht
    },
    async set(on) {
      if (on) await reg('add', KEY, '/v', NAME, '/t', 'REG_SZ', '/d', `"${exePath}"`, '/f');
      else await reg('delete', KEY, '/v', NAME, '/f').catch(() => {});
    },
  };
}
