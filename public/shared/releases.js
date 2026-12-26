// Versionen der App und was jeweils neu ist („Was ist neu“, Systemstatus).
//
// Bei jeder neuen Version für die AG:
//   1. APP_VERSION um eins hochzählen (gleiche Zahl wie VERSION in sw.js, also v24 → 24),
//   2. oben in RELEASES einen Eintrag mit Datum und 2–5 kurzen Punkten ergänzen.
// Geschrieben für Mitglieder, nicht für Programmierer: was kann man jetzt, wo findet man es.
// Links im Text (Markdown-artig [Text](#/pfad)) werden im Hinweis anklickbar.
// Ein Test prüft, dass APP_VERSION, der neueste Eintrag und sw.js zusammenpassen.

export const APP_VERSION = 31;

/** Neueste zuerst. */
export const RELEASES = [
  {
    version: 31,
    date: '2026-12-25',
    title: 'Bausteine ziehen, Dateien anhängen und Bereit melden',
    items: [
      'Im Ablauf ziehst du Bausteine am Griff an die richtige Stelle, mit dem Finger oder der Maus. Ein Akt nimmt alle seine Bausteine mit.',
      'Jede Veranstaltung hat jetzt den Bereich „Dateien“: für Playbacks, Präsentationen, Rider oder den Raumplan, je bis 100 MB.',
      'Vor dem Start melden sich die Teams „Bereit“. Die App schreibt mit, wie lange jeder Baustein wirklich dauert, und unter „Echte Zeiten“ übernimmst du das als Dauer.',
      'Dialoge fragen nach, bevor sie Eingaben verwerfen, und behalten Entwürfe. Ist der Server kurz weg, wartet die App, und du bleibst angemeldet.',
      'Für Admins: Der Windows-Server lässt sich unter Systemstatus mit einem Klick aktualisieren und mit Windows starten.',
    ],
  },
  {
    version: 30,
    date: '2026-12-23',
    title: 'Neues Design mit Menü links',
    items: [
      'Das Menü steht jetzt links: Start, Veranstaltungen, Inventar und Wissen, dazu alle Seiten der aktuellen Veranstaltung mit ihrem Stand. Am Handy öffnet es der Knopf „Menü“ unten rechts.',
      'Die [Startseite](#/start) zeigt oben die nächste Veranstaltung, darunter was noch offen ist und was danach kommt. Was nachgekauft werden muss, hat eine eigene Seite: [Nachkaufen](#/nachkaufen).',
      'Live und Regie: Die Blöcke oben haben ganz die Farbe ihres Bausteins. Mit „Nach unten“ rutschen Leiste und Uhrzeit an den unteren Rand, dann steht das Textbuch so weit oben wie möglich.',
      'Alle Funktionen sind noch da. Studio-Uhr, Hell/Dunkel und dein Konto findest du links unten im Menü, Einstellungen direkt darüber.',
    ],
  },
  {
    version: 29,
    date: '2026-12-22',
    title: 'Papierkorb und automatische Sicherung',
    items: [
      'Gelöschtes liegt jetzt 30 Tage im [Papierkorb](#/einstellungen/papierkorb). Direkt nach dem Löschen gibt es „Rückgängig“, später „Wiederherstellen“ – mit Fotos, Anhängen, Ablauf und allem Drum und Dran.',
      'Der Server sichert alles automatisch, auch Fotos und Datei-Anhänge. Admins stellen unter [Daten & Sicherung](#/einstellungen/daten) ein, wie oft und wie viele Sicherungen aufgehoben werden, und können jeden Stand wiederherstellen.',
      'Mehr Sicherheit: strengere Schutzregeln im Browser, neue Passwörter mit mindestens 8 Zeichen, und wer sein Passwort ändert, meldet damit alle anderen Geräte ab.',
    ],
  },
  {
    version: 28,
    date: '2026-12-22',
    title: 'Aufgeräumt: übersichtlicher auf Handy und Computer',
    items: [
      'Veranstaltung: Die Termine stehen jetzt ganz oben auf der Übersicht. Ist die Veranstaltung vorbei, kommt die Rückkontrolle zuerst und im Team kann man sich nicht mehr eintragen. „Löschen“ steht jetzt im Bearbeiten-Dialog (Stift oben rechts).',
      'Inventar: Zwischenüberschriften je Kategorie. Am Handy stecken Art, Kategorie und Lagerort hinter dem Knopf „Filter“. Unter Lagerorte sind die Geräte ohne Lagerort eingeklappt.',
      'Ablauf: Einfügen, Kopieren und Löschen eines Bausteins stehen im „⋯“-Menü. Live und Regie zeigen am Handy keine untere Leiste mehr, also mehr Platz für den Ablauf.',
      'Hell/Dunkel findest du jetzt oben rechts in deinem Konto-Menü. Einstellungen haben ein Zahnrad.',
    ],
  },
  {
    version: 27,
    date: '2026-12-20',
    title: 'Textbuch für die Regie und Countdown für Gruppen',
    items: [
      'Live und Regie: Das Textbuch springt beim Weiterschalten nicht mehr manchmal nach oben und läuft neu herunter, sondern scrollt ruhig von der aktuellen Stelle weiter.',
      'Regie: Mit ▼ / ▲ und ↓ / ↑ geht es im Textbuch nur noch durch Text und Regieanweisungen – die Technik-Zeilen werden übersprungen.',
      'Neu im Baustein-Dialog: „Wer tritt auf?“ (z. B. Tanz 5b, Chor). In der Live-Ansicht lässt sich ein Gerät dann über das kleine Feld „👯 Für Gruppe …“ auf eine Gruppe stellen: Oben steht dauerhaft, wann sie dran ist.',
    ],
  },
  {
    version: 26,
    date: '2026-12-19',
    title: 'Server für Windows als fertige EXE',
    items: [
      'Den gemeinsamen Server gibt es jetzt als eine Datei „TechnikAG-Server.exe“: herunterladen, doppelklicken, fertig – ohne Node.js oder Befehle.',
      'Das Fenster des Servers zeigt die Adresse für Handy, iPad und andere PCs im WLAN (mit QR-Code) und beim ersten Start den Einrichtungs-Code.',
      'Fotos, Anhänge und Termine lassen sich jetzt auch anlegen, wenn die App im WLAN über http:// geöffnet ist.',
    ],
  },
  {
    version: 25,
    date: '2026-12-17',
    title: 'Ruhigeres Textbuch und Farben im Ablauf',
    items: [
      'Live und Regie: Schaltet die Regie zur nächsten Zeile, scrollt das Textbuch jetzt ruhig von der aktuellen Stelle weiter – nicht mehr jedes Mal von ganz oben.',
      'Neu im Baustein-Dialog: „Farbe“. Der Baustein erscheint dann in dieser Farbe im Fortschrittsbalken oben in der Live-Ansicht. Eine Farbe am Akt gilt für alle Bausteine darin.',
    ],
  },
  {
    version: 24,
    date: '2026-12-16',
    title: 'Systemstatus und „Was ist neu“',
    items: [
      'Neu unter [Einstellungen › Systemstatus](#/einstellungen/status): Version, Verbindung zum Server, Echtzeit, Uhrzeit-Abweichung, Push, Speicherplatz und letzte Sicherung auf einen Blick – mit Ampel oben.',
      '„Auf Updates prüfen“ lädt die neueste Version, „Fehlerbericht kopieren“ fasst alles für eine Fehlermeldung zusammen.',
      'Nach einem Update erscheint einmal dieser Hinweis mit den Neuigkeiten. Alle Neuigkeiten stehen auch im Systemstatus und in der Schnellsuche („Was ist neu“).',
    ],
  },
  {
    version: 23,
    date: '2026-12-15',
    title: 'Mikrofon-Belegung',
    items: [
      'Für größere Theater-Shows: Haken „Mikrofone“ im Dialog der Veranstaltung, dann gibt es den Reiter „Mikrofone“ (wer trägt welches Mikro in welcher Szene).',
      'In der Live-Ansicht sieht das Team „Mikros“ die Mikros der aktuellen Szene.',
    ],
  },
  {
    version: 22,
    date: '2026-12-15',
    title: 'Restzeit in der Live-Ansicht',
    items: [
      'Dauer eines Bausteins auch sekundengenau, z. B. „3:42“ für Musik und Videos.',
      'Live und Regie zeigen die Restzeit des laufenden Bausteins, die Regie kann die Zeit mit „⟲ Zeit neu“ neu starten.',
    ],
  },
  {
    version: 21,
    date: '2026-12-15',
    title: 'Vollbild',
    items: [
      'Uhr-Knopf oben in der Kopfzeile öffnet die Studio-Uhr im Vollbild.',
      'Live-Ansicht und Regie haben einen Knopf „Vollbild“ – alles passt auf eine Bildschirmhöhe.',
    ],
  },
  {
    version: 20,
    date: '2026-12-15',
    title: 'PDF-Mappe',
    items: [
      'Drucker-Knopf bei jeder Veranstaltung: Termine, Team, Geräte, Kanäle, Bühne und auf Wunsch der Ablauf als PDF zum Drucken.',
    ],
  },
  {
    version: 19,
    date: '2026-12-08',
    title: 'Live-Ansicht als Show-Monitor',
    items: [
      'Die Live-Ansicht ist jetzt ein Show-Monitor: groß „Jetzt“ und „Als Nächstes“, gefiltert nach Team.',
      'Abläufe lassen sich als Text oder Datei einlesen und ausgeben (auch mit Hilfe einer KI).',
    ],
  },
  {
    version: 18,
    date: '2026-12-08',
    title: 'Studio-Uhr',
    items: [
      'Wird die App eine Weile nicht bedient, erscheint eine große Uhr mit Countdown bis zur nächsten Show. Einstellbar unter Einstellungen › Dieses Gerät.',
    ],
  },
];

/** Alle Einträge, die neuer sind als `seen` (neueste zuerst). */
export const releasesSince = (seen) => RELEASES.filter((r) => r.version > seen);

/** „16.12.2026“ */
export const releaseDate = (r) => (r?.date ? new Date(`${r.date}T12:00:00`).toLocaleDateString('de-DE') : '');
