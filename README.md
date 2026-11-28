# Technik-Inventar

Inventar-App der Veranstaltungstechnik-AG am AEG Sankt Augustin.

- **Inventar:** Geräte anlegen, bearbeiten, löschen – mit Kategorie, Anzahl, Lagerort, Inventarnummer, Zustand und Notizen. Suche und Filter nach Kategorie.
- **Kontrollen nach Veranstaltungen:** Kontrolle anlegen (z. B. „Abiball“), Geräte auswählen, die mit waren, und danach jedes Gerät abhaken: ✓ vorhanden, ✗ fehlt, ! beschädigt, plus Notiz. Bei Geräten mit mehreren Stück trägt man ein, wie viele zurück sind. Beim Abschließen können noch offene Geräte als „fehlt“ und beschädigte im Inventar direkt als „defekt“ markiert werden.
- **Läuft überall:** Web-App (PWA) für Mac, Windows, Android und iPad. Kann wie eine App installiert werden und funktioniert auch offline.

## Wo liegen die Daten?

| Modus | Wie | Wann sinnvoll |
|---|---|---|
| **Nur dieses Gerät** (Standard ohne Server) | Im Speicher des Browsers (IndexedDB). In Chrome/Edge am Computer kann die App zusätzlich direkt mit einer **JSON-Datei** verbunden werden und speichert jede Änderung hinein. Auf iPad/Android: „Sicherung speichern“ / „Sicherung einlesen“ unter *Einstellungen*. | Ein Gerät, kein Server nötig. |
| **Gemeinsamer Server** | Ein kleiner Node.js-Server speichert alles in `data/inventar.json`. Alle Geräte, die die App über den Server öffnen, sehen denselben Stand und bekommen Änderungen der anderen nach wenigen Sekunden angezeigt. | Mehrere Geräte gleichzeitig, z. B. beim Abbauen nach einer Veranstaltung. |

Die App erkennt automatisch, ob sie von einem Server geladen wurde.

## Starten

Voraussetzung: [Node.js](https://nodejs.org) ab Version 20.

```bash
npm install
npm start            # http://localhost:3000
```

Damit andere Geräte im selben WLAN mitmachen können:

```bash
HOST=0.0.0.0 npm start          # macOS/Linux
$env:HOST="0.0.0.0"; npm start  # Windows PowerShell
```

Dann auf dem iPad/Handy `http://<IP-des-Rechners>:3000` öffnen.

Weitere Einstellungen über Umgebungsvariablen: `PORT` (Standard 3000), `DATA_FILE` (Standard `data/inventar.json`).

**Ohne Server:** Der Ordner `public/` ist eine reine statische Web-App und kann z. B. über GitHub Pages veröffentlicht werden. Dann speichert jedes Gerät für sich. (Installierbar als App und offline-fähig ist sie nur über `https://` oder `localhost`.)

## Tests

```bash
npm test
```

## Aufbau

```
public/                      Web-App (läuft im Browser, kein Build-Schritt nötig)
  index.html, style.css
  sw.js, manifest.webmanifest  PWA: installierbar + offline
  shared/inventory.js        Fachlogik – läuft im Browser UND auf dem Server
  js/app.js                  Oberfläche
  js/backend.js              wählt: lokal oder Server
  js/storage/local-store.js  Speicher im Browser (IndexedDB)
  js/storage/file-sync.js    JSON-Datei: Export/Import, Datei verbinden (Chrome/Edge)
  js/storage/remote-service.js  spricht mit dem Server (REST)
src/
  server.js, app.js          optionaler Server mit REST-API
  storage/JsonFileStore.js   Speicher als JSON-Datei auf dem Server
test/                        automatische Tests (node:test)
docs/IDEEN.md                Ideen für später
```

### Vorbereitet für mehrere Geräte / Webversion

- **Austauschbarer Speicher:** Die Fachlogik (`InventoryService`) kennt nur die Schnittstelle `read()` / `transaction(fn)`. Es gibt sie heute als IndexedDB (Browser) und JSON-Datei (Server). Eine Datenbank (SQLite, PostgreSQL …) wird einfach als weitere Klasse mit derselben Schnittstelle ergänzt – an der Oberfläche ändert sich nichts.
- **Versionen gegen Überschreiben:** Jeder Datensatz hat eine `id` (UUID) und eine `version`. Wer einen veralteten Stand speichern will, bekommt einen Konflikt (HTTP 409) statt still die Änderung eines anderen zu überschreiben.
- **Kleine Änderungen statt ganzer Dokumente:** Beim Abhaken wird nur das einzelne Gerät geändert. So können mehrere Leute gleichzeitig dieselbe Kontrolle abarbeiten.
- **Revisionszähler:** Jede Änderung erhöht `revision`. Geräte fragen alle 5 Sekunden danach und laden bei Änderungen neu (später: WebSocket/Server-Sent Events).

### REST-API (Server)

| Methode | Pfad | Zweck |
|---|---|---|
| GET | `/api/items` | alle Geräte |
| POST | `/api/items` | Gerät anlegen |
| PUT | `/api/items/:id` | Gerät ändern (Body enthält `version`) |
| DELETE | `/api/items/:id?version=n` | Gerät löschen |
| GET/POST | `/api/checks` | Kontrollen auflisten / anlegen |
| PATCH | `/api/checks/:id/entries/:itemId` | ein Gerät abhaken (`status`, `returned`, `note`) |
| POST | `/api/checks/:id/complete` | Kontrolle abschließen |
| DELETE | `/api/checks/:id` | Kontrolle löschen |
| GET | `/api/export`, POST `/api/import` | Sicherung |
| GET | `/api/revision` | Änderungszähler |
