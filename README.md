# Technik AG

App der Veranstaltungstechnik-AG am AEG Sankt Augustin: Inventar, Lager, Veranstaltungen und Wissen an einem Ort. Web-App (PWA) für Mac, Windows, Android und iPad – installierbar wie eine normale App und auch offline nutzbar.

## Bereiche

Links steht das Menü (auf dem Handy unten als Leiste, der Knopf „Menü“ öffnet das ganze Menü):

| Bereich | Seiten |
|---|---|
| **Start** | Nächste Veranstaltung, Noch offen, Ausblick, Suche |
| **Veranstaltungen** | Termine, Orte, Vorlagen (Kanalbelegung, Bühnen-Bausteine) |
| **Inventar** | Geräte und Material, Lagerorte, Nachkaufen |
| **Wissen** | Anleitungen |
| **Aktuelle Veranstaltung** | Übersicht, Team, Geräte, Bühne, Kanäle, Mikrofone (wenn eingeschaltet), Ablauf, Dateien, Rückkontrolle, jeweils mit Stand |

Darunter **Einstellungen** (Dieses Gerät, Daten und Sicherung, Benutzer, Papierkorb, Verlauf, Systemstatus), das eigene Konto, die Studio-Uhr und Hell/Dunkel.

- **Start:** Die Übersicht beim Öffnen der App.
  - Oben die **laufende oder nächste Veranstaltung** mit Terminen und Knöpfen direkt zu Live-Ansicht, Regie und allen Seiten.
  - **Noch offen:** was vor der Veranstaltung noch fehlt (freie Plätze im Team, Mikrofone ohne Person, leerer Bühnenplan …), jeweils mit Knopf direkt dorthin.
  - **Nächste Veranstaltungen** und **Zuletzt geändert** (angemeldet).
  - **Suche** für alles (Name, Hersteller, Modell, Inventar-/Seriennummer, Notizen, Name von Wagen/Box/Set, Anleitungen) und der Knopf **Neu**. Jedes Ergebnis zeigt sofort, **wo das Gerät hingehört**.
- **Inventar:** Einträge anlegen, bearbeiten, löschen. Jeder Eintrag hat eine **Art**:
  - *Gerät* – Name, Kategorie, Anzahl, Hersteller, Modell, Inventar-/Seriennummer, Zustand.
  - *Verbrauchsmaterial* (Gaffa, Batterien, Kabelbinder …) – **Bestand** mit Einheit („Rollen“) und **Mindestbestand**. Auf der Seite des Materials bucht man mit −1/+1 oder „Buchen …“ (entnommen, aufgefüllt, gezählt, mit Notiz). Ist der Bestand beim Mindestbestand oder darunter, erscheint es als „Nachkaufen“ (eigene Seite im Menü unter Inventar).
  - *Set / Case* – ein fest bestücktes Flight Case. Auf seiner Seite sieht man den **Inhalt**, legt neue Teile an oder legt vorhandene Geräte hinein. Teile eines Sets gehören dorthin, wo das Set steht. Bei Veranstaltungen nimmt man das Set mit einem Haken samt Inhalt mit und hakt es bei der Rückkontrolle mit „✓ Komplett da“ auf einmal ab.

  Für alle: **Lagerort** (Wagen/Box oder Set) und Platz, **Notizen**, **Fotos** (Kamera oder Galerie, bis zu 12, werden automatisch verkleinert), verknüpfte **Anleitungen**, Verlauf und die Veranstaltungen, bei denen es dabei war. Filter nach Art, Kategorie und Lagerort. **Excel-Export** (.xlsx) mit den Blättern „Inventar“, „Nach Lagerort“ (Packliste je Wagen/Box), „Nach Kategorie“, „Sets“ (Packliste je Case) und „Nachkaufen“ (Einkaufsliste).
