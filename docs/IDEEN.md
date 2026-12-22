# Ideen für später

Sortiert grob danach, was als Nächstes am meisten bringt. Nichts davon ist fest eingeplant.

## Als Nächstes sinnvoll

- **Gemeinsame Webversion online:** Server dauerhaft betreiben (z. B. Schulserver, kleiner VPS oder Raspberry Pi im Technikraum) mit HTTPS, damit die App überall installierbar ist.
- **Anmeldung erweitern:** Login mit Schul-Account (z. B. IServ/Microsoft, falls möglich), Schutz gegen Passwort-Raten (Sperre nach mehreren Fehlversuchen), feinere Rollen (z. B. „darf löschen“ nur für die Leitung).
- **Datenbank statt JSON-Datei:** SQLite für den Anfang, später PostgreSQL. Dafür nur eine neue Store-Klasse mit `read()`/`transaction()` schreiben bzw. die Methoden direkt als SQL umsetzen.
- **Offline mit späterem Abgleich:** Änderungen auf dem iPad offline sammeln (z. B. in der Aula ohne WLAN) und beim nächsten Kontakt mit dem Server hochladen. Die `version`-Felder sind dafür schon da.
- **Verlauf filtern und exportieren:** nach Person, Zeitraum, Gerät; als Excel. Änderungen rückgängig machen.

## Inventar

- **Etiketten mit QR-Code/Barcode drucken** und in der App per Kamera scannen – zum schnellen Finden und Abhaken.
- **Fotos von Schäden** direkt bei der Rückkontrolle aufnehmen.
- **Nachkaufliste erweitern:** Preis, Lieferant und Bestelllink pro Material, „bestellt“ markieren, Liste per Teilen/E-Mail an die Lehrkraft schicken.
- **Erinnerung bei Mindestbestand** (Push-Nachricht – die Technik dafür ist jetzt da – oder E-Mail), statt nur Hinweis in der App.
- **Set-Inventur:** Ein Case unabhängig von Veranstaltungen durchgehen und abhaken („ist alles drin?“), mit Datum der letzten Prüfung.
- **Verschachtelte Sets** (Case im Wagen im Case) und Set-Vorlagen („so ist ein Funk-Case bestückt“) für mehrere gleiche Cases.
- **Ganzen Wagen/Box zur Veranstaltung mitnehmen:** In der Geräteauswahl „Kabelwagen 1“ anklicken, und alles darin ist eingeplant. Bei der Rückkontrolle nach Box sortiert abhaken („Box 3 komplett?“).
- **Wagen-Inventur:** Unabhängig von Veranstaltungen einen Wagen durchgehen und abhaken, ob alles in der richtigen Box liegt.
- **Packliste je Wagen/Box drucken** (zum Aufkleben in den Deckel), mit QR-Code zur Seite in der App.
- **Fotos von Wagen und Boxen**, damit man sieht, wie es eingeräumt aussehen soll.
- **Eigene Felder** pro Kategorie (z. B. Kabellänge, Steckertyp, Leistung in Watt).
- **Kaufdatum, Preis, Garantie, Rechnung** als Anhang; Wert des Gesamtinventars.
- **Wartung und Prüfungen:** DGUV V3 (Prüfung elektrischer Geräte) mit Prüfdatum und Erinnerung, Lampenstunden bei Scheinwerfern/Beamern.
- **Reparaturen verfolgen:** Wer kümmert sich, wo ist das Gerät gerade, Kosten.
- **Import aus Excel/CSV** (der Export nach Excel ist schon da), Export als PDF (z. B. für die Schulleitung oder den Förderverein).
- **Veranstaltung als Excel** (Geräteliste und Ergebnis der Rückkontrolle). Die PDF-Mappe gibt es schon; das Ergebnis der Rückkontrolle fehlt dort noch.

## Veranstaltungen

