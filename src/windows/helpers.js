// Kleine Helfer für die Windows-EXE (ohne Node-Abhängigkeiten, damit testbar).

/** Vorlage für einstellungen.txt, die beim ersten Start neben die EXE gelegt wird. */
export const SETTINGS_TEMPLATE = `# Einstellungen für den Technik-AG-Server
# Zeilen mit # am Anfang gelten nicht. Zum Einschalten das # wegnehmen,
# Wert ändern, speichern und den Server neu starten (Fenster schließen, EXE neu öffnen).

# Anschluss (Port), unter dem die App erreichbar ist. Standard 3000.
# PORT=3000

# Fester Einrichtungs-Code für den ersten Admin (sonst bei jedem Start ein neuer).
# SETUP_CODE=

# Ohne Anmeldung lesen erlauben (1 = ja). Standard: nur angemeldete sehen etwas.
# PUBLIC_READ=1

# Kontaktadresse für Push-Benachrichtigungen.
# VAPID_SUBJECT=mailto:technik-ag@schule.de

# Browser beim Start öffnen: immer, erster-start (Standard) oder nie.
# BROWSER_OEFFNEN=erster-start

# Zweimal am Tag bei GitHub nachsehen, ob es eine neue Version gibt: ja (Standard) oder nein.
# UPDATE_PRUEFEN=nein

# Nur auf diesem PC erreichbar machen (statt im ganzen Netzwerk):
# HOST=127.0.0.1
`;

/** Liest einstellungen.txt (KEY=Wert je Zeile, # = Kommentar). */
export function parseSettings(text = '') {
  const out = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim().toUpperCase();
    let value = line.slice(eq + 1).trim();
    if (/^(["']).*\1$/.test(value)) value = value.slice(1, -1);
    if (/^[A-Z_][A-Z0-9_]*$/.test(key) && value !== '') out[key] = value;
  }
  return out;
}

/**
 * IPv4-Adressen dieses PCs, unter denen andere Geräte ihn erreichen.
 * Typische Heim-/Schulnetze (192.168., 10., 172.16–31.) zuerst, virtuelle
 * Adapter (VirtualBox, WSL, Hyper-V …) und Link-Local (169.254.) nach hinten.
 */
export function lanAddresses(interfaces = {}) {
  const virtual = /virtual|vmware|vbox|hyper-v|vethernet|wsl|docker|loopback|bluetooth|tailscale|zerotier|vpn/i;
  const list = [];
  for (const [name, addrs] of Object.entries(interfaces)) {
    for (const a of addrs ?? []) {
      const v4 = a.family === 'IPv4' || a.family === 4;
      if (!v4 || a.internal) continue;
      let rank = 0;
      if (/^169\.254\./.test(a.address)) rank += 4;
      if (virtual.test(name)) rank += 2;
      if (!/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) rank += 1;
      list.push({ name, address: a.address, rank });
    }
  }
  return list.sort((x, y) => x.rank - y.rank).map(({ name, address }) => ({ name, address }));
}

/** Baut die Adresse für den Browser (Port 80 ohne Angabe). */
export function urlFor(address, port) {
  return `http://${address}${Number(port) === 80 ? '' : `:${port}`}`;
}

/** Soll die EXE von selbst nach neuen Versionen sehen? */
export const shouldCheckUpdates = (setting) => !['nein', '0', 'false', 'nie'].includes(String(setting ?? '').toLowerCase());

/** Soll beim Start der Browser aufgehen? */
export function shouldOpenBrowser(setting, hasUsers) {
  const v = String(setting ?? 'erster-start').toLowerCase();
  if (['immer', '1', 'ja', 'true'].includes(v)) return true;
  if (['nie', '0', 'nein', 'false'].includes(v)) return false;
  return !hasUsers;
}
