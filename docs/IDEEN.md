# Ideen für später

Sortiert grob danach, was als Nächstes am meisten bringt. Nichts davon ist fest eingeplant.

## Als Nächstes sinnvoll

- **Gemeinsame Webversion online:** Server dauerhaft betreiben (z. B. Schulserver, kleiner VPS oder Raspberry Pi im Technikraum) mit HTTPS, damit die App überall installierbar ist.
- **Anmeldung und Rollen:** Mitglieder melden sich an (z. B. mit Schul-Account/IServ, falls möglich). Rollen wie „Leitung“ (darf löschen, Kontrollen abschließen) und „Mitglied“ (darf abhaken).
- **Datenbank statt JSON-Datei:** SQLite für den Anfang, später PostgreSQL. Dafür nur eine neue Store-Klasse mit `read()`/`transaction()` schreiben bzw. die Methoden direkt als SQL umsetzen.
- **Echtzeit-Aktualisierung:** WebSocket oder Server-Sent Events statt Abfrage alle 5 Sekunden.
- **Offline mit späterem Abgleich:** Änderungen auf dem iPad offline sammeln (z. B. in der Aula ohne WLAN) und beim nächsten Kontakt mit dem Server hochladen. Die `version`-Felder sind dafür schon da.
- **Änderungsverlauf:** Wer hat wann was geändert? Hilft bei „Wer hat das Kabel zuletzt gesehen?“.

## Inventar

- **Etiketten mit QR-Code/Barcode drucken** und in der App per Kamera scannen – zum schnellen Finden und Abhaken.
- **Fotos** von Geräten (und von Schäden).
- **Einzelstücke vs. Mengen:** Teure Geräte einzeln mit Seriennummer, Verbrauchsmaterial (Gaffa, Batterien) als Menge mit Mindestbestand und Warnung „bald nachkaufen“.
- **Sets/Koffer:** z. B. „Funkmikrofon-Koffer“ enthält 4 Sender, 4 Empfänger, Netzteile. Beim Abhaken das ganze Set auf einmal.
- **Eigene Felder** pro Kategorie (z. B. Kabellänge, Steckertyp, Leistung in Watt).
- **Kaufdatum, Preis, Garantie, Rechnung** als Anhang; Wert des Gesamtinventars.
- **Wartung und Prüfungen:** DGUV V3 (Prüfung elektrischer Geräte) mit Prüfdatum und Erinnerung, Lampenstunden bei Scheinwerfern/Beamern.
- **Reparaturen verfolgen:** Wer kümmert sich, wo ist das Gerät gerade, Kosten.
- **Import aus Excel/CSV**, Export als CSV/PDF (z. B. für die Schulleitung oder den Förderverein).

## Veranstaltungen

- **Veranstaltungen planen:** Termin, Ort, verantwortliche Personen, benötigte Geräte. Die Packliste wird später automatisch zur Kontroll-Liste.
- **Packliste vor der Veranstaltung abhaken** („ist alles eingepackt?“) und danach mit der Rückgabe vergleichen.
- **Vorlagen:** „Standard-Setup Aula“, „Schulhof-Konzert“ – einmal anlegen, immer wiederverwenden.
- **Verfügbarkeit:** Warnung, wenn ein Gerät an zwei Terminen gleichzeitig verplant ist.
- **Kalender** (iCal-Export) mit allen Einsätzen der AG.
- **Statistik:** Welche Geräte gehen am häufigsten verloren oder kaputt?

## Ausleihe

- **Verleih an Lehrkräfte/andere AGs:** Wer hat was, bis wann? Rückgabe-Erinnerung.
- **Unterschrift bei Ausleihe** direkt auf dem iPad.

## AG-Organisation

- **Mitgliederliste** mit Kenntnissen (Licht, Ton, Bühne) und Einsatzplanung.
- **Anleitungen/Wiki** pro Gerät (z. B. „So baust du das Mischpult auf“), Links zu Handbüchern.
- **Wunschliste/Anschaffungen** mit Preis und Abstimmung.

## Technik / Qualität

- Automatische Tests im Browser (Playwright) und GitHub Actions, die bei jedem Pull Request laufen.
- Veröffentlichung von `public/` über GitHub Pages für die reine Offline-Variante.
- Automatische Sicherungen des Servers (täglich, z. B. die letzten 30 Tage aufheben).
- Barrierefreiheit prüfen (Bildschirmleser, Tastaturbedienung) und englische Übersetzung.