- **Inventar › Lagerorte:** Lagerorte als Baum, z. B. *Kabelwagen 1* mit *Box 1 – XLR*, *Box 2 – Strom*. Auf der Seite eines Wagens sieht man jede Box mit allem, was hineingehört, und kann direkt Geräte hinzufügen.
- **Veranstaltungen:** eigener Bereich, jede Veranstaltung mit eigenen Seiten
  - *Übersicht* (Datum, Beginn, Ort, Notizen)
  - *Team* (wer ist dabei?): Beim Anlegen legt man fest, wie viele Leute je Rolle gebraucht werden (z. B. 1× Licht, 1× Ton, 3× Auf-/Abbau). Alle bekommen eine **Push-Benachrichtigung** und tragen sich mit „Ich bin dabei“ für eine Rolle ein. Man sieht, welche Plätze besetzt und welche frei sind; „Alle erinnern“ schickt eine neue Nachricht mit den freien Rollen. Admins können andere ein- und austragen. Offene Plätze stehen auch auf der Startseite unter **„Noch offen“** (für alle ohne Benachrichtigungen). Siehe [Push-Benachrichtigungen](#push-benachrichtigungen).
  - *Geräte* (was kommt mit, in welcher Anzahl)
  - *Ablauf* (das Live-Script im Baukasten: Bausteine wie Einlass, Moderation, Musik, Umbau, Pause mit Uhrzeit, Dauer, Hinweis für alle und **Anweisungen je Team** – z. B. Licht „LX 12 – Bühne warm“, Ton „Funk 1 auf“). Während der Veranstaltung schaltet die **Regie** weiter (großer GO-Knopf, Tastatur oder Presenter-Fernbedienung), und alle Geräte zeigen in der **Live-Ansicht** sofort, was jetzt dran ist und was als Nächstes kommt – gefiltert nach den Team-Labels der Person, mit „Dein nächster Einsatz“. Mit „Nach unten“ rutscht die Leiste mit Uhrzeit und Blöcken an den unteren Rand, damit das Textbuch ganz oben steht. Ablauf aus einer anderen Veranstaltung übernehmen geht mit einem Klick. Für **Theater** gibt es Akte/Abschnitte (zuklappbar, mit Suche und Kompakt-Ansicht) und je Szene ein **Textbuch** mit dem Text der Rollen (`NAME: Text`, `(Regieanweisung)`, `@Licht (LX 14): Mondlicht`). Die Regie geht darin Zeile für Zeile weiter, alle Geräte scrollen mit; Schauspieler wählen ihre Rolle und sehen „Dein nächster Text“, die Technik „Gleich für dich“.
  - *Kanäle* (Kanalbelegung von **Mischpult und Stagebox**: beim Anlegen wählt man die Geräte aus – Standard-Geräte oder feste Vorlagen wie das **Allen&Heath SQ5** mit den echten Anschlussnamen (16× XLR, USB, ST3, ST1/ST2 rein; 12× XLR, A/B Out, AES Out raus). Pro Veranstaltung eine Tabelle je Gerät, welcher Ein- und Ausgang wofür benutzt wird – Verwendung, Gerät/Quelle mit Vorschlägen aus dem Inventar, 48 V, Notiz. Anzahl der Ein-/Ausgänge unter Veranstaltungen › Vorlagen bzw. pro Veranstaltung einstellbar, weitere Geräte wie eine zweite Stagebox ergänzbar, von einer anderen Veranstaltung übernehmen, drucken. Übersicht mit Geräte-Leiste, Filter Ein-/Ausgänge, einklappbaren Geräten und hohem Kontrast hell/dunkel.)
  - *Mikrofone* (nur wenn beim Anlegen oder Bearbeiten eingeschaltet, für größere Theaterstücke): Tabelle, wer welches Funkmikrofon trägt – Mikrofon (Vorschläge aus dem Inventar), Kanal, Person, Rolle (Vorschläge aus dem Textbuch), Szenen, Notiz. Mehrere Leute pro Mikrofon für Wechsel, Rollen ohne Mikrofon werden angezeigt, von einer anderen Veranstaltung übernehmen, drucken. In der Live-Ansicht sieht nur, wer das Team „Mikros“ wählt, je Szene die gebrauchten Mikrofone.
  - *Dateien* (Playbacks, Präsentationen, Rider, Raumplan …, bis zu 40 mit je 100 MB, siehe „Fotos und Datei-Anhänge“)
  - *Rückkontrolle* (nach der Veranstaltung abhaken: ✓ vorhanden, ✗ fehlt, ! beschädigt, Anzahl zurück, Notiz; bei jedem Gerät steht, wer es wann markiert hat). Sets als Block mit „✓ Komplett da“. Bei Verbrauchsmaterial trägt man ein, wie viel zurückkommt – der Rest gilt als verbraucht und wird beim Abschließen vom Bestand abgebucht.
  - *Bühne* (Bühnenpläne): Orte wie Aula oder Forum werden einmal mit Größe und festen Dingen (Bühne, Publikum, Wände, Steckdosen, Anschlüsse, Traversen) angelegt. Pro Veranstaltung gibt es einen oder mehrere Pläne (z. B. Band, Theater Akt 2, Tanz-Formationen), auf denen man Bausteine frei verschiebt, dreht, in der Größe ändert und beschriftet – verknüpfbar mit Inventar und Kanalbelegung, mit Ebenen zum Ausblenden und Druck mit Legende. Orte stehen unter Veranstaltungen › Orte, die Bausteine selbst (Mikrofon, Monitor, Scheinwerfer, Person …) sind unter Veranstaltungen › Vorlagen frei erweiterbar.
  Weitere Bausteine (z. B. Packliste) werden in `public/js/views/events.js` als neuer Eintrag in `SECTIONS` ergänzt.
- **Wissen:** Anleitungen und Tipps der AG („Mischpult einschalten“, „Funkstrecken koppeln“), sortiert nach Bereich (z. B. Licht, Ton, Stage). Einfache Formatierung: `# Überschrift`, `- Liste`, `1. Schritt`, `> Hinweis`, `**fett**`, Links. Anleitungen lassen sich mit Geräten und Sets verknüpfen und erscheinen dann auch auf deren Seite.
  - **Dateien anhängen:** PDF-Handbücher, Fotos, Text, Audio/Video oder beliebige andere Dateien (z. B. Szenen-Dateien vom Pult), bis zu 20 pro Anleitung mit je 25 MB. Hochladen mit „+ Datei“, schon beim Schreiben im Dialog oder am Computer per Ziehen auf die Seite. PDFs, Bilder, Text, Audio und Video lassen sich mit „Ansehen“ direkt in der App öffnen (auf Android-Handys ohne eingebauten PDF-Betrachter öffnet „Öffnen“ die Datei), alles andere wird heruntergeladen. Die Dateinamen werden bei der Suche mit durchsucht.
  - **Mitgeliefert:** Die erste Anleitung „So funktioniert die App“ erklärt alle Funktionen. Sie ist bei jedem neuen Datenbestand dabei und wird bei bestehenden einmalig ergänzt. Sie lässt sich bearbeiten oder löschen (und im Wissen wieder hinzufügen). Der Text steht in `public/shared/guide.js`; wer ihn dort ändert und `GUIDE_REVISION` erhöht, aktualisiert ihn überall, wo niemand ihn selbst bearbeitet hat.
- **Einstellungen:** **Dieses Gerät** (Benachrichtigungen, Darstellung, Installieren) · **Daten & Sicherung** (Speicherort, Datei, Sicherung) · **Benutzer** mit **Team-Labels** (z. B. Licht, Ton, Stage – mit Übersicht „wer macht was“) · **Verlauf** aller Änderungen.
- **Dark Mode:** Mond-/Sonnen-Knopf links unten im Menü oder unter Einstellungen (Automatisch/Dunkel/Hell). Das dunkle Design ist extra gedimmt für die Arbeit hinter der Bühne.
- **Bedienung je Gerät:** Am Computer und auf dem iPad quer steht das Menü links, auf dem Handy als Leiste unten (mit dem Daumen erreichbar). Dialoge kommen auf dem Handy von unten.
- **Schrift:** Geist (SIL Open Font License, `public/fonts/`), liegt in der App und funktioniert auch offline.

## Push-Benachrichtigungen

Push gibt es nur mit dem **gemeinsamen Server** (er verschickt die Nachrichten) und nur, wenn die App über **https://** läuft (Ausnahme: `localhost` am Server-Rechner). Jede Person schaltet sie pro Gerät unter *Einstellungen → Dieses Gerät → Benachrichtigungen* ein.

| Gerät | Was nötig ist |
|---|---|
| Android, Windows, Mac (Chrome, Edge, Firefox, Safari ab macOS 13) | Einschalten und erlauben, fertig. |
| iPhone / iPad (ab iOS/iPadOS 16.4) | Erst in Safari „Teilen“ → **„Zum Home-Bildschirm“**, die App **von dort** öffnen, dann einschalten. Im normalen Safari-Tab bietet Apple kein Web Push an. |

- Verschickt wird mit dem Standard **Web Push** (verschlüsselt nach RFC 8291, Absender-Nachweis VAPID) über die Push-Dienste von Google, Apple, Mozilla bzw. Microsoft. Es wird keine fremde Bibliothek und kein Konto bei einem Anbieter gebraucht. Der Server schickt nur an diese bekannten Push-Dienste.
- Beim ersten Start erzeugt der Server ein Schlüsselpaar und speichert es zusammen mit den Abos der Geräte in `data/push.json` (änderbar mit `PUSH_FILE`). Diese Datei ist **nicht** in der Sicherung. Geht sie verloren, schalten alle Benachrichtigungen einfach neu ein.
- Für den Dauerbetrieb `VAPID_SUBJECT` auf eine echte Kontaktadresse setzen, z. B. `VAPID_SUBJECT=mailto:technik-ag@schule.de` (Apple lehnt Fantasie-Adressen teilweise ab). Wer die Schlüssel lieber selbst verwaltet, setzt `VAPID_PUBLIC_KEY` und `VAPID_PRIVATE_KEY`.
- Abos gehören zum angemeldeten Konto. Beim Abmelden wird das Abo des Geräts gelöscht, damit ein geteiltes iPad keine Nachrichten für die Person davor bekommt.
- Benachrichtigen kann jedes angemeldete Mitglied, höchstens einmal pro Minute und Veranstaltung. Wer die Nachricht schickt, bekommt sie selbst nicht.

## Fotos und Datei-Anhänge

Fotos und die Dateien an Anleitungen und Veranstaltungen werden **nur intern** gespeichert und sind weder im Excel-Export noch in der JSON-Sicherung enthalten (dort steht nur, welche Dateien es gibt):
- ohne Server im Browser (IndexedDB, getrennt von den übrigen Daten),
- mit Server als Dateien in den Ordnern `data/bilder/` (änderbar mit `IMAGE_DIR`) und `data/anhaenge/` (änderbar mit `ATTACHMENT_DIR`).
Mit Server sind sie in den automatischen Sicherungen enthalten (siehe unten).

Der Server liefert Anhänge mit festem Dateityp aus (`nosniff`); HTML, SVG und unbekannte Typen gibt es nur zum Herunterladen, damit aus einer hochgeladenen Datei kein Skript im Namen der App laufen kann.

## Papierkorb und automatische Sicherung

- **Papierkorb:** Gelöschte Geräte, Veranstaltungen, Anleitungen, Lagerorte, Orte, Ablauf-Bausteine, Bühnenpläne und Kanal-Geräte liegen 30 Tage in `data.trash` (Logik in `public/shared/trash.js` und `InventoryService`). Fotos und Anhänge werden erst gelöscht, wenn der Eintrag endgültig weg ist (nach 30 Tagen automatisch oder durch einen Admin).
- **Automatische Sicherung (nur Server):** Der Server legt nach Zeitplan einen Ordner pro Sicherung an (`src/backup/BackupService.js`): `inventar.json` (alles außer Anmelde-Sitzungen), `info.json`, `bilder/` und `anhaenge/`. Fotos und Anhänge werden als harte Links abgelegt, sie kosten also keinen zusätzlichen Platz. Zeitplan (täglich/wöchentlich/alle 12 h/alle 6 h, Uhrzeit, Anzahl) stellen Admins in der App ein, Standard: täglich 18:00, die letzten 30. Verpasste Sicherungen holt der Server beim nächsten Start nach, ohne Änderung legt er keine neue an. Ordner: `data/sicherungen` neben der Datendatei (änderbar mit `BACKUP_DIR`). Die Uhrzeit gilt in der Zeitzone des Servers; läuft er in Docker/Coolify, `TZ=Europe/Berlin` setzen. Vor dem Einlesen einer Sicherung und vor dem Wiederherstellen sichert der Server den aktuellen Stand.
- Am besten den Ordner `sicherungen` zusätzlich regelmäßig auf ein anderes Laufwerk kopieren.

## Sicherheit

- **Schutz-Header:** Der Server schickt eine Content-Security-Policy (Skripte nur aus Dateien der App, keine Inline-Skripte, kein Einbetten durch fremde Seiten), `nosniff`, `X-Frame-Options`, ``Permissions-Policy` und über https auch `Cross-Origin-Opener-Policy`. Deshalb steht auch das kleine Start-Skript in `public/js/boot.js` statt im HTML. Ein Test stellt sicher, dass `index.html` ohne Inline-Skripte auskommt.
- **Passwörter:** PBKDF2-SHA256 mit 600.000 Durchläufen (OWASP-Empfehlung), ältere Hashes werden beim nächsten Anmelden erneuert. Neue Passwörter brauchen mindestens 8 Zeichen. Wer das eigene Passwort ändert, meldet alle anderen Geräte ab.
- **Updates:** Dependabot (`.github/dependabot.yml`) meldet sich wöchentlich mit Pull Requests für Updates der Abhängigkeiten. `npm audit` meldet derzeit keine Lücken.

## Anmeldung und Rechte

| Rolle | darf |
|---|---|
| **Gast** (z. B. Lehrkräfte) | alles ansehen, nichts ändern; eigenes Passwort ändern |
| **Mitglied** | Inventar, Lagerorte, Veranstaltungen, Team, Live-Script-Ablauf, Kanäle, Bühnenpläne (auch Orte und Bausteine) und Wissen bearbeiten |
| **Admin** | zusätzlich Benutzer und Rechte verwalten, Sicherungen, Voreinstellungen, immer Regie |
| **+ Regie-Recht** (Häkchen bei einem Mitglied) | im Live-Script weiterschalten (GO, Zurück, Textbuch-Zeilen) |

- **Auf dem Server** sieht man ohne Anmeldung nichts außer der Anmeldeseite (Standard). Mit `PUBLIC_READ=1` ist Lesen ohne Anmeldung erlaubt wie früher im Schul-WLAN. **Ohne Server** (nur dieses Gerät) darf man ohne Anmeldung lesen.
- Beim allerersten Start legt man sich als **Admin** an. Auf dem Server braucht es dafür den **Einrichtungs-Code**: Er steht beim Start im Protokoll („Einrichtungs-Code für den ersten Admin: …“) oder wird mit `SETUP_CODE` fest vorgegeben. So kann niemand Fremdes einer frisch installierten App zuvorkommen.
- Admins legen weitere Benutzer an, vergeben Rollen und das Regie-Recht, setzen Passwörter zurück (dann werden alle Geräte dieser Person abgemeldet) und deaktivieren Benutzer. Alle können ihren Namen und ihr Passwort selbst ändern.
- **Schutz gegen Passwort-Raten:** Nach 5 Fehlversuchen für einen Namen (bzw. 30 von einem Gerät) wartet die Anmeldung 15 Minuten.
- **Cookie:** Beim Anmelden setzt der Server zusätzlich ein Cookie (`HttpOnly`, `SameSite=Lax`, über https `Secure`). Es gilt nur für **GET** (Fotos, Anhänge, Echtzeit-Kanal). Ändern geht nur mit dem `Authorization`-Header, so kann keine fremde Seite etwas im Namen einer angemeldeten Person tun.
- **Benachrichtigungen** hängen am Konto. Sie gehen nur an aktive Mitglieder und Admins (nicht an Gäste), nach dem Abmelden bekommt das Gerät keine mehr.
- **Verlauf:** Jede Änderung wird mit Name und Zeit gespeichert (wer hat was angelegt, geändert, als vorhanden/fehlend markiert, wie viel Material entnommen). Datensätze zeigen „zuletzt geändert von …“.
- **Team-Labels** (Licht, Ton, Stage …) beschreiben, wer was macht. Sie ändern keine Rechte. Admins vergeben sie, jedes Mitglied kann die eigenen anpassen.
- Passwörter werden nur gehasht gespeichert (PBKDF2), Anmelde-Tokens ebenfalls nur als Hash.
- ⚠️ **Ohne Server** ist die Anmeldung nur eine Sperre in der App: Wer das Gerät in der Hand hat und sich mit Browser-Entwicklerwerkzeugen auskennt, kommt an die Daten. Wirklich geschützt ist es erst mit dem gemeinsamen Server.

## Wo liegen die Daten?

| Modus | Wie | Wann sinnvoll |
|---|---|---|
| **Nur dieses Gerät** (Standard ohne Server) | Im Speicher des Browsers (IndexedDB). In Chrome/Edge am Computer kann die App zusätzlich direkt mit einer **JSON-Datei** verbunden werden und speichert jede Änderung hinein. Auf iPad/Android: „Sicherung speichern“ / „Sicherung einlesen“ unter *Einstellungen*. | Ein Gerät, kein Server nötig. |
| **Gemeinsamer Server** | Ein kleiner Node.js-Server speichert alles in `data/inventar.json`. Alle Geräte, die die App über den Server öffnen, sehen denselben Stand und bekommen Änderungen der anderen sofort angezeigt (Echtzeit-Kanal). Nötig für das Live-Script auf mehreren Geräten. | Mehrere Geräte gleichzeitig, z. B. beim Abbauen nach einer Veranstaltung. |

Die App erkennt automatisch, ob sie von einem Server geladen wurde. Ältere Datenstände werden beim Laden automatisch ins neue Format übernommen.

## Server unter Windows (fertige EXE)

Am einfachsten läuft der gemeinsame Server auf einem Windows-PC mit **einer einzigen Datei**. Node.js, Befehle oder Vorwissen braucht es dafür nicht.

1. **[TechnikAG-Server.exe herunterladen](https://github.com/LarsSkarlax/tagapp/releases/latest/download/TechnikAG-Server.exe)** (immer die neueste Version, alle Versionen unter [Releases](https://github.com/LarsSkarlax/tagapp/releases)).
2. In einen **eigenen Ordner** legen, z. B. `Dokumente\Technik AG`. Daneben entstehen der Ordner `Technik-AG-Daten` (alle Daten, Fotos, Anhänge) und die Datei `einstellungen.txt`.
3. **Doppelklicken.** Beim ersten Mal warnt Windows evtl. „Der Computer wurde durch Windows geschützt“: auf **„Weitere Informationen“** → **„Trotzdem ausführen“** klicken (die EXE ist nicht kostenpflichtig signiert). Fragt die **Firewall**, **„Zugriff zulassen“** anklicken, sonst kommen Handys und iPads nicht an den Server.
4. Das schwarze Fenster zeigt alles Nötige:
   - die Adresse **auf diesem PC** (`http://localhost:3000`) und die Adresse **für alle anderen Geräte im WLAN**, z. B. `http://192.168.178.23:3000`, dazu einen **QR-Code** zum Scannen mit dem Handy,
   - beim ersten Start den **Einrichtungs-Code** für den ersten Admin (der Browser öffnet sich dann von selbst),
   - wo die Daten liegen.
5. **Fenster offen lassen**, solange die App gebraucht wird. Schließen beendet den Server. Nicht ins Fenster klicken: Windows hält den Server sonst an (Titel zeigt „Auswählen“) – dann Esc drücken.

- **Update:** neue EXE herunterladen und die alte damit **ersetzen** (gleicher Ordner). Die Daten bleiben.
  - Einfacher: Als Admin in der App unter *Einstellungen › Systemstatus* auf **Jetzt aktualisieren** klicken (ab Version 31). Der Server sichert die Daten, lädt die neue EXE von GitHub, vergleicht die Prüfsumme (SHA-256), tauscht sich aus und startet neu. Antwortet die neue Version nicht, läuft die alte weiter. Zweimal am Tag sieht er nach, ob es etwas Neues gibt (abschalten mit `UPDATE_PRUEFEN=nein`).
- **Sichern:** den Ordner `Technik-AG-Daten` kopieren (oder in der App *Einstellungen › Daten & Sicherung*).
- **Einstellungen** (Port, fester Einrichtungs-Code, Lesen ohne Anmeldung, Push-Kontakt) stehen kommentiert in `einstellungen.txt`. `#` wegnehmen, Wert ändern, Server neu starten.
- **Automatisch mit Windows starten:** in der App unter *Einstellungen › Systemstatus* den Haken **Server mit Windows starten** setzen. Er startet, sobald sich das Windows-Konto anmeldet, unter dem der Server lief.
- **Gut zu wissen:** Damit die Adresse gleich bleibt, im Router dem PC eine feste IP geben. Über `http://` im WLAN funktioniert alles außer **Push-Benachrichtigungen** und **„Als App installieren“** – das verlangen die Browser nur über `https://`.

**Selbst bauen:** `npm install`, dann `npm run build:exe` (auf Windows) → `dist/TechnikAG-Server.exe`. GitHub Actions ([.github/workflows/windows-exe.yml](.github/workflows/windows-exe.yml)) baut die EXE bei jedem Pull Request zum Testen und veröffentlicht sie bei jedem Push auf `main` als Release. Der Startpunkt der EXE ist `src/windows/start.js`.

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

Dann auf dem iPad/Handy `http://<IP-des-Rechners>:3000` öffnen. Für den Dauerbetrieb im Schulnetz gehört der Server hinter HTTPS (z. B. Reverse-Proxy), sonst gehen Passwörter unverschlüsselt durchs WLAN.

### Im Internet betreiben (z. B. Hetzner + Coolify)

Die App läuft als normaler Node-Dienst (`npm start`, Node 20+). Wichtig:

- `HOST=0.0.0.0`, `PORT=3000` und `TRUST_PROXY=1` (Coolify/Traefik steht davor; nur so stimmen IP-Adressen für die Passwort-Bremse und das `Secure`-Cookie).
- Den Ordner `data/` als **dauerhaftes Volume** einbinden (Daten, Fotos, Anhänge, Sicherungen, Push-Schlüssel). Sonst ist nach jedem Neu-Deploy alles weg.
- Nach dem ersten Start im Protokoll (Coolify → Logs) den **Einrichtungs-Code** ablesen, die Seite öffnen und den ersten Admin anlegen. Oder vorher `SETUP_CODE` setzen.
- `VAPID_SUBJECT=mailto:…` für Push setzen (siehe oben). HTTPS übernimmt Coolify.
- `PUBLIC_READ` **nicht** setzen – sonst kann jeder im Internet das Inventar lesen.

Weitere Einstellungen über Umgebungsvariablen: `PORT` (Standard 3000), `DATA_FILE` (Standard `data/inventar.json`), `IMAGE_DIR` (Fotos), `ATTACHMENT_DIR` (Datei-Anhänge, Standard `data/anhaenge` neben der Datendatei), `PUSH_FILE` (Push-Abos und -Schlüssel, Standard `data/push.json`), `BACKUP_DIR` (automatische Sicherungen, Standard `data/sicherungen`), `VAPID_SUBJECT` (Kontaktadresse für die Push-Dienste, siehe oben), `PUBLIC_READ` (Lesen ohne Anmeldung), `SETUP_CODE` (fester Einrichtungs-Code) und `TRUST_PROXY` (hinter einem Reverse-Proxy).

**Ohne Server:** Der Ordner `public/` ist eine reine statische Web-App und kann z. B. über GitHub Pages veröffentlicht werden. Dann speichert jedes Gerät für sich. (Installierbar als App und offline-fähig ist sie nur über `https://` oder `localhost`.)

## Tests

```bash
npm test               # Logik und Server
npm run test:browser   # echter Browser: Chromium und WebKit (Technik von Safari)
```

Für die Browser-Tests einmal vorher `npx playwright install chromium webkit`. Jeder Test startet einen eigenen Server mit leeren Daten (`e2e/fixtures.js`). GitHub Actions lässt beides bei jedem Pull Request laufen ([.github/workflows/browser-tests.yml](.github/workflows/browser-tests.yml)). `node scripts/probe-update.mjs` prüft das Server-Update mit echten EXE-Dateien.

## Aufbau

```
public/                         Web-App (läuft im Browser, kein Build-Schritt nötig)
  index.html, style.css
  sw.js, manifest.webmanifest   PWA: installierbar + offline
  shared/inventory.js           Fachlogik + Rechte + Verlauf – läuft im Browser UND auf dem Server
  shared/script.js              Live-Script: Bausteine, Textbuch lesen, „wo sind wir?“, Filter nach Team und Rolle
  shared/runs.js                Zeitprotokoll: wie lange lief welcher Baustein wirklich?
  shared/patch.js               Kanalbelegung: Geräte (Mischpult, Stagebox …), feste Gerätevorlagen (SQ5) und Kanäle prüfen, zählen
  shared/mics.js                Mikrofon-Belegung: wer trägt welches Mikrofon, geteilte Mikrofone, Mikrofone je Szene
  shared/shifts.js              Team-Besetzung: Rollen je Veranstaltung, Eintragen, Text der Benachrichtigung
  shared/guide.js               mitgelieferte Anleitung „So funktioniert die App“
  shared/auth.js                Passwort-Hashing und Tokens (Web Crypto)
  shared/xlsx.js                kleiner Excel-Schreiber ohne fremde Bibliothek
  shared/excel-export.js        Inventar -> Excel
  js/app.js                     Navigation, Anmeldung
  js/backend.js                 wählt lokal oder Server, merkt sich die Anmeldung
  js/ui.js                      gemeinsame Bausteine der Oberfläche
  js/drafts.js                  Nachfrage vor dem Schließen, Entwürfe
  js/theme.js                   Hell/Dunkel
  js/images.js                  Fotos verkleinern, speichern, anzeigen
  js/attachments.js             Datei-Anhänge an Anleitungen und Veranstaltungen (lokal/Server)
  js/markdown.js                kleiner, sicherer Markdown-Leser für Anleitungen
  js/push.js                    Push-Benachrichtigungen auf diesem Gerät ein-/ausschalten
  js/views/                     ein Modul pro Bereich: home (Start), search, inventory, storage, events, team,
                                script (Live-Script planen), cue-drag (Bausteine ziehen), live (Live-Ansicht + Regie),
                                knowledge, files (Dateien an Anleitungen und Veranstaltungen), settings
  js/storage/local-store.js     Speicher im Browser (IndexedDB)
  js/storage/file-sync.js       JSON-Datei: Export/Import, Datei verbinden (Chrome/Edge), Teilen auf iPad
  js/storage/remote-service.js  spricht mit dem Server (REST)
src/
  server.js, app.js             optionaler Server mit REST-API
  response-cache.js             Antworten: nur schicken, was ein Gerät noch nicht hat
  live-hub.js                   Echtzeit-Kanal zu allen Geräten (Server-Sent Events)
  login-guard.js                Bremse gegen Passwort-Raten (Fehlversuche je Gerät/Name)
  update/UpdateService.js       Update der Windows-EXE (Übergabe und Autostart in windows/)
  push/web-push.js              Web Push ohne Bibliothek: Verschlüsselung (RFC 8291) und VAPID
  push/PushService.js           Push-Abos der Geräte, Schlüssel, Versand an alle
  storage/JsonFileStore.js      Speicher als JSON-Datei auf dem Server
  storage/ImageStore.js         Fotos als Dateien auf dem Server
  storage/AttachmentStore.js    Datei-Anhänge als Dateien auf dem Server
test/                           automatische Tests (node:test)
e2e/                            Tests im Browser (Playwright)
docs/IDEEN.md                   Ideen für später
```

### Vorbereitet für mehrere Geräte / Webversion

- **Austauschbarer Speicher:** Die Fachlogik (`InventoryService`) kennt nur die Schnittstelle `read()` / `transaction(fn)`. Es gibt sie heute als IndexedDB (Browser) und JSON-Datei (Server). Eine Datenbank (SQLite, PostgreSQL …) wird als weitere Klasse mit derselben Schnittstelle ergänzt – an der Oberfläche ändert sich nichts.
- **Versionen gegen Überschreiben:** Jeder Datensatz hat eine `id` (UUID) und eine `version`. Wer einen veralteten Stand speichern will, bekommt einen Konflikt (HTTP 409) statt still die Änderung eines anderen zu überschreiben.
- **Kleine Änderungen statt ganzer Dokumente:** Beim Abhaken wird nur das einzelne Gerät geändert. So können mehrere Leute gleichzeitig dieselbe Rückkontrolle abarbeiten.
- **Revisionszähler und Echtzeit:** Jede Änderung erhöht `revision`. Über `GET /api/stream` (Server-Sent Events) meldet der Server jede Änderung und jeden Klick der Regie sofort an alle Geräte; nach einem Verbindungsabbruch holt das Gerät den Stand nach. Klappt der Kanal nicht (z. B. wegen eines Proxys), fragen die Geräte wie früher alle 5 Sekunden nach. Für eine öffentliche Version mit mehreren Server-Prozessen muss `LiveHub.publish` später über z. B. Redis oder PostgreSQL `LISTEN/NOTIFY` verteilt werden; hinter nginx `proxy_buffering off` für `/api/stream` setzen.
- **Live-Script ohne Doppelklicks:** Die Regie schickt beim Weiterschalten mit, auf welchem Cue sie gerade stand (`from`). Hat inzwischen jemand anderes geschaltet, kommt ein Konflikt statt eines doppelten Sprungs. Die Uhrzeit des Servers geht mit, damit alle Geräte dieselbe Zeit im Cue anzeigen.
- **Nur laden, was sich geändert hat:** Jedes Gerät merkt sich geladene Antworten mit ihrer Revision. Beim Weiterschalten steckt der neue Stand schon in der Echtzeit-Meldung, kein Gerät lädt etwas nach. Sonst fragt es mit `X-Kenne-Stand` (Fingerabdruck, Antwort `X-Unveraendert`) oder bei `/api/events` mit `X-Kenne-Revision` (Antwort nur mit den geänderten Veranstaltungen).
- **Datenformat mit Version:** `schemaVersion` + `migrate()` wandeln alte Stände automatisch um.

### REST-API (Server)

Anmeldung über den Header `Authorization: Bearer <token>` (für GET auch über das Cookie `tag_sitzung`). Ohne Anmeldung gehen nur `/api/health` und `/api/auth/*` (mit `PUBLIC_READ=1` auch alles Lesen). Gäste bekommen beim Ändern 403, `POST /api/events/:id/live` braucht das Regie-Recht.

| Methode | Pfad | Zweck |
|---|---|---|
| GET | `/api/auth/status` | gibt es schon Benutzer? wer bin ich? muss man sich anmelden (`loginRequired`)? braucht es den Einrichtungs-Code (`setupCode`)? |
| POST | `/api/auth/setup` | ersten Admin anlegen (nur solange es keine Benutzer gibt, mit `setupCode`) |
| POST | `/api/auth/login`, `/api/auth/logout` | an-/abmelden |
| GET/POST | `/api/users`, PUT `/api/users/:id` | Benutzer (Anlegen, `role`, `regie`, `active` nur Admin) |
| GET | `/api/history?entityId=…&limit=…` | Verlauf |
| GET/POST | `/api/locations`, PUT/DELETE `/api/locations/:id` | Lagerorte |
| GET/POST | `/api/items`, GET/PUT/DELETE `/api/items/:id` | Geräte, Material, Sets (`kind`; PUT/DELETE mit `version`) |
| POST | `/api/items/:id/stock` | Material buchen (`change` oder `counted`, `note`) |
| POST | `/api/items/:id/contents` | vorhandene Einträge in ein Set legen (`itemIds`) |
| GET/POST | `/api/events`, GET/PUT/DELETE `/api/events/:id` | Veranstaltungen |
| PUT | `/api/events/:id/items` | Geräteliste festlegen (`itemIds`, `version`) |
| PATCH | `/api/events/:id/items/:itemId` | ein Gerät ändern/abhaken (`quantity`, `status`, `returned`, `note`) |
| POST | `/api/events/:id/sets/:setId/check` | ganzes Set als vorhanden abhaken |
| POST | `/api/events/:id/return-check/complete`, `/reopen` | Rückkontrolle abschließen (`bookConsumption`: Verbrauch abbuchen) / wieder öffnen |
| POST | `/api/events/:id/cues` | Baustein ins Live-Script (`type`, `title`, `time`, `duration`, `notes`, `blocks: [{ team, ref, text }]`, Textbuch als `scriptText` oder `lines`, optional `afterId`) |
| PUT/DELETE | `/api/events/:id/cues/:cueId` | Baustein ändern (mit `version`) / löschen |
| POST | `/api/events/:id/cues/:cueId/move`, `/duplicate` | Baustein verschieben (`toIndex` oder `beforeId`, mit `withSection` samt allen Bausteinen des Akts) / kopieren |
| POST | `/api/events/:id/script/copy` | Ablauf einer anderen Veranstaltung übernehmen (`fromEventId`) |
| POST | `/api/events/:id/live` | Regie: `action` = `start`, `next`, `prev`, `goto` (`cueId`), `line` (`cueId`, `lineId`), `nextLine`, `prevLine`, `stop`, `reset`; `from`/`fromLine` = Cue/Zeile, auf der man stand |
| POST | `/api/events/:id/ready` | vor dem Start: Team meldet sich bereit (`team`, `ready`) |
| POST | `/api/events/:id/run-times` | echte Zeiten eines Laufs als Dauer übernehmen (`runId`, `cueIds`) |
| GET/PUT | `/api/patch-defaults` | Standard-Geräte der Kanalbelegung (`devices: [{ name, kind, inputs, outputs }]`, Ändern nur Admins) |
| POST | `/api/events/:id/patch` | Kanalbelegung anlegen mit den ausgewählten Geräten (`devices: [{ model: 'sq5' }, { name, kind, inputs, outputs }]`, ohne Angabe die Standard-Geräte) oder mit `fromEventId` von einer anderen Veranstaltung übernehmen |
| POST/PUT/DELETE | `/api/events/:id/patch/devices[/:deviceId]` | Gerät ergänzen, Name/Anzahl ändern (`name`, `inputs`, `outputs`, `version`), entfernen |
| PATCH | `/api/events/:id/patch/devices/:deviceId/:dir/:n` | Kanal eintragen (`dir` = `in`/`out`), nur die geänderten Felder: `label`, `device`, `itemId`, `phantom`, `note` |
| POST | `/api/events/:id/mics/rows` | Mikrofon-Belegung: Zeilen hinzufügen (`rows: [{ mic, channel, person, role, scenes, note, itemId }]`, optional `afterId`); schaltet die Seite ein. Ein-/Ausschalten sonst über `micsEnabled` bei `POST/PUT /api/events` |
| PATCH/DELETE | `/api/events/:id/mics/rows/:rowId` | Zeile ändern (nur die geänderten Felder) / entfernen |
| PUT | `/api/events/:id/mics/rows/:rowId/position` | Zeile verschieben (`index`) |
| POST | `/api/events/:id/mics/copy` | Mikrofone einer anderen Veranstaltung übernehmen (`fromEventId`, `withPeople`) |
| GET | `/api/stream` | Echtzeit-Kanal (Server-Sent Events): `hello`, `change`, `live` |
| GET/POST | `/api/articles`, GET/PUT/DELETE `/api/articles/:id` | Anleitungen (Wissen) |
| POST | `/api/articles/restore-guide` | mitgelieferte Anleitung zur App wieder anlegen |
| POST | `/api/articles/:id/attachments` | Datei anhängen (Inhalt roh als Body, Name im Header `X-File-Name`, max. 25 MB) |
| POST/DELETE | `/api/events/:id/attachments[/:attId]` | dasselbe an einer Veranstaltung (max. 100 MB) |
| DELETE | `/api/articles/:id/attachments/:attId` | Datei löschen |
| GET | `/api/attachments/:attId[/:name][?download]` | Datei ansehen bzw. herunterladen |
| POST | `/api/items/:id/images` | Foto hochladen (`full`/`thumb` als JPEG-Daten-URL) |
| DELETE | `/api/items/:id/images/:imageId` | Foto löschen |
| GET | `/api/images/:imageId[?v=thumb]` | Foto anzeigen |
| GET | `/api/export/inventar.xlsx` | Inventar als Excel |
| GET | `/api/export`, POST `/api/import` | Sicherung (nur Admin) |
| GET | `/api/revision` | Änderungszähler |
| GET | `/api/update`, POST `/api/update/check`, `/install`, PUT `/api/update/autostart` | Update der Windows-EXE (nur Admin) |