- **Weitere Reiter pro Veranstaltung:** Ansprechpersonen, Dateien (z. B. Rider).
- **Bühnenplan erweitern:** Kabel als Linienzug mit Knicken statt gerader Strecke; Formationen als Animation abspielen (Plan 1 → Plan 2); Plan mit dem Live-Script verknüpfen („bei Cue 12 gilt Formation 3“); Hintergrundbild (Grundriss/Foto) unter einen Ort legen; Plan als PDF/Bild teilen; im Reiter „Kanäle“ zeigen, wo ein Kanal auf der Bühne steht.
- **Live-Script erweitern:** Bausteine per Ziehen sortieren; Standby-Hinweis („gleich GO für LX 12“) und Countdown zum nächsten Einsatz; Ablauf als PDF/Excel drucken; Regie nur für bestimmte Personen bzw. das Team „Regie“ freigeben; Vorlagen für wiederkehrende Abläufe; Notizen der Teams während der Show („Mic 3 knackt“), die nach der Veranstaltung in die Rückkontrolle wandern; Zeitprotokoll (wann lief welcher Cue wirklich) für die Nachbesprechung.
- **Theater-Textbuch erweitern:** Textbuch als PDF drucken (je Rolle mit markiertem Text); Souffleur-Ansicht mit sehr großer Schrift; Import aus Word/PDF mit Vorschau; Rollen mit Personen verknüpfen („LENA = Mia“) für eine automatische Auswahl; Probenmodus, in dem jede Person selbst weiterblättert.
- **Kanalbelegung erweitern:** Mischpult-Eingang direkt mit einem Stagebox-Eingang verbinden (Name wird übernommen), Kanalbelegung als Excel, Vorlagen („Band-Setup“, „Theater mit 8 Funkstrecken“), Hinweis bei doppelt belegtem Mikrofon.
- **Packliste vor der Veranstaltung abhaken** („ist alles eingepackt?“) und danach mit der Rückgabe vergleichen.
- **Vorlagen:** „Standard-Setup Aula“, „Schulhof-Konzert“ – einmal anlegen, immer wiederverwenden.
- **Verfügbarkeit:** Warnung, wenn ein Gerät an zwei Terminen gleichzeitig verplant ist.
- **Kalender** (iCal-Export) mit allen Einsätzen der AG.
- **Statistik:** Welche Geräte gehen am häufigsten verloren oder kaputt?

## Ausleihe

- **Verleih an Lehrkräfte/andere AGs:** Wer hat was, bis wann? Rückgabe-Erinnerung.
- **Unterschrift bei Ausleihe** direkt auf dem iPad.

## AG-Organisation

- **Team bei Veranstaltungen erweitern** (Reiter „Team“ mit Push gibt es): automatische Erinnerung am Vortag an alle Eingetragenen, Nachricht an die Leitung, wenn sich jemand kurzfristig austrägt, Push nur an passende Team-Labels, Treffpunkt/Aufbauzeit je Rolle, Kalender-Eintrag (iCal) für die eigenen Einsätze, Statistik „wer hilft wie oft“.
- **Rechte nach Bereich:** z. B. nur das Team „Licht“ darf Lichtpulte bearbeiten.
- **Wissen erweitern:** Checklisten zum Abhaken (z. B. „Aufbau Aula“), Anleitung als PDF drucken.
- **Wunschliste/Anschaffungen** mit Preis und Abstimmung.

## Technik / Qualität

- Automatische Tests im Browser (Playwright) und GitHub Actions, die bei jedem Pull Request laufen.
- Veröffentlichung von `public/` über GitHub Pages für die reine Offline-Variante.
- **Sicherung mit Dateien zum Herunterladen:** Die automatischen Sicherungen des Servers enthalten Fotos und Anhänge schon; als ZIP herunterladen geht noch nicht (bisher nur die Daten als JSON).
- **Papierkorb erweitern:** auch Mikrofon-Zeilen, Bühnen-Elemente und Fotos einzeln wiederherstellen.
- Barrierefreiheit prüfen (Bildschirmleser, Tastaturbedienung) und englische Übersetzung.
